"""Check real export boundary for the extended release with an offline fixture."""
import tempfile
import unittest
from pathlib import Path

from llm_eval.artifacts import verify_bundle
from llm_eval.configurations import model_config, hardware_profile, transport_profile, registry, experiment_config
from llm_eval.dataset import Dataset
from llm_eval.experiment import Experiment
from llm_eval.export import export_experiment
from llm_eval.prompts import DEFAULT
from llm_eval.providers import FixtureProvider

LAB = Path(__file__).resolve().parents[1]


class MediaFixture(FixtureProvider):
    def call(self, call, start, effective):
        if call['op'] == 'status':
            return super().call(call, start, effective)
        return {'v': '1.0', 'type': 'result', 'run_id': call['run_id'], 'call_id': call['call_id'],
                'outcome': 'ok', 'effective_prompt': effective, 'raw_availability': 'parsed_only',
                'payload': {'composition': 'split', 'content': {
                    'slot0': {'heading': 'Занятие наставников', 'sourceId': 'F2'},
                    'slot1': {'asset': 'dialogue', 'alt': 'Схема диалога'}}}}


class TableFixture(FixtureProvider):
    """Fixed route smoke fixture; it is not a semantic quality reference."""
    def call(self, call, start, effective):
        if call['op'] == 'status':
            return super().call(call, start, effective)
        properties = call['arguments']['format']['properties']
        if 'sections' in properties:
            fields = properties['sections']['items']['properties']
            headings = ['Назначение', 'Возможности', 'Показатели', 'Сравнение режимов', 'Итоги пилота']
            payload = {'title': 'Пробный сервис', 'sections': [
                {'title': title, 'composition': 'table' if i == 3 else 'text',
                 'purpose': fields['purpose']['enum'][i]} for i, title in enumerate(headings)]}
        else:
            fields = properties['content']['properties']['slot0']['properties']
            heading = fields['heading']['const']
            texts = {'Возможности': 'Сотрудник регистрирует выдачу, возврат и состояние инструмента; руководитель видит открытые выдачи.',
                     'Показатели': 'В пробном запуске участвовали две мастерские и 48 единиц инструмента.',
                     'Итоги пилота': 'Через четыре недели координатор собирает замечания мастеров и решает, продолжать ли пробный запуск.'}
            if 'sourceId' in fields:
                slot0 = {'heading': heading, 'sourceId': fields['sourceId']['enum'][0]}
            else:
                text = fields['text'].get('const', texts.get(heading))
                if 'pattern' in fields['text']:
                    text = f'{heading}: {text}'
                slot0 = {'heading': heading, 'text': text}
            content = {'slot0': slot0}
            if properties['composition']['const'] == 'table':
                content['slot1'] = {'columns': ['Режим', 'Доступ'], 'rows': [
                    ['А', 'Один общий терминал'], ['Б', 'Два служебных планшета']]}
            payload = {'composition': properties['composition']['const'], 'content': content}
        return {'v': '1.0', 'type': 'result', 'run_id': call['run_id'], 'call_id': call['call_id'],
                'outcome': 'ok', 'effective_prompt': effective, 'raw_availability': 'parsed_only',
                'payload': payload}


