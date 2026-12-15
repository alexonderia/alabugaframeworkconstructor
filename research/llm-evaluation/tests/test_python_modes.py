"""Python-to-bridge coverage using only the local Lumen fixture provider."""
import copy
import unittest
from pathlib import Path
from llm_eval.dataset import Dataset
from llm_eval.providers import FixtureProvider
from llm_eval.runner import BridgeRunner, make_start, replay_start


class ModeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dataset = Dataset(Path('tests/fixtures/lumen'))

    def package(self, group, name):
        return self.dataset.input(group, {'id': name, 'version': 1})

    def execute(self, package, providers=None):
        start = make_start(package, 'execute')
        messages = BridgeRunner().run(start, providers or {'fixture': FixtureProvider()})
        return start, messages

    def test_document_outline_and_fill_modes(self):
        for group, name, profile in [
            ('websites', 'web_lumen_strict', 'document_staged'),
            ('websites', 'web_lumen_free', 'document_staged'),
            ('websites', 'web_lumen_plan', 'outline_only'),
            ('presentations', 'pres_lumen_doc', 'document_staged'),
            ('presentations', 'pres_lumen_fill', 'fill_snapshot'),
        ]:
            with self.subTest(name=name):
                package = self.package(group, name)
                self.assertEqual(package['profile'], profile)
                _, messages = self.execute(package)
                self.assertEqual(messages[-1]['status'], 'completed', messages[-1].get('reason'))
                self.assertTrue(any(m.get('event') == 'snapshot' for m in messages))

    def test_direct_fragments_and_mixed_routes(self):
        for kind in ('page', 'presentation'):
            package = self.package('presentations', 'pres_lumen_fill')
            package['profile'] = 'fragment_direct'
            package['verified_state'] = None
            package['request']['kind'] = kind
            _, messages = self.execute(package)
            self.assertEqual(messages[-1]['status'], 'completed', messages[-1].get('reason'))
        package = self.package('websites', 'web_lumen_strict')
        start = make_start(package, 'execute')
        start['routing']['outline']['provider_id'] = 'a'
        start['routing']['fill']['provider_id'] = 'b'
        messages = BridgeRunner().run(start, {'a': FixtureProvider(), 'b': FixtureProvider()})
        self.assertEqual(messages[-1]['status'], 'completed')
        self.assertEqual({m['route']['provider_id'] for m in messages if m.get('type') == 'call'}, {'a', 'b'})

    def test_invalid_response_retries_and_replay_rejects_damage(self):
        fixture = FixtureProvider()
        class InvalidOnce:
            invalid = False
            def call(self, call, start, effective):
                result = fixture.call(call, start, effective)
                if call['op'] == 'generate' and not self.invalid:
                    self.invalid = True
                    result['payload'] = {'invalid': 'payload'}
                return result
        start, messages = self.execute(self.package('websites', 'web_lumen_strict'), {'fixture': InvalidOnce()})
        self.assertEqual(messages[-1]['status'], 'completed')
        self.assertGreaterEqual(messages[-1]['retries'], 1)
        first = BridgeRunner().run(replay_start(start, messages, policy='first'))
        self.assertEqual(first[-1]['status'], 'first_stopped')
        replay = replay_start(start, messages)
        replay['history']['records'][0]['sha256'] = '0' * 64
        failed = BridgeRunner().run(replay)
        self.assertEqual(failed[-1]['status'], 'infra')
        self.assertTrue(any(m.get('code') == 'replay_incompatible' for m in failed))

    def test_oom_is_not_hidden_or_retried_by_client(self):
        fixture = FixtureProvider()
        class OOM:
            calls = 0
            def call(self, call, start, effective):
                if call['op'] == 'status': return fixture.call(call, start, effective)
                self.calls += 1
                return {'v': '1.0', 'type': 'result', 'run_id': call['run_id'], 'call_id': call['call_id'],
                        'effective_prompt': effective, 'raw_availability': 'unavailable', 'outcome': 'error',
                        'error': {'category': 'oom', 'message': 'fixture out of memory', 'engine_code': 'OOM',
                                  'retry_triggered': None, 'evidence_ref': None}}
        provider = OOM()
        _, messages = self.execute(self.package('websites', 'web_lumen_plan'), {'fixture': provider})
        oom_records = [m for m in messages if m.get('event') == 'model_result' and
                       m['data']['record']['result'].get('error', {}).get('category') == 'oom']
        self.assertTrue(oom_records)
        self.assertEqual(provider.calls, len(oom_records))


if __name__ == '__main__': unittest.main()
