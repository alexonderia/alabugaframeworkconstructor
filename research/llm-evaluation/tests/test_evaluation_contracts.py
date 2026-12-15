import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from llm_eval.artifacts import (validate_judge_modalities, validate_judge_profile_binding, validate_metric_invariants,
                                verify_evaluation_bundle, verify_render_bundle)
from llm_eval._node import helper
from llm_eval.configurations import model_config


def add_resources(add, kinds, content_ref):
    values = [{'id': 'resource_' + kind, 'version': 1, 'kind': kind, 'content_ref': content_ref}
              for kind in kinds]
    hashes = helper({'op': 'hash_batch', 'values': values})
    result = {}
    for value, digest in zip(values, hashes):
        add(value['id'] + '.json', 'EvaluationResource', value, 'configurations')
        result[value['kind']] = {'id': value['id'], 'version': value['version'], 'sha256': digest}
    return result


class EvaluationBundleTests(unittest.TestCase):
    def test_judge_must_be_selected_in_evaluation_profile(self):
        ref = {'id': 'judge_profile', 'version': 1, 'sha256': 'a' * 64}
        result = {'modality': 'vision', 'model_ref': ref, 'prompt_profile_ref': ref, 'judge_profile_ref': ref}
        judge = {'modality': 'vision', 'model_ref': ref, 'prompt_profile_ref': ref}
        evaluation = {'vision_judge_ref': ref, 'text_judge_ref': None}
        validate_judge_profile_binding(result, judge, evaluation)
        with self.assertRaisesRegex(ValueError, 'not selected'):
            validate_judge_profile_binding(result, judge, {**evaluation, 'vision_judge_ref': None})
        with self.assertRaisesRegex(ValueError, 'frozen profile'):
            validate_judge_profile_binding(result, {**judge, 'modality': 'text'}, evaluation)
        with self.assertRaisesRegex(ValueError, 'separately versioned'):
            validate_judge_modalities({'text': judge, 'vision': judge})
        validate_judge_modalities({'text': judge})
        validate_judge_modalities({'text': judge, 'vision': {**judge, 'prompt_profile_ref': {
            **ref, 'version': 2}}})

    def test_metric_applicability_matches_source_task(self):
        digest = 'a' * 64
        source_blob = {'path': 'runs/run-1/document.json', 'sha256': digest, 'media_type': 'application/json'}
        task_path = 'dataset/generation/websites/web_example@1.json'
        source = {'manifest_sha256': 'b' * 64, 'manifest': {'files': {
            source_blob['path']: digest, 'runs/run-1/run.json': 'c' * 64, task_path: 'd' * 64}}}
        with tempfile.TemporaryDirectory() as folder, patch('llm_eval.artifacts.verify_bundle', return_value=source):
            root = Path(folder)
            source_root, evaluation = root / 'source', root / 'evaluation'
            (source_root / 'runs' / 'run-1').mkdir(parents=True)
            (source_root / 'dataset' / 'generation' / 'websites').mkdir(parents=True)
            (source_root / 'runs' / 'run-1' / 'run.json').write_text(json.dumps({
                'task_ref': {'id': 'web_example', 'version': 1}}), encoding='utf-8')
            (source_root / task_path).write_text(json.dumps({'kind': 'page', 'count': 3}), encoding='utf-8')
            evaluation.mkdir()
            files, records = {}, []
            def add(name, entity, value, file='artifacts'):
                payload = json.dumps(value).encode('utf-8')
                (evaluation / name).write_bytes(payload)
                reference = {'path': name, 'sha256': hashlib.sha256(payload).hexdigest(),
                             'media_type': 'application/json'}
                files[name] = reference['sha256']
                records.append({'file': file, 'entity': entity, 'ref': reference})
            kinds = ['rubric', 'criteria_release', 'method', 'gate_policy', 'applicability_policy',
                     'missing_policy', 'aggregation', 'adjudication']
            resources = add_resources(add, kinds, source_blob)
            profile = {'id': 'evaluation_profile', 'version': 1, 'rubrics': [resources['rubric']],
                       'criteria_release_ref': resources['criteria_release'], 'method_refs': [resources['method']],
                       'gate_policy_ref': resources['gate_policy'], 'applicability_policy_ref': resources['applicability_policy'],
                       'text_judge_ref': None, 'vision_judge_ref': None, 'render_profile_ref': None,
                       'calibration_refs': [], 'missing_policy_ref': resources['missing_policy'],
                       'aggregation_ref': resources['aggregation'], 'adjudication_ref': resources['adjudication'], 'seed': 0}
            profile_ref = {'id': profile['id'], 'version': 1, 'sha256': helper({'op': 'hash', 'value': profile})}
            add('profile.json', 'EvaluationProfile', profile, 'configurations')
            fixed_records = len(records)
            metric = {'metric_id': 'V_PARSED', 'metric_version': 1, 'rubric_version': 'legacy',
                      'run_id': 'run-1', 'source_bundle_digest': source['manifest_sha256'],
                      'snapshot_ref': source_blob, 'scope': 'call', 'unit': 'boolean', 'stage': 'outline',
                      'method': 'deterministic', 'method_version': '1', 'evaluation_profile_ref': profile_ref,
                      'category': 'diagnostic', 'status': 'measured', 'value': 1, 'reason': None,
                      'evidence': [source_blob], 'assessor_ref': None, 'direction': 'technical',
                      'applicability': 'applicable', 'section_id': None, 'widget_id': None,
                      'document_kind': 'page', 'section_count': 3}
            def write_metric():
                del records[fixed_records:]
                add('metric.json', 'QualityMetricResult', metric)
                manifest = {'schema_version': '2.0', 'bundle_id': 'evaluation-1', 'status': 'closed',
                            'source_bundle_digest': source['manifest_sha256'], 'created_at': '2026-01-01T00:00:00Z',
                            'files': files, 'records': records}
                (evaluation / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            write_metric()
            verify_evaluation_bundle(evaluation, source_root)
            resource_record = records.pop(0)
            manifest = json.loads((evaluation / 'manifest.json').read_text(encoding='utf-8'))
            manifest['records'] = records
            (evaluation / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'Unresolved evaluation profile: EvaluationResource'):
                verify_evaluation_bundle(evaluation, source_root)
            records.insert(0, resource_record)
            profile['rubrics'] = [resources['method']]
            profile_payload = json.dumps(profile).encode('utf-8')
            (evaluation / 'profile.json').write_bytes(profile_payload)
            profile_record = next(record for record in records if record['entity'] == 'EvaluationProfile')
            profile_record['ref']['sha256'] = hashlib.sha256(profile_payload).hexdigest()
            files['profile.json'] = profile_record['ref']['sha256']
            metric['evaluation_profile_ref'] = {
                'id': profile['id'], 'version': profile['version'],
                'sha256': helper({'op': 'hash', 'value': profile}),
            }
            write_metric()
            with self.assertRaisesRegex(ValueError, 'Evaluation resource has wrong kind: rubric'):
                verify_evaluation_bundle(evaluation, source_root)
            profile['rubrics'] = [resources['rubric']]
            profile_payload = json.dumps(profile).encode('utf-8')
            (evaluation / 'profile.json').write_bytes(profile_payload)
            profile_record['ref']['sha256'] = hashlib.sha256(profile_payload).hexdigest()
            files['profile.json'] = profile_record['ref']['sha256']
            metric['evaluation_profile_ref'] = profile_ref
            metric['section_count'] = 2
            write_metric()
            with self.assertRaisesRegex(ValueError, 'Metric applicability does not match'):
                verify_evaluation_bundle(evaluation, source_root)

    def test_lineage_assignment_matches_source_run(self):
        digest = 'a' * 64
        source_blob = {'path': 'runs/run-1/document.json', 'sha256': digest, 'media_type': 'application/json'}
        source = {'manifest_sha256': 'b' * 64, 'manifest': {'files': {
            source_blob['path']: digest, 'runs/run-1/run.json': 'c' * 64}}}
        with tempfile.TemporaryDirectory() as folder, patch('llm_eval.artifacts.verify_bundle', return_value=source):
            root = Path(folder)
            source_root, evaluation = root / 'source', root / 'evaluation'
            (source_root / 'runs' / 'run-1').mkdir(parents=True)
            (source_root / 'runs' / 'run-1' / 'run.json').write_text(
                json.dumps({'assignment_id': 'assignment-1'}), encoding='utf-8')
            evaluation.mkdir()
            lineage = {'id': 'lineage-1', 'version': 1, 'run_id': 'run-1',
                       'source_bundle_digest': source['manifest_sha256'], 'assignment_id': 'assignment-1',
                       'stage': 'fill', 'layer': 'final', 'policy': 'automatic', 'snapshot_ref': source_blob,
                       'section_index': 0, 'call_id': None, 'attempt': None, 'outline_origin': 'unknown',
                       'outline_item_index': None, 'section_id': 'section-1', 'widget_id': None, 'slot': None,
                       'ai_composition_id': None, 'renderer_composition_id': 'text', 'identity_status': 'unknown',
                       'decision_origin': 'unknown', 'evidence': [], 'normalization': []}
            def write_lineage():
                payload = json.dumps(lineage).encode('utf-8')
                (evaluation / 'lineage.json').write_bytes(payload)
                reference = {'path': 'lineage.json', 'sha256': hashlib.sha256(payload).hexdigest(),
                             'media_type': 'application/json'}
                manifest = {'schema_version': '2.0', 'bundle_id': 'evaluation-1', 'status': 'closed',
                            'source_bundle_digest': source['manifest_sha256'], 'created_at': '2026-01-01T00:00:00Z',
                            'files': {'lineage.json': reference['sha256']},
                            'records': [{'file': 'artifacts', 'entity': 'SnapshotLineage', 'ref': reference}]}
                (evaluation / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            write_lineage()
            verify_evaluation_bundle(evaluation, source_root)
            lineage['assignment_id'] = 'different'
            write_lineage()
            with self.assertRaisesRegex(ValueError, 'assignment does not match'):
                verify_evaluation_bundle(evaluation, source_root)

    def test_lineage_resolves_run_from_source_record_index(self):
        digest = 'a' * 64
        source_blob = {'path': 'runs/run-1/document.json', 'sha256': digest, 'media_type': 'application/json'}
        source = {'manifest_sha256': 'b' * 64, 'manifest': {'files': {
            source_blob['path']: digest, 'legacy/run.json': 'c' * 64, 'records.json': 'd' * 64}}}
        with tempfile.TemporaryDirectory() as folder, patch('llm_eval.artifacts.verify_bundle', return_value=source):
            root = Path(folder)
            source_root, evaluation = root / 'source', root / 'evaluation'
            (source_root / 'legacy').mkdir(parents=True)
            (source_root / 'legacy' / 'run.json').write_text(
                json.dumps({'run_id': 'run-1', 'assignment_id': 'assignment-1'}), encoding='utf-8')
            (source_root / 'records.json').write_text(json.dumps([{
                'file': 'artifacts', 'entity': 'Run', 'ref': {'path': 'legacy/run.json'},
            }]), encoding='utf-8')
            evaluation.mkdir()
            lineage = {'id': 'lineage-1', 'version': 1, 'run_id': 'run-1',
                       'source_bundle_digest': source['manifest_sha256'], 'assignment_id': 'assignment-1',
                       'stage': 'fill', 'layer': 'final', 'policy': 'automatic', 'snapshot_ref': source_blob,
                       'section_index': 0, 'call_id': None, 'attempt': None, 'outline_origin': 'unknown',
                       'outline_item_index': None, 'section_id': 'section-1', 'widget_id': None, 'slot': None,
                       'ai_composition_id': None, 'renderer_composition_id': 'text', 'identity_status': 'unknown',
                       'decision_origin': 'unknown', 'evidence': [], 'normalization': []}
            payload = json.dumps(lineage).encode('utf-8')
            (evaluation / 'lineage.json').write_bytes(payload)
            reference = {'path': 'lineage.json', 'sha256': hashlib.sha256(payload).hexdigest(),
                         'media_type': 'application/json'}
            manifest = {'schema_version': '2.0', 'bundle_id': 'evaluation-1', 'status': 'closed',
                        'source_bundle_digest': source['manifest_sha256'], 'created_at': '2026-01-01T00:00:00Z',
                        'files': {'lineage.json': reference['sha256']},
                        'records': [{'file': 'artifacts', 'entity': 'SnapshotLineage', 'ref': reference}]}
            (evaluation / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            verify_evaluation_bundle(evaluation, source_root)

    def test_calibration_requires_independent_experts_for_each_artifact(self):
        digest = 'a' * 64
        source = {'manifest_sha256': 'b' * 64, 'manifest': {'files': {}}}
        with tempfile.TemporaryDirectory() as folder, patch('llm_eval.artifacts.verify_bundle', return_value=source):
            root = Path(folder)
            files, records = {}, []
            def add_blob(name, data):
                (root / name).write_bytes(data)
                ref = {'path': name, 'sha256': hashlib.sha256(data).hexdigest(),
                       'media_type': 'application/json'}
                files[name] = ref['sha256']
                return ref
            def add_record(name, entity, value, file='artifacts'):
                ref = add_blob(name, json.dumps(value).encode('utf-8'))
                records.append({'file': file, 'entity': entity, 'ref': ref})
                return ref
            baseline = add_blob('baseline.json', b'{"case":"baseline"}')
            modified = add_blob('modified.json', b'{"case":"modified"}')
            output_schema = add_blob('output.json', b'{}')
            resources = add_resources(add_record, ['rubric', 'calibration'], output_schema)
            model = model_config('judge_model', 'fixture', 'fixture', weights_version='1', weights_digest=digest)
            prompt = {'id': 'judge_prompt', 'version': 1, 'target': 'judge', 'base': 'rubric', 'overrides': {}}
            add_record('model.json', 'ModelConfig', model, 'configurations')
            add_record('prompt.json', 'PromptProfile', prompt, 'configurations')
            model_ref = {'id': model['id'], 'version': 1, 'sha256': helper({'op': 'hash', 'value': model})}
            prompt_ref = {'id': prompt['id'], 'version': 1, 'sha256': helper({'op': 'hash', 'value': prompt})}
            profile = {'id': 'judge_profile', 'version': 1, 'modality': 'vision', 'model_ref': model_ref,
                       'weights_version': '1', 'weights_sha256': digest, 'prompt_profile_ref': prompt_ref,
                       'generation_parameters': {}, 'rubric_refs': [resources['rubric']], 'output_schema_ref': output_schema,
                       'calibration_ref': resources['calibration'], 'calibration_status': 'calibrated'}
            add_record('profile.json', 'JudgeProfile', profile, 'configurations')
            profile_ref = {'id': profile['id'], 'version': 1, 'sha256': helper({'op': 'hash', 'value': profile})}
            fixed_records = len(records)
            def write_case(duplicate_expert=False):
                del records[fixed_records:]
                annotations = []
                for i, (artifact, expert) in enumerate([
                    (baseline, 'expert-1'), (baseline, 'expert-2'),
                    (modified, 'expert-1'), (modified, 'expert-1' if duplicate_expert else 'expert-2'),
                ]):
                    annotation = {'annotation_id': 'annotation-' + str(i), 'expert_id': expert,
                                  'calibration_case_id': 'calibration_case', 'calibration_case_version': 1,
                                  'metric_id': 'VIS_READ', 'rubric_version': '1', 'blind_artifact_id': 'blind-' + str(i),
                                  'artifact_ref': artifact, 'status': 'measured', 'value': 2,
                                  'reason': 'Visible text', 'evidence': [artifact]}
                    annotations.append(add_record('annotation-' + str(i) + '.json', 'ExpertAnnotation', annotation))
                case = {'id': 'calibration_case', 'version': 1, 'split': 'calibration', 'metric_id': 'VIS_READ',
                        'rubric_version': '1', 'judge_profile_ref': profile_ref, 'baseline_artifact': baseline,
                        'modified_artifact': modified, 'factor': 'layout', 'controlled_properties': ['content'],
                        'expected_direction': 'decrease', 'expert_annotations': annotations,
                        'adjudication_ref': None, 'evidence': [baseline, modified], 'inclusion': 'calibration_only'}
                add_record('case.json', 'CalibrationCase', case)
                manifest = {'schema_version': '2.0', 'bundle_id': 'evaluation-1', 'status': 'closed',
                            'source_bundle_digest': source['manifest_sha256'], 'created_at': '2026-01-01T00:00:00Z',
                            'files': files, 'records': records}
                (root / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            write_case()
            verify_evaluation_bundle(root, 'unused')
            prompt_index = next(i for i, record in enumerate(records) if record['entity'] == 'PromptProfile')
            prompt_record = records.pop(prompt_index)
            manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
            manifest['records'] = records
            (root / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'Unresolved evaluation profile: PromptProfile'):
                verify_evaluation_bundle(root, 'unused')
            records.insert(prompt_index, prompt_record)
            write_case(duplicate_expert=True)
            with self.assertRaisesRegex(ValueError, 'Duplicate expert annotation'):
                verify_evaluation_bundle(root, 'unused')

    def test_composite_metric_invariants(self):
        counts = {'unique_compositions': 2, 'total_sections': 3, 'catalog_union_size': 5,
                  'catalog_sizes': [4, 5, 4], 'frequencies': {'text': 2, 'features': 1},
                  'longest_run': 2, 'adjacent_same_fraction': 0.5}
        metric = {'status': 'measured', 'metric_id': 'COMP_COUNTS', 'value': counts}
        validate_metric_invariants(metric)
        with self.assertRaisesRegex(ValueError, 'composition counts'):
            validate_metric_invariants({**metric, 'value': {**counts, 'total_sections': 4}})
        with self.assertRaisesRegex(ValueError, 'at least two sections'):
            validate_metric_invariants({**metric, 'value': {**counts, 'unique_compositions': 1,
                'total_sections': 1, 'catalog_sizes': [4], 'frequencies': {'text': 1}}})
        with self.assertRaisesRegex(ValueError, 'exceed'):
            validate_metric_invariants({'status': 'measured', 'metric_id': 'N_CALL',
                                        'value': {'generation': 1, 'status': 1, 'repair': 2}})
        with self.assertRaisesRegex(ValueError, 'mean exceeds'):
            validate_metric_invariants({'status': 'measured', 'metric_id': 'U_GPU',
                                        'value': {'mean_percent': 60, 'max_percent': 50}})
        with self.assertRaisesRegex(ValueError, 'at least two repeats'):
            validate_metric_invariants({'status': 'measured', 'metric_id': 'STAB',
                                        'value': {'repeat_count': 1, 'sample_sd': 0}})
        validate_metric_invariants({'status': 'missing', 'metric_id': 'STAB', 'value': None})

    def test_render_references_typed_records_and_matching_profile(self):
        digest = 'a' * 64
        document = {'schemaVersion': 3, 'kind': 'page', 'title': 'Fixture', 'pages': [
            {'id': 'section-1', 'title': '', 'grid': {'columns': 12, 'rowHeight': 64, 'gap': 16}, 'widgets': []}]}
        document_bytes = json.dumps(document).encode('utf-8')
        document_digest = hashlib.sha256(document_bytes).hexdigest()
        source_blob = {'path': 'runs/run-1/document.json', 'sha256': document_digest, 'media_type': 'application/json'}
        source = {'manifest_sha256': 'b' * 64, 'manifest': {'files': {
            source_blob['path']: document_digest, 'runs/run-1/run.json': 'c' * 64}}}
        config_ref = {'id': 'resource_profile', 'version': 1, 'sha256': digest}
        profile = {'id': 'render_profile', 'version': 1, 'route': 'saved_document', 'render_mode': 'standalone',
                   'constructor_commit': 'abc', 'constructor_render_sha256': digest, 'framework_version': '1',
                   'framework_sha256': digest, 'browser': {'name': 'chromium', 'version': '1',
                   'revision': '1', 'headless': True}, 'operating_system': 'test', 'locale': 'ru-RU',
                   'timezone': 'Europe/Moscow', 'viewport': {'width': 1440, 'height': 900,
                   'device_pixel_ratio': 1, 'zoom': 1, 'mobile': False, 'touch': False},
                   'resources_ref': config_ref, 'fonts_ref': config_ref, 'animations': 'settled',
                   'scenario_ref': config_ref, 'resource_policy': {'network': 'offline', 'timeout_ms': 5000,
                   'require_fonts': True, 'require_images': True}, 'stabilization': {'frames': 3,
                   'tolerance_css_px': 0.5, 'timeout_ms': 5000}, 'checks': {'inspect_quality': True,
                   'check_overflow': False, 'dom_rules_ref': config_ref}, 'screenshot_format': 'png'}
        with tempfile.TemporaryDirectory() as folder, tempfile.TemporaryDirectory() as source_folder, \
                patch('llm_eval.artifacts.verify_bundle', return_value=source):
            root = Path(folder)
            source_path = Path(source_folder) / source_blob['path']
            source_path.parent.mkdir(parents=True)
            source_path.write_bytes(document_bytes)
            files, records = {}, []
            def add(name, entity, value, file='artifacts'):
                payload = json.dumps(value).encode('utf-8')
                (root / name).write_bytes(payload)
                reference = {'path': name, 'sha256': hashlib.sha256(payload).hexdigest(),
                             'media_type': 'application/json'}
                files[name] = reference['sha256']
                records.append({'file': file, 'entity': entity, 'ref': reference})
                return reference
            resources = add_resources(add, ['resources', 'fonts', 'render_scenario', 'dom_rules'], source_blob)
            profile['resources_ref'] = resources['resources']
            profile['fonts_ref'] = resources['fonts']
            profile['scenario_ref'] = resources['render_scenario']
            profile['checks']['dom_rules_ref'] = resources['dom_rules']
            profile_ref = {'id': profile['id'], 'version': 1, 'sha256': helper({'op': 'hash', 'value': profile})}
            add('profile.json', 'RenderProfile', profile, 'configurations')
            image_bytes = b'fixture image bytes'
            (root / 'image.png').write_bytes(image_bytes)
            image = {'path': 'image.png', 'sha256': hashlib.sha256(image_bytes).hexdigest(),
                     'media_type': 'image/png'}
            files['image.png'] = image['sha256']
            rect = {'x': 0, 'y': 0, 'width': 1440, 'height': 900}
            visual = {'id': 'visual-1', 'version': 1, 'render_id': 'render-1',
                      'source_document': source_blob, 'render_profile_ref': profile_ref, 'type': 'site',
                      'section_id': None, 'file': image, 'pixel_width': 1440, 'pixel_height': 900,
                      'device_pixel_ratio': 1, 'css_region': rect, 'coverage': 'full', 'source_images': [],
                      'blind_id': 'blind-1'}
            visual_ref = add('visual.json', 'VisualArtifact', visual)
            dom = {'id': 'dom-1', 'version': 1, 'render_id': 'render-1', 'extractor_version': '1',
                   'coordinate_unit': 'css_px', 'viewport': rect, 'elements': [], 'observations': [], 'framework_checks': [],
                   'image_ref': image}
            dom_ref = add('dom.json', 'DOMSnapshot', dom)
            render = {'id': 'render-1', 'version': 1, 'run_id': 'run-1',
                      'source_bundle_digest': source['manifest_sha256'], 'source_document': source_blob,
                      'profile_ref': profile_ref, 'route': 'saved_document', 'section_ids': ['section-1'],
                      'status': 'rendered', 'resources': [], 'environment_errors': [],
                      'visual_artifacts': [visual_ref], 'dom_snapshots': [dom_ref], 'diagnostic_parent': None,
                      'transformations': [], 'product_route_evidence': None, 'elapsed_ms': 1}
            add('render.json', 'RenderArtifact', render)
            manifest = {'schema_version': '2.0', 'bundle_id': 'evaluation-1', 'status': 'closed',
                        'source_bundle_digest': source['manifest_sha256'], 'created_at': '2026-01-01T00:00:00Z',
                        'files': files, 'records': records}
            (root / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            self.assertEqual(verify_evaluation_bundle(root, source_folder)['manifest'], manifest)
            render_manifest = {**manifest, 'bundle_kind': 'render'}
            (root / 'manifest.json').write_text(json.dumps(render_manifest), encoding='utf-8')
            self.assertEqual(verify_render_bundle(root, source_folder)['manifest'], render_manifest)
            with self.assertRaises(ValueError):
                verify_evaluation_bundle(root, source_folder)
            def refresh_dom_and_render():
                dom_payload = json.dumps(dom).encode('utf-8')
                (root / 'dom.json').write_bytes(dom_payload)
                dom_ref['sha256'] = hashlib.sha256(dom_payload).hexdigest()
                files['dom.json'] = dom_ref['sha256']
                render_payload = json.dumps(render).encode('utf-8')
                (root / 'render.json').write_bytes(render_payload)
                records[-1]['ref']['sha256'] = hashlib.sha256(render_payload).hexdigest()
                files['render.json'] = records[-1]['ref']['sha256']
                (root / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            render['section_ids'] = ['unknown-section']
            refresh_dom_and_render()
            with self.assertRaisesRegex(ValueError, 'unknown document section'):
                verify_evaluation_bundle(root, source_folder)
            render['section_ids'] = ['section-1']
            refresh_dom_and_render()
            source_path.write_text('{}', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'Invalid Framework document'):
                verify_evaluation_bundle(root, source_folder)
            source_path.write_bytes(document_bytes)
            dom['elements'] = [{'element_id': 'element-1', 'section_id': 'wrong-section', 'widget_id': None,
                                'selector': '#element', 'rect': rect, 'visible_rect': rect, 'visible': True,
                                'client_width': 100, 'client_height': 100, 'scroll_width': 100, 'scroll_height': 100,
                                'overflow_x': 'visible', 'overflow_y': 'visible', 'clip': None,
                                'classification': 'content', 'exclusion_reason': None}]
            refresh_dom_and_render()
            with self.assertRaisesRegex(ValueError, 'DOM element references an unknown rendered section'):
                verify_evaluation_bundle(root, source_folder)
            dom['elements'] = []
            dom['observations'] = [{'id': 'observation-1', 'type': 'clip', 'status': 'candidate',
                                    'element_ids': ['missing-element'], 'axis': 'y', 'extent_css_px': 5,
                                    'region': rect, 'reason': 'Possible clipping', 'evidence': []}]
            refresh_dom_and_render()
            with self.assertRaisesRegex(ValueError, 'DOM observation references unknown element'):
                verify_evaluation_bundle(root, source_folder)
            dom['observations'] = []
            refresh_dom_and_render()
            with self.assertRaisesRegex(ValueError, 'Render does not reference|Unresolved typed evaluation reference'):
                # A PNG reference has the right shape but does not name a VisualArtifact record.
                render['visual_artifacts'] = [image]
                payload = json.dumps(render).encode('utf-8')
                (root / 'render.json').write_bytes(payload)
                records[-1]['ref']['sha256'] = hashlib.sha256(payload).hexdigest()
                files['render.json'] = records[-1]['ref']['sha256']
                (root / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
                verify_evaluation_bundle(root, source_folder)

    def test_closed_bundle_checks_source_identity_and_blob_hashes(self):
        digest = 'a' * 64
        source_blob = {'path': 'runs/run-1/document.json', 'sha256': digest,
                       'media_type': 'application/json'}
        source = {'manifest_sha256': 'b' * 64,
                  'manifest': {'files': {source_blob['path']: source_blob['sha256'],
                                         'runs/run-1/run.json': 'd' * 64}}}
        cause = {'category': 'unknown', 'status': 'unknown', 'confidence': 'unknown',
                 'diagnostic_method': None, 'evidence': [], 'counterevidence': [],
                 'diagnostic_artifacts': [], 'reviewer': None}
        defect = {'defect_id': 'defect-1', 'version': 1, 'issue_key': 'issue-1', 'type': 'clipping',
                  'severity': 'major', 'severity_source': 'expert', 'run_id': 'run-1',
                  'source_bundle_digest': source['manifest_sha256'], 'snapshot_ref': source_blob,
                  'stage': 'render', 'section_id': 'section-1', 'widget_id': None, 'viewport_ref': None,
                  'observations': ['Text is clipped'], 'impact': 'Text cannot be read',
                  'evidence': [source_blob], 'primary_criterion_id': 'DOM_CLIP',
                  'causes': [cause], 'previous_version_ref': None}
        with tempfile.TemporaryDirectory() as folder, patch('llm_eval.artifacts.verify_bundle', return_value=source):
            root = Path(folder)
            payload = json.dumps(defect).encode()
            (root / 'defect.json').write_bytes(payload)
            record = {'path': 'defect.json', 'sha256': hashlib.sha256(payload).hexdigest(),
                      'media_type': 'application/json'}
            manifest = {'schema_version': '2.0', 'bundle_id': 'evaluation-1', 'status': 'closed',
                        'source_bundle_digest': source['manifest_sha256'], 'created_at': '2026-01-01T00:00:00Z',
                        'files': {'defect.json': record['sha256']},
                        'records': [{'file': 'artifacts', 'entity': 'DefectRecord', 'ref': record}]}
            (root / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            self.assertEqual(verify_evaluation_bundle(root, 'unused')['manifest'], manifest)
            collision = root / source_blob['path']
            collision.parent.mkdir(parents=True)
            collision.write_bytes(b'derived content')
            manifest['files'][source_blob['path']] = hashlib.sha256(collision.read_bytes()).hexdigest()
            (root / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'path collides'):
                verify_evaluation_bundle(root, 'unused')
            collision.unlink()
            del manifest['files'][source_blob['path']]
            (root / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            (root / 'defect.json').write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError, 'digest mismatch'):
                verify_evaluation_bundle(root, 'unused')
            (root / 'defect.json').write_bytes(payload)
            manifest['source_bundle_digest'] = 'c' * 64
            (root / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'different generation bundle'):
                verify_evaluation_bundle(root, 'unused')


if __name__ == '__main__':
    unittest.main()
