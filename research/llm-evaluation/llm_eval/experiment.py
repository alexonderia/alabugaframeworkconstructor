"""Sequential experiment execution with an immutable plan and append-only attempts."""
import json
import hashlib
import os
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
from .artifacts import Journal, read_journal
from .dataset import schedule
from .runner import BridgeRunner, make_start
from .prompts import DEFAULT, profile_ref


class Experiment:
    def __init__(self, path):
        self.path = Path(path).resolve()
        plan_bytes = (self.path / 'plan.json').read_bytes()
        self._plan_digest = hashlib.sha256(plan_bytes).hexdigest()
        digest_path = self.path / 'plan.sha256'
        self._legacy = not digest_path.is_file()
        if not self._legacy and digest_path.read_text(encoding='ascii').strip() != self._plan_digest:
            raise ValueError('Experiment plan digest mismatch')
        self.plan = json.loads(plan_bytes.decode('utf-8'))
        self._stop = threading.Event()
        self._runner = None

    def cancel(self):
        self._stop.set()
        if self._runner is not None: self._runner.cancel('experiment_cancelled')

    @classmethod
    def create(cls, root, dataset, tasks, arms, repeats=1, seed=0, profile=DEFAULT, configurations=None,
               experiment_kind='E01', experiment_profile=None, limits=None):
        from .environment import capture_source_snapshot
        from .configurations import registry
        from .artifacts import _check_secrets
        if experiment_kind not in ('E01', 'E02', 'E03'): raise ValueError('Unsupported experiment kind')
        if not tasks: raise ValueError('An experiment needs at least one task')
        def route(task):
            if task['stage'] == 'outline': return 'outline_only'
            if task['stage'] == 'fill': return 'fill_snapshot'
            return 'document_staged' if task['scope'] == 'document' else 'fragment_direct'
        profiles = {route(task) for task in tasks}
        if experiment_profile is None and len(profiles) == 1: experiment_profile = next(iter(profiles))
        if profiles != {experiment_profile}: raise ValueError('Tasks must share the frozen experiment profile')
        if experiment_kind == 'E02' and experiment_profile not in ('outline_only', 'fill_snapshot'):
            raise ValueError('E02 requires isolated outline or fill tasks')
        if experiment_kind == 'E03' and experiment_profile != 'document_staged':
            raise ValueError('E03 requires staged document tasks')
        if not isinstance(seed, int) or isinstance(seed, bool) or seed < 0: raise ValueError('Seed must be a nonnegative integer')
        limits = limits or {'elapsed_ms': None, 'trials': None, 'vram_bytes': None, 'ram_bytes': None}
        if set(limits) != {'elapsed_ms', 'trials', 'vram_bytes', 'ram_bytes'}:
            raise ValueError('Invalid experiment limits')
        if any(value is not None and (not isinstance(value, int) or isinstance(value, bool) or value < 1)
               for value in limits.values()): raise ValueError('Limits must be positive integers or null')
        if limits['vram_bytes'] is not None or limits['ram_bytes'] is not None:
            raise ValueError('The selected runner cannot enforce inference-host memory limits')
        if configurations is not None:
            _check_secrets(configurations)
            known = registry(configurations)
            def check(entity, ref):
                if ref is None: return
                if known.get((entity, ref['id'], ref['version'])) != ref:
                    raise ValueError('Missing or mismatched frozen configuration: ' + entity)
            for arm in arms.values():
                for ref in arm['stage_configuration_refs'].values(): check('ModelConfig', ref)
                for name in ('hardware_ref', 'client_hardware_ref'): check('HardwareProfile', arm[name])
                check('TransportProfile', arm['transport_ref'])
                check('PromptProfile', arm['prompt_profile_ref'])
                if arm['prompt_profile_ref'] != profile_ref(profile):
                    raise ValueError('Arm prompt does not match the selected profile')
        snapshot = capture_source_snapshot()
        path = Path(root) / ('exp_' + uuid4().hex)
        path.mkdir(parents=True, exist_ok=False)
        snapshot_bytes = (json.dumps(snapshot, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
        with (path / 'source_snapshot.json').open('xb') as output:
            output.write(snapshot_bytes)
            output.flush()
            os.fsync(output.fileno())
        digest = hashlib.sha256((dataset.root / 'release.json').read_bytes()).hexdigest()
        plan = {'experiment_id': path.name, 'dataset_sha256': digest, 'dataset_release': dataset.release['release_id'],
                'source_snapshot_sha256': hashlib.sha256(snapshot_bytes).hexdigest(),
                'environment_digest': snapshot['environment_digest'],
                'experiment_kind': experiment_kind, 'experiment_profile': experiment_profile,
                'limits': limits,
                'assignments': schedule(tasks, list(arms), repeats, seed),
                'arms': arms, 'repeats': repeats, 'seed': seed, 'prompt_profile_ref': profile_ref(profile)}
        if configurations is not None:
            config_bytes = (json.dumps(configurations, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
            with (path / 'configurations.json').open('xb') as output:
                output.write(config_bytes)
                output.flush()
                os.fsync(output.fileno())
            plan['configurations_sha256'] = hashlib.sha256(config_bytes).hexdigest()
        temporary = path / 'plan.tmp'
        plan_bytes = (json.dumps(plan, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
        with temporary.open('xb') as output:
            output.write(plan_bytes)
            output.flush()
            os.fsync(output.fileno())
        os.link(temporary, path / 'plan.json')
        temporary.unlink()
        with (path / 'plan.sha256').open('x', encoding='ascii') as output:
            output.write(hashlib.sha256(plan_bytes).hexdigest() + '\n')
            output.flush()
            os.fsync(output.fileno())
        return cls(path)

    def attempts(self):
        result = []
        for directory in sorted((self.path / 'runs').glob('*')):
            if directory.is_symlink() or not directory.resolve().is_relative_to(self.path):
                raise ValueError('Run directory escapes the experiment root')
            files = sorted(directory.glob('*.json'))
            if not files: continue
            records, _ = read_journal(directory)
            meta = records[0]
            if meta.get('type') != 'assignment': continue
            done = next((entry for entry in reversed(records) if entry.get('type') == 'done'), None)
            result.append({**meta, 'run_id': directory.name, 'status': done['status'] if done else 'interrupted'})
        return sorted(result, key=lambda item: item.get('created_at', ''))

    def run(self, dataset, providers, profile=DEFAULT, on_progress=None, on_event=None, allow_real=False, collectors=(),
            token_counters=None, retry_failed=False, retry_infra=False):
        from .environment import verify_current_laboratory
        from .providers import ConstructorHTTP, FixtureProvider
        if self._legacy:
            raise ValueError('Legacy experiment lacks a frozen plan digest and source snapshot; it remains readable but cannot be resumed safely')
        if not allow_real and any(not isinstance(provider, FixtureProvider) for provider in providers.values()):
            raise ValueError('Real providers require explicit allow_real=True')
        self._stop.clear()
        if hashlib.sha256((self.path / 'plan.json').read_bytes()).hexdigest() != self._plan_digest:
            raise ValueError('Experiment plan changed after opening')
        if profile_ref(profile) != self.plan['prompt_profile_ref']:
            raise ValueError('Profile differs from the frozen experiment plan')
        if hashlib.sha256((dataset.root / 'release.json').read_bytes()).hexdigest() != self.plan['dataset_sha256']:
            raise ValueError('Dataset release differs from the frozen experiment plan')
        snapshot_bytes = (self.path / 'source_snapshot.json').read_bytes()
        if hashlib.sha256(snapshot_bytes).hexdigest() != self.plan['source_snapshot_sha256']:
            raise ValueError('Frozen source snapshot digest mismatch')
        verify_current_laboratory(json.loads(snapshot_bytes.decode('utf-8')))
        frozen = []
        if 'configurations_sha256' in self.plan:
            config_bytes = (self.path / 'configurations.json').read_bytes()
            if hashlib.sha256(config_bytes).hexdigest() != self.plan['configurations_sha256']:
                raise ValueError('Frozen configuration snapshot digest mismatch')
            frozen = json.loads(config_bytes.decode('utf-8'))
        elif allow_real:
            raise ValueError('Real generation requires frozen configurations')
        if frozen:
            models = {(value['id'], value['version']): value for entity, value in frozen if entity == 'ModelConfig'}
            for arm in self.plan['arms'].values():
                for phase in ('outline', 'fill'):
                    ref = arm['stage_configuration_refs'][phase]
                    if ref is None: continue
                    model = models[(ref['id'], ref['version'])]
                    provider = providers[arm[phase]]
                    if isinstance(provider, ConstructorHTTP):
                        if provider.model != model['model_id']:
                            raise ValueError('HTTP provider model differs from the frozen configuration')
                    elif isinstance(provider, FixtureProvider):
                        if model['engine'] != 'fixture': raise ValueError('Fixture provider requires a fixture model')
                    elif getattr(provider, 'configuration_ref', None) != ref:
                        raise ValueError('Custom provider must expose its frozen configuration_ref')
        previous = self.attempts()
        elapsed_before = 0
        for attempt in previous:
            journal, _ = read_journal(self.path / 'runs' / attempt['run_id'])
            terminal = next((m for m in reversed(journal) if m.get('type') == 'client_run_timing'), None)
            if terminal is None:
                terminal = next((m for m in reversed(journal) if m.get('type') in ('done', 'runner_error')), None)
            if terminal and terminal.get('elapsed_ms') is not None: elapsed_before += terminal['elapsed_ms']
        began = time.monotonic()
        limits = self.plan['limits']
        for assignment in self.plan['assignments']:
            if self._stop.is_set(): break
            attempts = [a for a in previous if a['assignment_id'] == assignment['assignment_id']]
            if any(a['status'] == 'completed' for a in attempts): continue
            if attempts and ((attempts[-1]['status'] == 'failed' and not retry_failed) or
                             (attempts[-1]['status'] == 'infra' and not retry_infra)):
                continue
            if limits['trials'] is not None and len(previous) >= limits['trials']: break
            remaining_ms = (limits['elapsed_ms'] - elapsed_before - int((time.monotonic() - began) * 1000)
                            if limits['elapsed_ms'] is not None else None)
            if remaining_ms is not None and remaining_ms <= 0: break
            task, arm = assignment['task'], self.plan['arms'][assignment['arm']]
            package = dataset.input(task['set'], task['ref'])
            remaining_ms = (limits['elapsed_ms'] - elapsed_before - int((time.monotonic() - began) * 1000)
                            if limits['elapsed_ms'] is not None else None)
            if remaining_ms is not None and remaining_ms <= 0: break
            journal = Journal(self.path / 'runs')
            meta = {'type': 'assignment', 'assignment_id': assignment['assignment_id'],
                    'parent_run_id': attempts[-1]['run_id'] if attempts else None,
                    'created_at': datetime.now(timezone.utc).isoformat()}
            journal.append(meta)
            start = make_start(package, mode='execute', profile=profile, run_id=journal.run_id)
            if frozen:
                transport_ref = arm['transport_ref']
                transport = next(value for entity, value in frozen if entity == 'TransportProfile' and
                                 value['id'] == transport_ref['id'] and value['version'] == transport_ref['version'])
                start['deadlines'] = {key: transport['timeouts'][key] for key in ('call_ms', 'run_ms')}
            for stage in ('outline', 'fill'):
                start['routing'][stage]['provider_id'] = arm[stage]
                if 'stage_configuration_refs' in arm:
                    start['routing'][stage]['configuration_ref'] = arm['stage_configuration_refs'][stage]
                    start['routing'][stage]['hardware_ref'] = arm['hardware_ref']
                    start['routing'][stage]['transport_ref'] = arm['transport_ref']
            if on_progress: on_progress(assignment, journal.run_id)
            try:
                self._runner = BridgeRunner()
                runner = self._runner
                def context_checker(call, effective):
                    from .dataset import check_context
                    ref = call['route']['configuration_ref']
                    if not frozen or ref is None:
                        return {'status': 'missing', 'value': None, 'reason': 'configuration_unavailable'}
                    model = models[(ref['id'], ref['version'])]
                    counter = (token_counters or {}).get(call['route']['provider_id'])
                    return check_context(call, effective, model['context_window_tokens']['effective'],
                                         model['max_output_tokens']['effective'], counter)
                run_timeout = start['deadlines']['run_ms']
                timeout = run_timeout / 1000 + 5 if run_timeout is not None else None
                if remaining_ms is not None:
                    timeout = min(timeout, remaining_ms / 1000) if timeout is not None else remaining_ms / 1000
                messages = self._runner.run(start, providers, profile, journal,
                                            expected_environment_digest=self.plan.get('environment_digest'),
                                            on_event=on_event, collectors=collectors, timeout=timeout,
                                            context_checker=context_checker,
                                            client_hardware_ref=arm.get('client_hardware_ref'))
            finally:
                self._runner = None
            previous.append({**meta, 'run_id': journal.run_id, 'status': messages[-1]['status']})
            if runner.has_active_calls():
                if on_event: on_event({'type': 'experiment_stopped', 'reason': 'provider_call_still_active'})
                break
            if messages[-1]['status'] == 'cancelled': break
        return previous
