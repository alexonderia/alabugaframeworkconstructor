import tempfile
import unittest
import hashlib
import json
from pathlib import Path
from llm_eval.artifacts import Journal, BundleWriter, verify_bundle, verify_evaluation_bundle, read_journal
from llm_eval.configurations import model_config, hardware_profile, transport_profile, registry, experiment_config
from llm_eval.dataset import Dataset, schedule, preflight, check_context
from llm_eval.experiment import Experiment
from llm_eval.export import export_experiment, replay_bundle
from llm_eval.prompts import DEFAULT, load_profile, profile_ref, render, save_profile
from llm_eval.providers import ConstructorHTTP, FixtureProvider
from llm_eval.runner import BridgeRunner, make_start, replay_start, preview_history, saved_fill_package
from llm_eval.telemetry import analyze


class LabTests(unittest.TestCase):
    def test_dataset_and_schedule(self):
        dataset = Dataset()
        self.assertEqual(dataset.verify(), 33)
        self.assertEqual(preflight(dataset.tasks())['max_generate_calls'], 256)
        self.assertEqual(preflight(dataset.tasks(), 3, 3)['max_generate_calls'], 2304)
        self.assertTrue(all(t['stage'] == 'fill' for t in dataset.tasks(stage='fill')))
        all_tasks = dataset.tasks()
        sample = all_tasks[0]
        for key in ('kind', 'stage', 'goal', 'topic', 'complexity', 'scale', 'structure', 'source_state'):
            selected = dataset.tasks(**{key: sample[key]})
            self.assertTrue(selected)
            self.assertTrue(all(task[key] == sample[key] for task in selected))
        self.assertTrue(all(task['family']['id'] == sample['family']['id']
                            for task in dataset.tasks(family=sample['family']['id'])))
        content = sample['content_types'][0]
        self.assertTrue(all(content in task['content_types'] for task in dataset.tasks(content_types=content)))
        tasks = [{'ref': {'id': 'a', 'version': 1}}, {'ref': {'id': 'b', 'version': 1}}]
        self.assertEqual(schedule(tasks, ['x', 'y'], 2, 42), schedule(tasks, ['x', 'y'], 2, 42))
        plan = schedule(tasks, ['x', 'y'], 2, 42)
        for i in range(0, len(plan), 2):
            self.assertEqual((plan[i]['task'], plan[i]['repeat']), (plan[i + 1]['task'], plan[i + 1]['repeat']))
            self.assertEqual({plan[i]['arm'], plan[i + 1]['arm']}, {'x', 'y'})
        self.assertEqual(sum(plan[i]['arm'] == 'x' for i in range(0, len(plan), 2)), 2)

    def test_prompt_priority_and_single_pass(self):
        profile = {**DEFAULT, 'id': 'edited', 'overrides': {'fill': {
            'default': {'system': '{{base}} {{request.prompt}}'}, 'retry': {'user': 'retry {{base}}'}}}}
        base = {'system': 'base', 'user': 'user'}
        self.assertEqual(render(profile, 'fill', 2, base, {'request': {'prompt': '{{base}}'}}),
                         {'system': 'base {{base}}', 'user': 'retry user'})
        self.assertEqual(render(DEFAULT, 'fill', 1, {'system': '{{base}}', 'user': 'x'}, {} )['system'], '{{base}}')
        self.assertEqual(profile_ref(DEFAULT)['sha256'], '9b83d0ed8c9542f05ef53ea42521e8139148b110324bdc892d60defefd03a7f4')

    def test_fixture_and_preview(self):
        dataset = Dataset(Path('tests/fixtures/lumen'))
        package = dataset.input('websites', {'id': 'web_lumen_strict', 'version': 1})
        preview = BridgeRunner().run(make_start(package))
        self.assertEqual(preview[-1]['status'], 'preview')
        with tempfile.TemporaryDirectory() as root:
            journal = Journal(root)
            start = make_start(package, 'execute', run_id=journal.run_id)
            messages = BridgeRunner().run(start, {'fixture': FixtureProvider()}, journal=journal)
            self.assertEqual(messages[-1]['status'], 'completed')
            timing = next(m for m in messages if m.get('type') == 'client_run_timing')
            self.assertGreaterEqual(timing['elapsed_ms'], messages[-1]['elapsed_ms'])
            self.assertTrue(list(journal.path.glob('*.json')))
            with self.assertRaisesRegex(ValueError, 'sealed'): journal.append({'type': 'late'})
            with self.assertRaises(FileExistsError): Journal(root, journal.run_id)
            self.assertNotIn('crit_lumen', str([m for m in messages if m.get('type') == 'call']))
            replay = replay_start(start, messages)
            self.assertEqual(BridgeRunner().run(replay)[-1]['status'], 'completed')
            target = {'stage': 'fill', 'section_index': 1, 'attempt': 1}
            preview_start = {**start, 'mode': 'preview', 'run_id': 'saved-preview', 'preview_target': target,
                             'history': preview_history(start, messages, target)}
            preview = BridgeRunner().run(preview_start)
            actual = next(m for m in messages if m.get('type') == 'call' and m.get('stage') == 'fill'
                          and m.get('section_index') == 1 and m.get('attempt') == 1)
            self.assertEqual(preview[-1]['preview']['arguments'], actual['arguments'])
            saved_package = saved_fill_package(package, messages, 1)
            saved_preview = BridgeRunner().run(make_start(saved_package))
            self.assertEqual(saved_preview[-1]['status'], 'preview')
            self.assertEqual(saved_preview[-1]['preview']['stage'], 'fill')
            self.assertEqual(saved_preview[-1]['preview']['section_index'], 1)
            changed = {**DEFAULT, 'overrides': {'outline': {'default': {'system': 'changed'}}}}
            with self.assertRaisesRegex(ValueError, 'profile does not reproduce'):
                replay_start(start, messages, profile=changed)

    def test_unknown_prompt_variable_is_rejected(self):
        profile = {**DEFAULT, 'id': 'bad_profile', 'overrides': {'outline': {'default': {'user': '{{secret}}'}}}}
        with self.assertRaisesRegex(ValueError, 'Unknown template variable'):
            profile_ref(profile)

    def test_configuration_factories_do_not_invent_measurements(self):
        model = model_config('model_one', 'example:model', 'unknown', context_window=4096,
                             sampling={'temperature': 0.2})
        hardware = hardware_profile('host_unknown', 'inference_host')
        transport = transport_profile('transport_local')
        refs = registry([('ModelConfig', model), ('HardwareProfile', hardware), ('TransportProfile', transport)])
        self.assertEqual(len(refs), 3)
        self.assertIsNone(model['context_window_tokens']['effective'])
        self.assertIsNone(hardware['ram_bytes'])
        self.assertIn('sampling', transport['capability_probe']['unsupported'])
        configured = model_config('model_two', 'example:model', 'local_engine',
            quantization={'method': 'GGUF', 'level': 'Q8_0', 'origin': 'reported'},
            accelerator={'backend': 'cuda'}, placement={'gpus': ['device-0']}, capabilities=['json_schema'])
        registry([('ModelConfig', configured)])
        self.assertEqual(configured['quantization']['method'], 'GGUF')
        self.assertEqual(configured['placement']['gpus'], ['device-0'])

    def test_operational_analysis_keeps_failed_runs_and_coverage(self):
        def journal(status, elapsed, retries):
            return [{'type': 'call', 'op': 'generate'}, {'type': 'client_run_timing', 'elapsed_ms': elapsed},
                    {'type': 'done', 'status': status, 'elapsed_ms': elapsed - 1, 'retries': retries,
                     'reason': None if status == 'completed' else 'fixture error', 'stage_timings': []}]
        summary = analyze([journal('completed', 100, 0), journal('failed', 200, 1)])
        self.assertEqual(summary['generate_calls'], 2)
        self.assertEqual(summary['retry_rate'], .5)
        self.assertEqual(summary['p50_ms'], 150)
        self.assertEqual(summary['completed_p50_ms'], 100)
        self.assertEqual(summary['duration_coverage'], {'observed': 2, 'total': 2})
        self.assertIsNone(summary['vram']['value'])

    def test_context_check_requires_tokenizer_and_blocks_overflow(self):
        call = {'arguments': {'format': {'type': 'object'}}}
        effective = {'system': 's', 'user': 'u'}
        self.assertEqual(check_context(call, effective, 100, 10)['status'], 'missing')
        result = check_context(call, effective, 100, 10, lambda messages, schema: 91)
        self.assertIs(result['value'], False)
        class Counting(FixtureProvider):
            generate_count = 0
            def call(self, call, start, effective):
                if call['op'] == 'generate': self.generate_count += 1
                return super().call(call, start, effective)
        dataset = Dataset(Path('tests/fixtures/lumen'))
        package = dataset.input('websites', {'id': 'web_lumen_plan', 'version': 1})
        provider = Counting()
        messages = BridgeRunner().run(make_start(package, 'execute'), {'fixture': provider},
            context_checker=lambda call, effective: {'status': 'measured', 'value': False})
        self.assertEqual(provider.generate_count, 0)
        self.assertTrue(any(m.get('type') == 'result' and m.get('error', {}).get('category') == 'context' for m in messages))

    def test_prompt_version_is_immutable(self):
        with tempfile.TemporaryDirectory() as root:
            path = save_profile(root, DEFAULT)
            self.assertEqual(profile_ref(load_profile(path)), profile_ref(DEFAULT))
            with self.assertRaises(FileExistsError): save_profile(root, DEFAULT)
            profile = load_profile(path)
            profile['sha256'] = 'a' * 64
            with self.assertRaisesRegex(ValueError, 'digest mismatch'): profile_ref(profile)

    def test_journal_detects_tampering_and_reads_legacy(self):
        import json
        with tempfile.TemporaryDirectory() as root:
            journal = Journal(root)
            journal.append({'type': 'example', 'text': 'оригинал'})
            journal.append({'type': 'example', 'text': 'второй'})
            self.assertTrue(read_journal(journal.path)[1])
            path = journal.path / '000001.json'
            item = json.loads(path.read_text(encoding='utf-8'))
            item['value']['text'] = 'изменено'
            path.write_text(json.dumps(item, ensure_ascii=False), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'Journal digest mismatch'): read_journal(journal.path)
            legacy = Path(root) / 'legacy'
            legacy.mkdir()
            (legacy / '000001.json').write_text('{"type":"done","status":"completed"}', encoding='utf-8')
            records, verified = read_journal(legacy)
            self.assertFalse(verified)
            self.assertEqual(records[0]['status'], 'completed')

    def test_unserializable_event_does_not_leave_journal_gap(self):
        with tempfile.TemporaryDirectory() as root:
            with self.assertRaises(ValueError): Journal(root, '../escape')
            journal = Journal(root)
            journal.append({'type': 'start'})
            with self.assertRaises(TypeError): journal.append({'invalid': {1, 2}})
            journal.append({'type': 'runner_error', 'message': 'invalid event'})
            records, checked = read_journal(journal.path)
            self.assertTrue(checked)
            self.assertEqual([record['type'] for record in records], ['start', 'runner_error'])

    def test_bundle_rejects_secret_fields_and_headers(self):
        with tempfile.TemporaryDirectory() as root:
            writer = BundleWriter(Path(root) / 'bundle')
            with self.assertRaisesRegex(ValueError, 'Secret-like field'):
                writer.add_json('bad.json', {'authorization': 'example'})
            with self.assertRaisesRegex(ValueError, 'Secret-like text'):
                writer.add_bytes('bad.txt', ('Bearer ' + 'x' * 20).encode(), 'text/plain')

    def test_notebook_snapshot_does_not_include_saved_outputs(self):
        import json
        from unittest.mock import patch
        from llm_eval.environment import _source_bytes
        relative = Path('research/llm-evaluation/notebooks/01_generate.ipynb')
        with tempfile.TemporaryDirectory() as parent:
            path = Path(parent) / relative
            path.parent.mkdir(parents=True)
            path.write_text(json.dumps({'nbformat': 4, 'nbformat_minor': 5,
                'cells': [{'cell_type': 'code', 'source': ['print(1)'], 'outputs': [{'text': 'private'}],
                           'execution_count': 12}]}), encoding='utf-8')
            with patch('llm_eval.environment.ROOT', Path(parent)):
                snapshot = json.loads(_source_bytes(relative.as_posix()).decode('utf-8'))
            self.assertEqual(snapshot['cells'][0]['source'], ['print(1)'])
            self.assertNotIn('private', str(snapshot))

    def test_provider_evidence_blob_is_captured_before_result(self):
        import hashlib
        data = b'fixture oom evidence'
        class WithEvidence(FixtureProvider):
            failed = False
            def read_blob(self, ref): return data
            def call(self, call, start, effective):
                if call['op'] == 'generate' and not self.failed:
                    self.failed = True
                    ref = {'path': f"runs/{call['run_id']}/blobs/{call['call_id']}.txt",
                           'sha256': hashlib.sha256(data).hexdigest(), 'media_type': 'text/plain'}
                    return {'v': '1.0', 'type': 'result', 'run_id': call['run_id'], 'call_id': call['call_id'],
                            'outcome': 'error', 'effective_prompt': effective, 'raw_availability': 'unavailable',
                            'error': {'category': 'oom', 'message': 'fixture OOM', 'retry_triggered': None,
                                      'engine_code': 'OOM', 'evidence_ref': ref}}
                return super().call(call, start, effective)
        dataset = Dataset(Path('tests/fixtures/lumen'))
        package = dataset.input('websites', {'id': 'web_lumen_plan', 'version': 1})
        with tempfile.TemporaryDirectory() as root:
            journal = Journal(root)
            messages = BridgeRunner().run(make_start(package, 'execute', run_id=journal.run_id),
                                          {'fixture': WithEvidence()}, journal=journal)
            self.assertEqual(messages[-1]['status'], 'completed')
            self.assertEqual(next((journal.path / 'blobs').glob('*.txt')).read_bytes(), data)
            self.assertFalse(any(m.get('type') == 'blob_capture_error' for m in messages))

    def test_resume_completed_assignment(self):
        dataset = Dataset(Path('tests/fixtures/lumen'))
        tasks = dataset.tasks(id='web_lumen_strict')
        model = model_config('fixture_model', 'fixture', 'fixture')
        host = hardware_profile('fixture_host', 'inference_host')
        client = hardware_profile('fixture_client', 'client')
        transport = transport_profile('fixture_transport', 'local_engine')
        records = [('ModelConfig', model), ('HardwareProfile', host), ('HardwareProfile', client),
                   ('TransportProfile', transport), ('PromptProfile', DEFAULT)]
        refs = registry(records)
        def ref(entity, value): return refs[(entity, value['id'], value['version'])]
        arm = {'outline': 'fixture', 'fill': 'fixture',
               'stage_configuration_refs': {'outline': ref('ModelConfig', model), 'fill': ref('ModelConfig', model)},
               'hardware_ref': ref('HardwareProfile', host), 'client_hardware_ref': ref('HardwareProfile', client),
               'transport_ref': ref('TransportProfile', transport), 'prompt_profile_ref': ref('PromptProfile', DEFAULT)}
        with tempfile.TemporaryDirectory() as root:
            experiment = Experiment.create(root, dataset, tasks, {'arm': arm}, configurations=records)
            first = experiment.run(dataset, {'fixture': FixtureProvider()})
            self.assertEqual(first[0]['status'], 'completed')
            unchanged = Experiment(experiment.path).run(dataset, {'fixture': FixtureProvider()})
            self.assertEqual(len(unchanged), 1)
            second = Experiment(experiment.path).run(dataset, {'fixture': FixtureProvider()}, retry_failed=True)
            self.assertEqual(len(second), 1)
            self.assertEqual(second[0]['run_id'], first[0]['run_id'])

    def test_partial_attempt_is_preserved_and_linked_on_resume(self):
        class FailSecond(FixtureProvider):
            def call(self, call, start, effective):
                if call['stage'] == 'fill' and call['section_index'] == 1:
                    return {'v': '1.0', 'type': 'result', 'run_id': call['run_id'], 'call_id': call['call_id'],
                            'outcome': 'error', 'effective_prompt': effective, 'raw_availability': 'unavailable',
                            'error': {'category': 'oom', 'message': 'fixture OOM', 'retry_triggered': None,
                                      'engine_code': 'OOM', 'evidence_ref': None}}
                return super().call(call, start, effective)
        dataset = Dataset(Path('tests/fixtures/lumen'))
        tasks = dataset.tasks(id='web_lumen_strict')
        model = model_config('fixture_model', 'fixture', 'fixture')
        host = hardware_profile('fixture_host', 'inference_host')
        client = hardware_profile('fixture_client', 'client')
        transport = transport_profile('fixture_transport', 'local_engine')
        records = [('ModelConfig', model), ('HardwareProfile', host), ('HardwareProfile', client),
                   ('TransportProfile', transport), ('PromptProfile', DEFAULT)]
        refs = registry(records)
        def ref(entity, value): return refs[(entity, value['id'], value['version'])]
        arm = {'outline': 'fixture', 'fill': 'fixture',
               'stage_configuration_refs': {'outline': ref('ModelConfig', model), 'fill': ref('ModelConfig', model)},
               'hardware_ref': ref('HardwareProfile', host), 'client_hardware_ref': ref('HardwareProfile', client),
               'transport_ref': ref('TransportProfile', transport), 'prompt_profile_ref': ref('PromptProfile', DEFAULT)}
        with tempfile.TemporaryDirectory() as root:
            experiment = Experiment.create(root, dataset, tasks, {'arm': arm}, configurations=records)
            first = experiment.run(dataset, {'fixture': FailSecond()})
            self.assertEqual(first[-1]['status'], 'failed')
            original = first[-1]['run_id']
            journal, verified = read_journal(experiment.path / 'runs' / original)
            self.assertTrue(verified)
            self.assertTrue(any(m.get('event') == 'snapshot' and any(m['data'].get('sections') or []) for m in journal))
            unchanged = Experiment(experiment.path).run(dataset, {'fixture': FixtureProvider()})
            self.assertEqual(len(unchanged), 1)
            second = Experiment(experiment.path).run(dataset, {'fixture': FixtureProvider()}, retry_failed=True)
            self.assertEqual(second[-1]['status'], 'completed')
            self.assertEqual(second[-1]['parent_run_id'], original)
            self.assertNotEqual(second[-1]['run_id'], original)
            config_arm = {'arm_id': 'arm', **{key: arm[key] for key in ('stage_configuration_refs', 'hardware_ref',
                          'client_hardware_ref', 'transport_ref', 'prompt_profile_ref')}}
            config = experiment_config(experiment, 'E01', [config_arm], 'document_staged')
            bundle = Path(root) / 'retry-bundle'
            export_experiment(experiment, dataset, bundle, config)
            verified_bundle = verify_bundle(bundle)
            self.assertEqual(verified_bundle['manifest']['terminal_runs'][0]['run_id'], second[-1]['run_id'])
            self.assertEqual(len(list(bundle.glob('runs/*/run.json'))), 2)
            run_id = second[-1]['run_id']
            document_path = f'runs/{run_id}/document.json'
            document = {'path': document_path, 'sha256': verified_bundle['manifest']['files'][document_path],
                        'media_type': 'application/json'}
            cause = {'category': 'unknown', 'status': 'unknown', 'confidence': 'unknown',
                     'diagnostic_method': None, 'evidence': [], 'counterevidence': [],
                     'diagnostic_artifacts': [], 'reviewer': None}
            defect = {'defect_id': 'defect-1', 'version': 1, 'issue_key': 'issue-1', 'type': 'example',
                      'severity': 'minor', 'severity_source': 'expert', 'run_id': run_id,
                      'source_bundle_digest': verified_bundle['manifest_sha256'], 'snapshot_ref': document,
                      'stage': 'e2e', 'section_id': None, 'widget_id': None, 'viewport_ref': None,
                      'observations': ['Fixture observation'], 'impact': 'Fixture impact', 'evidence': [document],
                      'primary_criterion_id': 'REQ', 'causes': [cause], 'previous_version_ref': None}
            evaluation = Path(root) / 'evaluation'
            evaluation.mkdir()
            payload = json.dumps(defect).encode('utf-8')
            (evaluation / 'defect.json').write_bytes(payload)
            record = {'path': 'defect.json', 'sha256': hashlib.sha256(payload).hexdigest(),
                      'media_type': 'application/json'}
            evaluation_manifest = {'schema_version': '2.0', 'bundle_id': 'evaluation-1', 'status': 'closed',
                                   'source_bundle_digest': verified_bundle['manifest_sha256'],
                                   'created_at': '2026-01-01T00:00:00Z', 'files': {'defect.json': record['sha256']},
                                   'records': [{'file': 'artifacts', 'entity': 'DefectRecord', 'ref': record}]}
            (evaluation / 'manifest.json').write_text(json.dumps(evaluation_manifest), encoding='utf-8')
            self.assertEqual(verify_evaluation_bundle(evaluation, bundle)['manifest'], evaluation_manifest)

    def test_cancelled_assignment_resumes_without_losing_snapshot(self):
        dataset = Dataset(Path('tests/fixtures/lumen'))
        tasks = dataset.tasks(id='web_lumen_strict')
        with tempfile.TemporaryDirectory() as root:
            experiment = Experiment.create(root, dataset, tasks, {'arm': {'outline': 'fixture', 'fill': 'fixture'}})
            stopped = False
            def stop_after_section(message):
                nonlocal stopped
                if not stopped and message.get('event') == 'snapshot' and any(message['data'].get('sections') or []):
                    stopped = True
                    experiment.cancel()
            attempts = experiment.run(dataset, {'fixture': FixtureProvider()}, on_event=stop_after_section)
            self.assertTrue(stopped)
            self.assertEqual(attempts[-1]['status'], 'cancelled')
            prior = attempts[-1]['run_id']
            journal, checked = read_journal(experiment.path / 'runs' / prior)
            self.assertTrue(checked)
            self.assertTrue(any(m.get('event') == 'snapshot' and any(m['data'].get('sections') or []) for m in journal))
            resumed = Experiment(experiment.path).run(dataset, {'fixture': FixtureProvider()})
            self.assertEqual(resumed[-1]['status'], 'completed')
            self.assertEqual(resumed[-1]['parent_run_id'], prior)

    def test_timeout_during_provider(self):
        import time
        class Slow:
            def call(self, call, start, effective):
                time.sleep(5)
                raise RuntimeError('late')
        dataset = Dataset(Path('tests/fixtures/lumen'))
        package = dataset.input('websites', {'id': 'web_lumen_strict', 'version': 1})
        messages = BridgeRunner().run(make_start(package, 'execute'), {'fixture': Slow()}, timeout=2)
        self.assertEqual(messages[-1]['status'], 'cancelled')

    def test_timeout_does_not_overlap_uncancellable_provider_calls(self):
        import time
        class Slow:
            generate_calls = 0
            def call(self, call, start, effective):
                base = {'v': '1.0', 'type': 'result', 'run_id': call['run_id'], 'call_id': call['call_id']}
                if call['op'] == 'status':
                    return {**base, 'outcome': 'ok', 'effective_prompt': None, 'raw_availability': 'not_applicable',
                            'payload': {'model': 'fixture', 'version': 'fixture', 'digest': 'fixture', 'context': 4096}}
                self.generate_calls += 1
                time.sleep(3)
                return {**base, 'outcome': 'error', 'effective_prompt': effective, 'raw_availability': 'unavailable',
                        'error': {'category': 'transport', 'message': 'late', 'retry_triggered': None,
                                  'engine_code': None, 'evidence_ref': None}}
        dataset = Dataset(Path('tests/fixtures/lumen'))
        package = dataset.input('websites', {'id': 'web_lumen_plan', 'version': 1})
        start = make_start(package, 'execute')
        start['deadlines'] = {'call_ms': 500, 'run_ms': 10000}
        provider = Slow()
        messages = BridgeRunner().run(start, {'fixture': provider})
        self.assertEqual(provider.generate_calls, 1)
        self.assertTrue(any(m.get('type') == 'provider_skipped' for m in messages))
        self.assertTrue(any(m.get('type') == 'late_provider_result' for m in messages))

    def test_delayed_wire_preparation_never_dispatches_after_timeout(self):
        import time
        class DelayedWire:
            generate_calls = 0
            def prepare_wire(self, call, effective):
                if call['op'] == 'generate': time.sleep(2)
                return {'method': 'POST' if call['op'] == 'generate' else 'GET', 'path': '/local', 'body': None}
            def call(self, call, start, effective):
                base = {'v': '1.0', 'type': 'result', 'run_id': call['run_id'], 'call_id': call['call_id']}
                if call['op'] == 'generate': self.generate_calls += 1
                return {**base, 'outcome': 'ok', 'effective_prompt': None, 'raw_availability': 'not_applicable',
                        'payload': {'model': 'fixture', 'version': 'fixture', 'digest': 'fixture', 'context': 4096}}
        dataset = Dataset(Path('tests/fixtures/lumen'))
        package = dataset.input('websites', {'id': 'web_lumen_plan', 'version': 1})
        start = make_start(package, 'execute')
        start['deadlines'] = {'call_ms': 500, 'run_ms': 10000}
        provider = DelayedWire()
        messages = BridgeRunner().run(start, {'fixture': provider})
        self.assertEqual(provider.generate_calls, 0)
        self.assertTrue(any(m.get('event') == 'model_result' and
                            m['data']['record']['result'].get('error', {}).get('category') == 'timeout' for m in messages))

    def test_constructor_http_through_python(self):
        import json
        import threading
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def reply(self, payload):
                body = json.dumps(payload).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            def do_GET(self):
                self.reply({'model': 'local-test', 'version': 'test', 'digest': 'test', 'context': 4096})
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                self.reply({'data': {'received': body['prompt']}, 'telemetry': {'promptTokens': 5}})
        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            provider = ConstructorHTTP(f'http://127.0.0.1:{server.server_port}', 'local-test')
            call = {'v': '1.0', 'type': 'call', 'run_id': 'r', 'call_id': 'c', 'op': 'generate',
                    'arguments': {'system': 's', 'user': 'u', 'format': {}}}
            prepared = provider.prepare_wire(call, {'system': 's', 'user': 'Русский текст'})
            result = provider.call(call, {}, {'system': 's', 'user': 'Русский текст'})
            self.assertEqual(result['payload'], {'received': 'Русский текст'})
            self.assertEqual(result['raw_availability'], 'parsed_only')
            self.assertEqual(prepared, result['wire_request'])
        finally:
            server.shutdown()
            server.server_close()

    def test_cancel_stops_active_http_adapter(self):
        import threading
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        entered, release = threading.Event(), threading.Event()
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                entered.set()
                release.wait(10)
        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        provider = ConstructorHTTP(f'http://127.0.0.1:{server.server_port}', 'test')
        dataset = Dataset(Path('tests/fixtures/lumen'))
        package = dataset.input('websites', {'id': 'web_lumen_strict', 'version': 1})
        runner, output = BridgeRunner(), []
        worker = threading.Thread(target=lambda: output.extend(runner.run(make_start(package, 'execute'), {'fixture': provider})))
        try:
            worker.start()
            self.assertTrue(entered.wait(10))
            runner.cancel()
            worker.join(10)
            self.assertFalse(worker.is_alive())
            self.assertEqual(output[-1]['status'], 'cancelled')
            self.assertFalse(provider._active)
            intent = next(m for m in output if m.get('type') == 'wire_intent')
            self.assertEqual(intent['wire_request']['method'], 'GET')
        finally:
            release.set()
            server.shutdown()
            server.server_close()

    def test_cancelled_http_intent_is_exported_as_unconfirmed(self):
        import json
        import threading
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        posts = []
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                body = json.dumps({'model': 'local-test', 'version': 'test', 'digest': 'test', 'context': 4096}).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            def do_POST(self): posts.append(True)
        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            dataset = Dataset(Path('tests/fixtures/lumen'))
            tasks = dataset.tasks(id='web_lumen_plan')
            model = model_config('http_model', 'local-test', 'test')
            host = hardware_profile('http_host', 'inference_host')
            client = hardware_profile('http_client', 'client')
            transport = transport_profile('http_transport')
            records = [('ModelConfig', model), ('HardwareProfile', host), ('HardwareProfile', client),
                       ('TransportProfile', transport), ('PromptProfile', DEFAULT)]
            refs = registry(records)
            def ref(entity, value): return refs[(entity, value['id'], value['version'])]
            arm = {'outline': 'local', 'fill': 'local',
                   'stage_configuration_refs': {'outline': ref('ModelConfig', model), 'fill': None},
                   'hardware_ref': ref('HardwareProfile', host), 'client_hardware_ref': ref('HardwareProfile', client),
                   'transport_ref': ref('TransportProfile', transport), 'prompt_profile_ref': ref('PromptProfile', DEFAULT)}
            with tempfile.TemporaryDirectory() as parent:
                experiment = Experiment.create(parent, dataset, tasks, {'arm_http': arm}, configurations=records,
                                               experiment_kind='E02', experiment_profile='outline_only')
                provider = ConstructorHTTP(f'http://127.0.0.1:{server.server_port}', 'local-test')
                def cancel_before_post(message):
                    if message.get('type') == 'wire_intent' and message.get('wire_request', {}).get('method') == 'POST':
                        experiment.cancel()
                attempts = experiment.run(dataset, {'local': provider}, on_event=cancel_before_post, allow_real=True)
                self.assertEqual(attempts[-1]['status'], 'cancelled')
                config_arm = {'arm_id': 'arm_http', **{key: arm[key] for key in ('stage_configuration_refs',
                              'hardware_ref', 'client_hardware_ref', 'transport_ref', 'prompt_profile_ref')}}
                config = experiment_config(experiment, 'E02', [config_arm], 'outline_only')
                bundle = Path(parent) / 'http-bundle'
                export_experiment(experiment, dataset, bundle, config)
                verify_bundle(bundle)
                saved = json.loads(next(bundle.glob('runs/*/calls/*/wire-prepared.json')).read_text(encoding='utf-8'))
                self.assertEqual(saved['status'], 'prepared_not_confirmed')
                self.assertEqual(saved['request']['method'], 'POST')
                self.assertFalse(posts)
        finally:
            server.shutdown()
            server.server_close()

    def test_bundle_schema_hashes_and_integrity(self):
        import copy
        import json
        from llm_eval._node import helper
        fixtures = json.loads(Path('tests/fixtures/contract-cases.json').read_text(encoding='utf-8'))['positive']
        def fixture(entity):
            return copy.deepcopy(next(x['value'] for x in fixtures if x['entity'] == entity))
        configs = fixture('Configurations')
        profile = fixture('PromptProfile')
        config_values = [('ModelConfig', configs['models'][0]),
                         *[('HardwareProfile', h) for h in configs['hardware']],
                         ('TransportProfile', configs['transports'][0]), ('PromptProfile', profile)]
        digest_values = [{k: v for k, v in value.items() if not (entity == 'PromptProfile' and k == 'sha256')}
                         for entity, value in config_values]
        digests = helper({'op': 'hash_batch', 'values': digest_values})
        refs = {value['id']: {'id': value['id'], 'version': value['version'], 'sha256': digest}
                for (_, value), digest in zip(config_values, digests)}
        def replace_refs(value):
            if isinstance(value, dict):
                if set(value) == {'id', 'version', 'sha256'} and value['id'] in refs:
                    return refs[value['id']]
                return {k: replace_refs(v) for k, v in value.items()}
            if isinstance(value, list): return [replace_refs(v) for v in value]
            return value
        with tempfile.TemporaryDirectory() as parent:
            root = Path(parent) / 'bundle'
            writer = BundleWriter(root)
            dataset_root = Path('tests/fixtures/lumen')
            release_bytes = (dataset_root / 'release.json').read_bytes()
            release_ref = writer.add_bytes('dataset/release.json', release_bytes, 'application/json')
            writer.records.append({'file': 'dataset', 'entity': 'DatasetRelease', 'ref': release_ref})
            def add_dataset(relative, entity):
                ref = writer.add_bytes('dataset/' + relative, (dataset_root / relative).read_bytes(), 'application/json')
                writer.records.append({'file': 'dataset', 'entity': entity, 'ref': ref})
            add_dataset('generation/presentations/pres_lumen_fill@1.json', 'Task')
            add_dataset('generation/families/fam_lumen@1.json', 'Family')
            add_dataset('generation/sources/src_lumen@1.json', 'Source')
            add_dataset('generation/verified_inputs/vin_lumen_fill@1.json', 'VerifiedInput')
            for i, (entity, value) in enumerate(config_values):
                writer.add_json(f'config/{i}.json', value, ('configurations', entity))
            experiment = replace_refs(fixture('ExperimentConfig'))
            experiment['dataset_hash'] = release_ref['sha256']
            exp_ref = writer.add_json('experiment.json', experiment, ('configurations', 'ExperimentConfig'))
            environment = fixture('Environment')
            environment['catalog_ref'] = writer.add_json('catalog.json', {})
            env_ref = writer.add_json('environment.json', environment, ('artifacts', 'Environment'))
            run = replace_refs(fixture('Run'))
            request_package = Dataset(dataset_root).input('presentations', {'id': 'pres_lumen_fill', 'version': 1})
            fixture_messages = BridgeRunner().run(make_start(request_package, 'execute'), {'fixture': FixtureProvider()})
            self.assertEqual(fixture_messages[-1]['status'], 'completed')
            request_package = {k: request_package[k] for k in ('request', 'materials', 'verified_state')}
            request_package['asset_refs'] = {}
            run['request_ref'] = writer.add_json('request.json', request_package)
            run['trace_ref'] = writer.add_bytes('trace.jsonl', b'', 'application/x-ndjson')
            run['final_ref'] = writer.add_json('final.json', fixture_messages[-1]['document'])
            writer.add_json('run.json', run, ('artifacts', 'Run'))
            plan = [{'assignment_id': run['assignment_id'], 'task_ref': run['task_ref'],
                     'arm_id': run['arm_id'], 'repeat_index': run['repeat_index']}]
            terminal = [{'assignment_id': run['assignment_id'], 'run_id': run['run_id'],
                         'status': 'completed', 'reason': None}]
            with self.assertRaisesRegex(ValueError, 'no captured journal'):
                writer.finish(exp_ref, env_ref, plan, terminal)
            self.assertFalse((root / 'manifest.json').exists())

    def test_export_fixture_experiment(self):
        import copy
        import json
        from llm_eval._node import helper
        examples = json.loads(Path('tests/fixtures/contract-cases.json').read_text(encoding='utf-8'))['positive']
        def fixture(entity): return copy.deepcopy(next(x['value'] for x in examples if x['entity'] == entity))
        configs = fixture('Configurations')
        configs['hardware'][0]['gpus'] = [{'model': 'Fixture GPU', 'device_id': 'fixture-gpu',
                                           'vram_bytes': 1024, 'available_vram_bytes': 1024}]
        records = [('ModelConfig', configs['models'][0]),
                   *[('HardwareProfile', h) for h in configs['hardware']],
                   ('TransportProfile', configs['transports'][0]), ('PromptProfile', DEFAULT)]
        digests = helper({'op': 'hash_batch', 'values': [v for _, v in records]})
        refs = {v['id']: {'id': v['id'], 'version': v['version'], 'sha256': h}
                for (_, v), h in zip(records, digests)}
        arm = {'arm_id': 'baseline', 'stage_configuration_refs': {'outline': refs['demo_model'], 'fill': refs['demo_model']},
               'hardware_ref': refs['demo_host'], 'client_hardware_ref': refs['demo_client'],
               'transport_ref': refs['demo_transport'], 'prompt_profile_ref': refs['constructor_default']}
        dataset = Dataset(Path('tests/fixtures/lumen'))
        tasks = dataset.tasks(id='web_lumen_strict')
        with tempfile.TemporaryDirectory() as parent:
            experiment = Experiment.create(parent, dataset, tasks, {'baseline': {**arm, 'outline': 'fixture', 'fill': 'fixture'}},
                                           configurations=records)
            class FixtureWithTelemetry(FixtureProvider):
                def call(self, call, start, effective):
                    result = super().call(call, start, effective)
                    if call['op'] == 'generate':
                        sample = fixture('TelemetrySample')
                        sample.update({'run_id': call['run_id'], 'call_id': call['call_id'],
                                       'stage': call['stage'], 'hardware_ref': refs['demo_host']})
                        result['telemetry'] = [sample]
                    return result
            class HostCollector:
                def start(self, run_id): self.run_id = run_id
                def stop(self, run_id):
                    sample = fixture('TelemetrySample')
                    sample.update({'run_id': run_id, 'call_id': None, 'stage': 'run',
                                   'hardware_ref': refs['demo_host'], 'status': 'measured', 'value': 0,
                                   'reason': None, 'device_id': 'fixture-gpu'})
                    return [sample]
            experiment.run(dataset, {'fixture': FixtureWithTelemetry()}, collectors=[HostCollector()])
            config = fixture('ExperimentConfig')
            config.update({'experiment_id': experiment.plan['experiment_id'], 'experiment_kind': 'E01',
                           'dataset_release': dataset.release['release_id'], 'dataset_hash': experiment.plan['dataset_sha256'],
                           'profile': 'document_staged', 'task_refs': [tasks[0]['ref']], 'arms': [arm], 'schedule_seed': 0,
                           'limits': experiment.plan['limits']})
            bundle = Path(parent) / 'output'
            digest = export_experiment(experiment, dataset, bundle, config, records)
            verified = verify_bundle(bundle)
            self.assertEqual(verified['manifest_sha256'], digest)
            self.assertEqual(verified['manifest']['terminal_runs'][0]['status'], 'completed')
            self.assertTrue(list(bundle.glob('runs/*/calls/*/call.json')))
            self.assertTrue(list(bundle.glob('runs/*/calls/*/telemetry/*.json')))
            self.assertTrue(list(bundle.glob('runs/*/telemetry/*.json')))
            run_id = verified['manifest']['terminal_runs'][0]['run_id']
            run_record = json.loads((bundle / 'runs' / run_id / 'run.json').read_text(encoding='utf-8'))
            self.assertEqual(run_record['first_ref'], run_record['final_ref'])
            self.assertEqual(replay_bundle(bundle, run_id)[-1]['status'], 'completed')
            journal = json.loads((bundle / 'runs' / run_id / 'journal.json').read_text(encoding='utf-8'))
            self.assertEqual(analyze([journal])['vram']['value'], 0)
            self.assertTrue(any(m.get('type') == 'collector_sample' and m['sample']['layer'] == 'client'
                                and m['sample']['metric_id'] == 'L_RUN_CLIENT' for m in journal))
            document = next(bundle.glob('runs/*/document.json'))
            document.write_text('corrupted', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'digest mismatch'): verify_bundle(bundle)

    def test_export_preserves_verified_material_without_evaluation_files(self):
        dataset = Dataset()
        tasks = dataset.tasks(id='pres_welcome_image_fill')
        model = model_config('fixture_model', 'fixture', 'fixture')
        host = hardware_profile('fixture_host', 'inference_host')
        client = hardware_profile('fixture_client', 'client')
        transport = transport_profile('fixture_transport', 'local_engine')
        records = [('ModelConfig', model), ('HardwareProfile', host), ('HardwareProfile', client),
                   ('TransportProfile', transport), ('PromptProfile', DEFAULT)]
        refs = registry(records)
        def ref(entity, value): return refs[(entity, value['id'], value['version'])]
        arm = {'outline': 'fixture', 'fill': 'fixture',
               'stage_configuration_refs': {'outline': None, 'fill': ref('ModelConfig', model)},
               'hardware_ref': ref('HardwareProfile', host), 'client_hardware_ref': ref('HardwareProfile', client),
               'transport_ref': ref('TransportProfile', transport), 'prompt_profile_ref': ref('PromptProfile', DEFAULT)}
        class MediaFixture(FixtureProvider):
            def call(self, call, start, effective):
                if call['op'] == 'status': return super().call(call, start, effective)
                return {'v': '1.0', 'type': 'result', 'run_id': call['run_id'], 'call_id': call['call_id'],
                        'outcome': 'ok', 'effective_prompt': effective, 'raw_availability': 'parsed_only',
                        'payload': {'composition': 'split', 'content': {
                            'slot0': {'heading': 'Занятие наставников', 'sourceId': 'F2'},
                            'slot1': {'asset': 'dialogue', 'alt': 'Схема диалога'}}}}
        with tempfile.TemporaryDirectory() as parent:
            experiment = Experiment.create(parent, dataset, tasks, {'arm_fixture': arm}, configurations=records,
                                           experiment_kind='E02', experiment_profile='fill_snapshot')
            attempts = experiment.run(dataset, {'fixture': MediaFixture()})
            self.assertEqual(attempts[-1]['status'], 'completed')
            config_arm = {'arm_id': 'arm_fixture', **{key: arm[key] for key in ('stage_configuration_refs',
                          'hardware_ref', 'client_hardware_ref', 'transport_ref', 'prompt_profile_ref')}}
            config = experiment_config(experiment, 'E02', [config_arm], 'fill_snapshot')
            bundle = Path(parent) / 'media-bundle'
            export_experiment(experiment, dataset, bundle, config)
            manifest = verify_bundle(bundle)['manifest']
            self.assertTrue(any(path.endswith('assets/dialogue.svg') for path in manifest['files']))
            self.assertFalse(any('/evaluation/' in path for path in manifest['files']))

    def test_budget_and_explicit_unstarted_outcomes(self):
        dataset = Dataset(Path('tests/fixtures/lumen'))
        tasks = dataset.tasks(id=['web_lumen_strict', 'web_lumen_free'])
        model = model_config('fixture_model', 'fixture', 'fixture')
        host = hardware_profile('fixture_host', 'inference_host')
        client = hardware_profile('fixture_client', 'client')
        transport = transport_profile('fixture_transport', 'local_engine')
        records = [('ModelConfig', model), ('HardwareProfile', host), ('HardwareProfile', client),
                   ('TransportProfile', transport), ('PromptProfile', DEFAULT)]
        refs = registry(records)
        def ref(entity, value): return refs[(entity, value['id'], value['version'])]
        arm = {'outline': 'fixture', 'fill': 'fixture',
               'stage_configuration_refs': {'outline': ref('ModelConfig', model), 'fill': ref('ModelConfig', model)},
               'hardware_ref': ref('HardwareProfile', host), 'client_hardware_ref': ref('HardwareProfile', client),
               'transport_ref': ref('TransportProfile', transport), 'prompt_profile_ref': ref('PromptProfile', DEFAULT)}
        with tempfile.TemporaryDirectory() as parent:
            experiment = Experiment.create(parent, dataset, tasks, {'arm_fixture': arm}, configurations=records,
                limits={'elapsed_ms': None, 'trials': 1, 'ram_bytes': None, 'vram_bytes': None})
            self.assertEqual(len(experiment.run(dataset, {'fixture': FixtureProvider()})), 1)
            self.assertEqual(len(Experiment(experiment.path).run(dataset, {'fixture': FixtureProvider()})), 1)
            config_arm = {'arm_id': 'arm_fixture', **{key: arm[key] for key in ('stage_configuration_refs',
                          'hardware_ref', 'client_hardware_ref', 'transport_ref', 'prompt_profile_ref')}}
            config = experiment_config(experiment, 'E01', [config_arm], 'document_staged')
            with self.assertRaisesRegex(ValueError, 'not been attempted'):
                export_experiment(experiment, dataset, Path(parent) / 'refused', config)
            bundle = Path(parent) / 'partial-bundle'
            export_experiment(experiment, dataset, bundle, config, close_unstarted=True)
            outcomes = verify_bundle(bundle)['manifest']['terminal_runs']
            self.assertEqual({item['status'] for item in outcomes}, {'completed', 'cancelled'})
            self.assertTrue(any(item['run_id'] is None and item['reason'] for item in outcomes))

    def test_e03_frozen_mixed_configuration(self):
        import hashlib
        dataset = Dataset(Path('tests/fixtures/lumen'))
        tasks = dataset.tasks(id='web_lumen_strict')
        model_a = model_config('fixture_a', 'fixture-a', 'fixture')
        model_b = model_config('fixture_b', 'fixture-b', 'fixture')
        host = hardware_profile('fixture_host', 'inference_host')
        client = hardware_profile('fixture_client', 'client')
        transport = transport_profile('fixture_transport', 'local_engine')
        records = [('ModelConfig', model_a), ('ModelConfig', model_b), ('HardwareProfile', host),
                   ('HardwareProfile', client), ('TransportProfile', transport), ('PromptProfile', DEFAULT)]
        refs = registry(records)
        def ref(entity, value): return refs[(entity, value['id'], value['version'])]
        def make_arm(outline, fill):
            models = {'a': model_a, 'b': model_b}
            return {'outline': outline, 'fill': fill,
                    'stage_configuration_refs': {'outline': ref('ModelConfig', models[outline]),
                                                 'fill': ref('ModelConfig', models[fill])},
                    'hardware_ref': ref('HardwareProfile', host), 'client_hardware_ref': ref('HardwareProfile', client),
                    'transport_ref': ref('TransportProfile', transport), 'prompt_profile_ref': ref('PromptProfile', DEFAULT)}
        arms = {'baseline': make_arm('a', 'a'), 'mixed': make_arm('a', 'b')}
        evidence = b'fixture oom evidence'
        class WithEvidence(FixtureProvider):
            failed = False
            def read_blob(self, ref): return evidence
            def call(self, call, start, effective):
                if call['op'] == 'generate' and not self.failed:
                    self.failed = True
                    blob = {'path': f"runs/{call['run_id']}/blobs/{call['call_id']}.txt",
                            'sha256': hashlib.sha256(evidence).hexdigest(), 'media_type': 'text/plain'}
                    return {'v': '1.0', 'type': 'result', 'run_id': call['run_id'], 'call_id': call['call_id'],
                            'outcome': 'error', 'effective_prompt': effective, 'raw_availability': 'unavailable',
                            'error': {'category': 'oom', 'message': 'fixture OOM', 'retry_triggered': None,
                                      'engine_code': 'OOM', 'evidence_ref': blob}}
                return super().call(call, start, effective)
        with tempfile.TemporaryDirectory() as parent:
            experiment = Experiment.create(parent, dataset, tasks, arms, configurations=records,
                                           experiment_kind='E03', experiment_profile='document_staged')
            attempts = experiment.run(dataset, {'a': WithEvidence(), 'b': FixtureProvider()})
            self.assertEqual([a['status'] for a in attempts], ['completed', 'completed'])
            arm_records = [{'arm_id': id, **{key: arm[key] for key in ('stage_configuration_refs', 'hardware_ref',
                             'client_hardware_ref', 'transport_ref', 'prompt_profile_ref')}} for id, arm in arms.items()]
            config = experiment_config(experiment, 'E03', arm_records, 'document_staged')
            bundle = Path(parent) / 'mixed-bundle'
            export_experiment(experiment, dataset, bundle, config)
            self.assertEqual(len(verify_bundle(bundle)['manifest']['terminal_runs']), 2)
            self.assertEqual(next(bundle.glob('runs/*/blobs/*.txt')).read_bytes(), evidence)
            mixed_assignment = next(a for a in experiment.plan['assignments'] if a['arm'] == 'mixed')
            mixed_attempt = next(a for a in attempts if a['assignment_id'] == mixed_assignment['assignment_id'])
            journal, _ = read_journal(experiment.path / 'runs' / mixed_attempt['run_id'])
            actual = {(m['stage'], m['route']['provider_id']) for m in journal if m.get('type') == 'call' and m['op'] == 'generate'}
            self.assertIn(('outline', 'a'), actual)
            self.assertIn(('fill', 'b'), actual)


if __name__ == '__main__':
    unittest.main()
