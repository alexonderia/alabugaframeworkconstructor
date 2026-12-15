"""Convert experiment journals into independently readable schema records.

The caller supplies frozen model, transport and hardware records. No model or
hardware details are inferred from the machine running the notebook.
"""
import json
import hashlib
from pathlib import Path
from .artifacts import BundleWriter, verify_bundle, read_journal, _safe_path, _refs
from .runner import BridgeRunner, replay_start
from .prompts import profile_ref
from .environment import verify_source_snapshot


def _missing_usage(reason):
    fields = ('input', 'output', 'cache_read', 'cache_write', 'reasoning')
    return {**{name: None for name in fields}, 'raw_ref': None, 'semantics_ref': None,
            'field_status': {'/' + name: {'status': 'missing', 'reason': reason} for name in fields}}


def _read_journal(path):
    records, checked = read_journal(path)
    if records and not checked: raise ValueError('Legacy journal has no integrity chain; export is unavailable')
    return records


def export_experiment(experiment, dataset, destination, experiment_config, configurations=None, source_snapshot=None,
                      close_unstarted=False):
    """Publish a generation bundle; fail closed if evidence or references are missing.

    `configurations` contains `(schema_entity, record)` pairs. For a dirty
    checkout `source_snapshot` is an explicitly prepared, secret-free snapshot
    of the relevant diff and untracked source files captured at execution time.
    """
    plan = experiment.plan
    if hashlib.sha256((experiment.path / 'plan.json').read_bytes()).hexdigest() != experiment._plan_digest:
        raise ValueError('Experiment plan changed after opening')
    configuration_path = experiment.path / 'configurations.json'
    if not configuration_path.is_file() or 'configurations_sha256' not in plan:
        raise ValueError('Experiment was started without frozen configurations')
    configuration_bytes = configuration_path.read_bytes()
    if hashlib.sha256(configuration_bytes).hexdigest() != plan['configurations_sha256']:
        raise ValueError('Frozen configuration snapshot digest mismatch')
    frozen_configurations = json.loads(configuration_bytes.decode('utf-8'))
    if configurations is not None and list(map(list, configurations)) != frozen_configurations:
        raise ValueError('Export configurations differ from those frozen before generation')
    configurations = frozen_configurations
    if experiment_config['experiment_id'] != plan['experiment_id'] or experiment_config['dataset_hash'] != plan['dataset_sha256']:
        raise ValueError('Experiment configuration does not match the frozen plan')
    if any(experiment_config[key] != plan[name] for key, name in [('experiment_kind', 'experiment_kind'),
           ('profile', 'experiment_profile'), ('schedule_seed', 'seed'), ('repeats', 'repeats'), ('limits', 'limits')]):
        raise ValueError('Experiment design differs from the frozen plan')
    if experiment_config['dataset_release'] != plan['dataset_release']:
        raise ValueError('Dataset release does not match experiment configuration')
    config_arms = {arm['arm_id']: arm for arm in experiment_config['arms']}
    if set(config_arms) != set(plan['arms']): raise ValueError('Experiment arms differ from the frozen plan')
    arm_fields = ('stage_configuration_refs', 'hardware_ref', 'client_hardware_ref', 'transport_ref', 'prompt_profile_ref')
    if any(any(config_arms[id][key] != arm[key] for key in arm_fields) for id, arm in plan['arms'].items()):
        raise ValueError('Experiment arm configurations differ from the frozen plan')
    if hashlib.sha256((dataset.root / 'release.json').read_bytes()).hexdigest() != plan['dataset_sha256']:
        raise ValueError('Dataset release no longer matches the frozen experiment')
    attempts = experiment.attempts()
    by_assignment = {}
    for attempt in attempts: by_assignment.setdefault(attempt['assignment_id'], []).append(attempt)
    if not close_unstarted and any(item['assignment_id'] not in by_assignment for item in plan['assignments']):
        raise ValueError('Cannot close: assignments have not been attempted')
    journal_data = {a['run_id']: _read_journal(experiment.path / 'runs' / a['run_id']) for a in attempts}
    def terminal_message(journal):
        done = next((m for m in reversed(journal) if m.get('type') == 'done'), None)
        if done: return done
        error = next((m for m in reversed(journal) if m.get('type') == 'runner_error' and
                      'started_at' in m and 'elapsed_ms' in m), None)
        if not error: return None
        snapshots = [m['data'] for m in journal if m.get('event') == 'snapshot']
        timings = [m['data'] for m in journal if m.get('event') == 'stage_end']
        return {'status': 'infra', 'reason': error['message'], 'started_at': error['started_at'],
                'elapsed_ms': error['elapsed_ms'], 'stage_timings': timings,
                'draft': snapshots[-1] if snapshots else None, 'document': None}
    environments = [m['data'] for journal in journal_data.values() for m in journal if m.get('event') == 'environment']
    if not environments: raise ValueError('No captured Constructor environment')
    identity = environments[0]
    if any(e['environment_digest'] != identity['environment_digest'] for e in environments):
        raise ValueError('Runs have different Constructor environments; export them separately')
    if source_snapshot is None:
        snapshot_path = experiment.path / 'source_snapshot.json'
        if not snapshot_path.exists(): raise ValueError('Experiment has no frozen source snapshot')
        snapshot_bytes = snapshot_path.read_bytes()
        if hashlib.sha256(snapshot_bytes).hexdigest() != plan.get('source_snapshot_sha256'):
            raise ValueError('Frozen source snapshot digest mismatch')
        source_snapshot = json.loads(snapshot_bytes.decode('utf-8'))
    verify_source_snapshot(source_snapshot, identity)
    current = BridgeRunner().run({'v': '1.0', 'type': 'start', 'run_id': 'export-catalog', 'mode': 'catalog'})
    current_identity = next(item['data'] for item in current if item.get('event') == 'environment')
    if current_identity['environment_digest'] != identity['environment_digest']:
        raise ValueError('Current Constructor environment differs from the experiment')
    writer = BundleWriter(destination)
    for index, (entity, value) in enumerate(configurations):
        writer.add_json(f'configurations/{index:04d}.json', value, ('configurations', entity))
    exp_ref = writer.add_json('experiment.json', experiment_config, ('configurations', 'ExperimentConfig'))
    catalog_ref = writer.add_json('catalog.json', identity['catalog'])
    diff_ref = writer.add_json('source_snapshot.json', source_snapshot) if source_snapshot is not None else None
    env_keys = ('constructor_commit', 'dirty', 'framework_version', 'framework_digest', 'npm_lock_digest',
                'bridge_lock_digest', 'bridge_digest', 'node_version', 'prompt_digest', 'contracts_digest',
                'capabilities', 'platform', 'replay_version')
    environment = {key: identity[key] for key in env_keys}
    environment.update({'diff_ref': diff_ref, 'catalog_ref': catalog_ref,
                        'python_version': source_snapshot['python_version'], 'npm_version': source_snapshot['npm_version']})
    env_ref = writer.add_json('environment.json', environment, ('artifacts', 'Environment'))
    release_ref = writer.add_bytes('dataset/release.json', (dataset.root / 'release.json').read_bytes(), 'application/json')
    writer.records.append({'file': 'dataset', 'entity': 'DatasetRelease', 'ref': release_ref})
    def save_generation_record(relative, entity):
        if not relative.startswith('generation/') or '..' in relative.split('/') or '\\' in relative:
            raise ValueError('Invalid generation record path')
        expected_hash = dataset.release['files'].get(relative)
        source = (dataset.root / relative).resolve()
        if not expected_hash or not source.is_relative_to((dataset.root / 'generation').resolve()):
            raise ValueError('Unlisted or unsafe generation record')
        data = source.read_bytes()
        if hashlib.sha256(data).hexdigest() != expected_hash: raise ValueError('Generation record digest mismatch')
        name = 'dataset/' + relative
        if name not in writer.files:
            ref = writer.add_bytes(name, data, 'application/json')
            writer.records.append({'file': 'dataset', 'entity': entity, 'ref': ref})
        return name
    def record_name(folder, ref):
        return f"generation/{folder}/{ref['id']}@{ref['version']}.json"
    models = {(v['id'], v['version']): v for e, v in configurations if e == 'ModelConfig'}
    arms = {a['arm_id']: a for a in experiment_config['arms']}
    assignments = {a['assignment_id']: a for a in plan['assignments']}
    planned = [{'assignment_id': a['assignment_id'], 'task_ref': a['task']['ref'], 'arm_id': a['arm'],
                'repeat_index': a['repeat']} for a in plan['assignments']]
    terminal = []
    for assignment in plan['assignments']:
        options = by_assignment.get(assignment['assignment_id'], [])
        if not options:
            terminal.append({'assignment_id': assignment['assignment_id'], 'run_id': None, 'status': 'cancelled',
                             'reason': 'not_started_before_experiment_stopped'})
            continue
        selected = next((a for a in reversed(options) if a['status'] == 'completed'), options[-1])
        selected_done = terminal_message(journal_data[selected['run_id']])
        terminal.append({'assignment_id': assignment['assignment_id'], 'run_id': selected['run_id'] if selected_done else None,
                         'status': selected_done['status'] if selected_done else 'infra',
                         'reason': selected_done['reason'] if selected_done else 'interrupted_without_terminal_message'})
    for attempt in attempts:
        run_id = attempt['run_id']
        journal = journal_data[run_id]
        base = 'runs/' + run_id + '/'
        prefix = base + 'blobs/'
        for ref in _refs(journal):
            if not ref['path'].startswith(prefix): raise ValueError('Run references a blob outside its own directory')
            source = _safe_path(experiment.path / 'runs' / run_id, 'blobs/' + ref['path'][len(prefix):])
            data = source.read_bytes()
            if hashlib.sha256(data).hexdigest() != ref['sha256']: raise ValueError('Captured provider blob digest mismatch')
            if ref['path'] not in writer.files:
                writer.add_bytes(ref['path'], data, ref['media_type'])
            elif writer.files[ref['path']] != ref['sha256']:
                raise ValueError('Captured provider blob path collision')
        # Retain the entire ordered journal, including intentions and interrupted attempts.
        writer.add_json(base + 'journal.json', journal)
        start = next((m for m in journal if m.get('type') == 'start'), None)
        done = terminal_message(journal)
        if not start or not done: continue
        assignment = assignments[attempt['assignment_id']]
        arm = arms[assignment['arm']]
        for phase in ('outline', 'fill'):
            if start['routing'][phase]['configuration_ref'] != arm['stage_configuration_refs'][phase]:
                raise ValueError('Run did not capture the configured model reference')
            if start['routing'][phase]['hardware_ref'] != arm['hardware_ref'] or start['routing'][phase]['transport_ref'] != arm['transport_ref']:
                raise ValueError('Run did not capture the configured host and transport references')
        task = assignment['task']
        provenance = dataset.provenance(task['set'], task['ref'])
        if start['verified_state'] is None: provenance['verified_input_ref'] = None
        save_generation_record(record_name(task['set'], task['ref']), 'Task')
        save_generation_record(record_name('families', provenance['family_ref']), 'Family')
        for ref in provenance['source_refs'] + provenance['material_refs']:
            save_generation_record(record_name('sources', ref), 'Source')
        if provenance['verified_input_ref']:
            save_generation_record(record_name('verified_inputs', provenance['verified_input_ref']), 'VerifiedInput')
        asset_refs = {}
        for material in start['materials']:
            source = material['src']
            relative = 'generation/' + source
            expected_hash = dataset.release['files'].get(relative)
            asset = (dataset.root / relative).resolve()
            if not expected_hash or not asset.is_relative_to((dataset.root / 'generation').resolve()):
                raise ValueError('Unlisted or unsafe material asset')
            data = asset.read_bytes()
            if hashlib.sha256(data).hexdigest() != expected_hash: raise ValueError('Material digest mismatch')
            bundle_path = 'dataset/' + relative
            if bundle_path not in writer.files:
                ref = writer.add_bytes(bundle_path, data, 'application/octet-stream')
            else:
                ref = {'path': bundle_path, 'sha256': writer.files[bundle_path], 'media_type': 'application/octet-stream'}
            asset_refs[source] = ref
        package = {k: start[k] for k in ('request', 'materials', 'verified_state')}
        package['asset_refs'] = asset_refs
        request_ref = writer.add_json(base + 'input.json', package)
        traces = [m for m in journal if m.get('type') == 'trace']
        trace_bytes = b''.join((json.dumps(m, ensure_ascii=False, allow_nan=False) + '\n').encode('utf-8') for m in traces)
        trace_ref = writer.add_bytes(base + 'trace.jsonl', trace_bytes, 'application/x-ndjson')
        final_ref = writer.add_json(base + 'document.json', done['document']) if done['document'] is not None else None
        draft_ref = writer.add_json(base + 'draft.json', done['draft'])
        first_ref = (final_ref or draft_ref) if done['status'] == 'completed' and done.get('retries') == 0 else None
        run = {'run_id': run_id, 'assignment_id': assignment['assignment_id'], **provenance,
               'dataset_release': plan['dataset_release'], 'arm_id': assignment['arm'], 'profile': start['profile'],
               'stage_configuration_refs': arm['stage_configuration_refs'], 'hardware_ref': arm['hardware_ref'],
               'client_hardware_ref': arm['client_hardware_ref'], 'transport_ref': arm['transport_ref'],
               'prompt_profile_ref': arm['prompt_profile_ref'], 'repeat_index': assignment['repeat'],
               'sampling_seed': None, 'residency_state': 'unknown', 'residency_before': [], 'cache_state': 'unknown',
               'started_at': done['started_at'], 'elapsed_ms': done['elapsed_ms'], 'queue_ms': None,
               'stage_timings': done['stage_timings'], 'terminal_status': done['status'], 'termination_reason': done['reason'],
               'parent_run_id': attempt['parent_run_id'], 'request_ref': request_ref, 'trace_ref': trace_ref,
               'first_ref': first_ref, 'final_ref': final_ref}
        writer.add_json(base + 'run.json', run, ('artifacts', 'Run'))
        for index, sample in enumerate(m['sample'] for m in journal if m.get('type') == 'collector_sample'):
            writer.add_json(base + f'telemetry/{index:04d}.json', sample, ('artifacts', 'TelemetrySample'))
        intents = {m['call_id']: m for m in journal if m.get('type') == 'provider_intent'}
        wire_intents = {m['call_id']: m['wire_request'] for m in journal if m.get('type') == 'wire_intent'}
        results = {m['call_id']: m['data'] for m in traces if m.get('event') == 'model_result'}
        sent_results = {m['call_id']: m for m in journal if m.get('type') == 'result'}
        for call in (m for m in journal if m.get('type') == 'call'):
            call_id = call['call_id']
            details = results.get(call_id)
            result = details['record']['result'] if details else sent_results.get(call_id)
            config_ref = call['route']['configuration_ref']
            if not config_ref: raise ValueError('Call has no captured model configuration')
            model = models[(config_ref['id'], config_ref['version'])]
            prefix = base + 'calls/' + call_id + '/'
            args = call['arguments']
            intent = intents.get(call_id)
            base_ref = writer.add_json(prefix + 'base.json', {k: args[k] for k in ('system', 'user')}) if args else None
            effective = intent['effective_prompt'] if intent else {'status': 'unknown', 'reason': 'interrupted_before_intent'}
            effective_ref = writer.add_json(prefix + 'effective.json', effective) if args else None
            schema_ref = writer.add_json(prefix + 'schema.json', args['format']) if args else None
            def json_field(field, name):
                return writer.add_json(prefix + name + '.json', result[field]) if result and field in result else None
            wire_ref = json_field('wire_request', 'wire')
            prepared_wire = wire_intents.get(call_id, intent.get('wire_request') if intent else None)
            if wire_ref is None and prepared_wire is not None:
                wire_ref = writer.add_json(prefix + 'wire-prepared.json',
                    {'status': 'prepared_not_confirmed', 'request': prepared_wire})
            raw_ref = writer.add_bytes(prefix + 'raw.txt', result['raw_response'].encode('utf-8'), 'text/plain') if result and 'raw_response' in result else None
            http_ref = writer.add_bytes(prefix + 'http.txt', result['http_response'].encode('utf-8'), 'text/plain') if result and 'http_response' in result else None
            unavailable = {'status': 'missing' if args else 'not_applicable', 'value': None,
                           'reason': 'result_not_received' if args else 'status_operation'}
            requested = dict(model['sampling'])
            requested.update({'reasoning.' + key: value for key, value in model['reasoning'].items()})
            if model['max_output_tokens']['requested'] is not None:
                requested['max_output_tokens'] = model['max_output_tokens']['requested']
            model_call = {'run_id': run_id, 'call_id': call_id, 'op': call['op'], 'stage': call['stage'],
                          'section_index': call['section_index'], 'attempt': call['attempt'], 'configuration_ref': config_ref,
                          'model_id': model['model_id'], 'engine': model['engine'], 'engine_version': model['engine_version'],
                          'weights_digest': model['weights_digest'],
                          'requested_parameters': result.get('requested_parameters', requested) if result else requested,
                          'effective_parameters': result.get('effective_parameters', {}) if result else {},
                          'residency_state': result.get('residency_state', 'unknown') if result else 'unknown',
                          'request_ref': effective_ref, 'base_prompt_ref': base_ref, 'schema_ref': schema_ref,
                          'raw_response_ref': raw_ref, 'parsed_ref': json_field('payload', 'parsed'),
                          'wire_request_ref': wire_ref, 'http_response_ref': http_ref,
                          'raw_availability': result['raw_availability'] if result else ('unknown' if args else 'not_applicable'),
                          'raw_validation': details['raw_validation'] if details else unavailable,
                          'parsed_validation': details['parsed_validation'] if details else unavailable,
                          'http_status': result.get('http_status') if result else None,
                          'finish_reason': result.get('finish_reason') if result else None,
                          'error': result.get('error') if result else None,
                          'started_at': call['started_at'], 'offset_ms': call['offset_ms'],
                          'elapsed_ms': details['elapsed_ms'] if details else None,
                          'usage': result.get('usage', _missing_usage('provider_omitted_usage')) if result else _missing_usage('result_not_received'),
                          'engine_telemetry_ref': json_field('telemetry', 'telemetry')}
            writer.add_json(prefix + 'call.json', model_call, ('artifacts', 'ModelCall'))
            for index, sample in enumerate(result.get('telemetry', []) if result else []):
                writer.add_json(prefix + f'telemetry/{index:04d}.json', sample, ('artifacts', 'TelemetrySample'))
    return writer.finish(exp_ref, env_ref, planned, terminal)


def replay_bundle(root, run_id, policy='automatic'):
    """Replay an exported run without any inference provider."""
    root = Path(root).resolve()
    verify_bundle(root)
    index = json.loads((root / 'records.json').read_text(encoding='utf-8'))
    runs = [json.loads(_safe_path(root, entry['ref']['path']).read_text(encoding='utf-8')) for entry in index
            if (entry['file'], entry['entity']) == ('artifacts', 'Run')]
    if run_id not in {run['run_id'] for run in runs}:
        raise ValueError('Run is not available in this bundle')
    journal = json.loads(_safe_path(root, 'runs/' + run_id + '/journal.json').read_text(encoding='utf-8'))
    start = next(item for item in journal if item.get('type') == 'start')
    profiles = [json.loads(_safe_path(root, entry['ref']['path']).read_text(encoding='utf-8')) for entry in index
                if (entry['file'], entry['entity']) == ('configurations', 'PromptProfile')]
    profile = next((p for p in profiles if profile_ref(p) == start['prompt_profile_ref']), None)
    if profile is None: raise ValueError('Recorded prompt profile is unavailable')
    return BridgeRunner().run(replay_start(start, journal, policy, profile), profile=profile)