class ExtendedBundleBoundary(unittest.TestCase):
    def test_generation_bundle_excludes_evaluation_contents_and_rubric(self):
        dataset = Dataset(LAB / 'datasets' / 'development_extended_2026_v2')
        tasks = dataset.tasks(id='pres_welcome_image_fill')
        model = model_config('fixture_model', 'fixture', 'fixture')
        host = hardware_profile('fixture_host', 'inference_host')
        client = hardware_profile('fixture_client', 'client')
        transport = transport_profile('fixture_transport', 'local_engine')
        records = [('ModelConfig', model), ('HardwareProfile', host), ('HardwareProfile', client),
                   ('TransportProfile', transport), ('PromptProfile', DEFAULT)]
        refs = registry(records)
        def ref(entity, value):
            return refs[(entity, value['id'], value['version'])]
        arm = {'outline': 'fixture', 'fill': 'fixture',
               'stage_configuration_refs': {'outline': None, 'fill': ref('ModelConfig', model)},
               'hardware_ref': ref('HardwareProfile', host), 'client_hardware_ref': ref('HardwareProfile', client),
               'transport_ref': ref('TransportProfile', transport), 'prompt_profile_ref': ref('PromptProfile', DEFAULT)}
        # Match the existing export tests: system temporary files are removed
        # automatically and avoid Windows' long checkout path for journal files.
        with tempfile.TemporaryDirectory(prefix='stage3-bundle-') as parent:
            experiment = Experiment.create(parent, dataset, tasks, {'arm_fixture': arm}, configurations=records,
                                           experiment_kind='E02', experiment_profile='fill_snapshot')
            attempts = experiment.run(dataset, {'fixture': MediaFixture()})
            self.assertEqual(attempts[-1]['status'], 'completed')
            config_arm = {'arm_id': 'arm_fixture', **{key: arm[key] for key in ('stage_configuration_refs',
                          'hardware_ref', 'client_hardware_ref', 'transport_ref', 'prompt_profile_ref')}}
            config = experiment_config(experiment, 'E02', [config_arm], 'fill_snapshot')
            bundle = Path(parent) / 'bundle'
            export_experiment(experiment, dataset, bundle, config)
            manifest = verify_bundle(bundle)['manifest']
            self.assertTrue(any(path.endswith('assets/dialogue.svg') for path in manifest['files']))
            self.assertFalse(any('/evaluation/' in path for path in manifest['files']))
            for path in manifest['files']:
                data = (bundle / path).read_bytes()
                self.assertNotIn('R_TABLE_ROLE'.encode(), data, path)
                self.assertNotIn('Применение общих рубрик качества'.encode(), data, path)

    def test_new_task_bundle_excludes_rules_and_rubric(self):
        dataset = Dataset(LAB / 'datasets' / 'development_extended_2026_v2')
        tasks = dataset.tasks(id='web_route_product_table')
        model = model_config('fixture_model', 'fixture', 'fixture')
        host = hardware_profile('fixture_host', 'inference_host')
        client = hardware_profile('fixture_client', 'client')
        transport = transport_profile('fixture_transport', 'local_engine')
        records = [('ModelConfig', model), ('HardwareProfile', host), ('HardwareProfile', client),
                   ('TransportProfile', transport), ('PromptProfile', DEFAULT)]
        refs = registry(records)
        def ref(entity, value):
            return refs[(entity, value['id'], value['version'])]
        arm = {'outline': 'fixture', 'fill': 'fixture',
               'stage_configuration_refs': {'outline': ref('ModelConfig', model), 'fill': ref('ModelConfig', model)},
               'hardware_ref': ref('HardwareProfile', host), 'client_hardware_ref': ref('HardwareProfile', client),
               'transport_ref': ref('TransportProfile', transport), 'prompt_profile_ref': ref('PromptProfile', DEFAULT)}
        with tempfile.TemporaryDirectory(prefix='stage3-new-bundle-') as parent:
            experiment = Experiment.create(parent, dataset, tasks, {'arm_fixture': arm}, configurations=records,
                                           experiment_kind='E01', experiment_profile='document_staged')
            attempts = experiment.run(dataset, {'fixture': TableFixture()})
            self.assertEqual(attempts[-1]['status'], 'completed')
            config_arm = {'arm_id': 'arm_fixture', **{key: arm[key] for key in ('stage_configuration_refs',
                          'hardware_ref', 'client_hardware_ref', 'transport_ref', 'prompt_profile_ref')}}
            config = experiment_config(experiment, 'E01', [config_arm], 'document_staged')
            bundle = Path(parent) / 'bundle'
            export_experiment(experiment, dataset, bundle, config)
            manifest = verify_bundle(bundle)['manifest']
            self.assertTrue(any('web_route_product_table@1' in path for path in manifest['files']))
            self.assertFalse(any('/evaluation/' in path for path in manifest['files']))
            for path in manifest['files']:
                data = (bundle / path).read_bytes()
                self.assertNotIn(b'R_TABLE_ROLE', data, path)
                self.assertNotIn('Применение общих рубрик качества'.encode(), data, path)


if __name__ == '__main__':
    unittest.main()
