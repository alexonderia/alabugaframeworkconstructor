import json
import queue
import subprocess
import threading
import time
from datetime import datetime, timezone
from uuid import uuid4
from ._node import LAB, ROOT, helper
from .prompts import DEFAULT, profile_ref, render
from .artifacts import _refs


def make_start(package, mode='preview', provider_id='fixture', profile=DEFAULT, run_id=None):
    route = {'provider_id': provider_id, 'configuration_ref': None, 'hardware_ref': None, 'transport_ref': None}
    return {'v': '1.0', 'type': 'start', 'run_id': run_id or str(uuid4()), 'mode': mode, **package,
            'routing': {'outline': dict(route), 'fill': dict(route)}, 'prompt_profile_ref': profile_ref(profile),
            'deadlines': {'call_ms': 120000, 'run_ms': 300000}}


def _validate_history(history, profile):
    records = history['records']
    effective_requests = history['effective_requests']
    if len(records) != len(effective_requests): raise ValueError('Incomplete replay effective requests')
    for record, recorded in zip(records, effective_requests):
        call, result = record['call'], record['result']
        if recorded != result['effective_prompt']:
            raise ValueError('Replay effective request differs from recorded result')
        if call['arguments'] is None:
            if recorded is not None: raise ValueError('Status cannot have an effective prompt')
            continue
        expected = render(profile, call['stage'], call['attempt'], call['arguments'], call['context'])
        unknown = result['outcome'] == 'error' and result['raw_availability'] == 'unknown' and result['error']['category'] in ('timeout', 'cancelled')
        if recorded != expected and not (unknown and recorded is None):
            raise ValueError('Replay profile does not reproduce the effective prompt')


def replay_start(start, messages, policy='automatic', profile=DEFAULT):
    if policy not in ('automatic', 'first'):
        raise ValueError('Unsupported replay policy')
    environment = next(m['data'] for m in messages if m.get('event') == 'environment')
    records = [m['data']['record'] for m in messages if m.get('event') == 'model_result']
    intents = {m['call_id']: m['effective_prompt'] for m in messages if m.get('type') == 'provider_intent'}
    for record in records:
        call = record['call']
        if call['arguments'] is not None and call['call_id'] in intents:
            expected = render(profile, call['stage'], call['attempt'], call['arguments'], call['context'])
            if intents[call['call_id']] != expected:
                raise ValueError('Replay profile does not reproduce the captured intent')
    history = {'environment_digest': environment['environment_digest'], 'context_digest': environment['context_digest'],
               'records': records, 'effective_requests': [r['result']['effective_prompt'] for r in records]}
    _validate_history(history, profile)
    return {**start, 'run_id': str(uuid4()), 'mode': 'replay', 'policy': policy, 'history': history}


def preview_history(start, messages, target, profile=DEFAULT):
    """Return the recorded prefix strictly before a requested generation call."""
    if target.get('stage') not in ('outline', 'fill') or not isinstance(target.get('attempt'), int) or target['attempt'] < 1:
        raise ValueError('Invalid preview target')
    history = replay_start(start, messages, profile=profile)['history']
    records = history['records']
    for i, record in enumerate(records):
        call = record['call']
        if call['op'] == 'generate' and all(call[key] == target.get(key) for key in ('stage', 'section_index', 'attempt')):
            records = records[:i]
            break
    return {**history, 'records': records, 'effective_requests': [r['result']['effective_prompt'] for r in records]}


def saved_fill_package(package, messages, section_index):
    """Use an actually saved outline and complete prefix for an isolated fill."""
    original = next((m for m in messages if m.get('type') == 'start'), None)
    if original is None or any(original[k] != package[k] for k in ('request', 'materials')):
        raise ValueError('Saved run does not match the selected generation input')
    count = package['request']['count']
    if not isinstance(section_index, int) or not 0 <= section_index < count:
        raise ValueError('Invalid saved fill index')
    for message in reversed(messages):
        if message.get('event') != 'snapshot': continue
        draft = message['data']
        outline, sections = draft.get('outline'), draft.get('sections')
        if not isinstance(outline, list) or len(outline) != count or not isinstance(sections, list): continue
        prefix = sections[:section_index]
        if len(prefix) != section_index or any(section is None for section in prefix): continue
        return {**package, 'profile': 'fill_snapshot',
                'verified_state': {'type': 'fill_snapshot', 'title': draft['title'], 'outline': outline,
                                   'only': section_index, 'prefix_sections': prefix,
                                   'origin': 'saved-run:' + original['run_id']}}
    raise ValueError('No saved outline and complete prefix for this fill index')


class BridgeRunner:
    def __init__(self):
        self.process = None
        self._write_lock = threading.Lock()
        self._calls_lock = threading.Lock()
        self._calls_changed = threading.Condition(self._calls_lock)
        self._active_calls = {}
        self._cancelled = threading.Event()
        self._cancel_errors = []

    def cancel(self, reason='user_cancelled'):
        if self.process and self.process.poll() is None:
            self._cancelled.set()
            try: self._send({'v': '1.0', 'type': 'cancel', 'run_id': self.run_id, 'reason': reason})
            except (BrokenPipeError, OSError): pass
            finally: self._cancel_calls()

    def _cancel_calls(self, call_id=None):
        with self._calls_lock:
            calls = list(self._active_calls.items())
        for active_id, provider in calls:
            if (call_id is None or call_id == active_id) and hasattr(provider, 'cancel'):
                try: provider.cancel(active_id)
                except Exception as error:
                    with self._calls_lock:
                        self._cancel_errors.append({'call_id': active_id, 'message': str(error) or type(error).__name__})

    def has_active_calls(self):
        with self._calls_lock: return bool(self._active_calls)

    def _send(self, message):
        with self._write_lock:
            self.process.stdin.write(json.dumps(message, ensure_ascii=False) + '\n')
            self.process.stdin.flush()

    def run(self, start, providers=None, profile=DEFAULT, journal=None, timeout=330,
            expected_environment_digest=None, on_event=None, collectors=(), context_checker=None,
            client_hardware_ref=None):
        runner_began = time.monotonic()
        runner_started = datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
        if start['mode'] == 'execute' and not providers:
            raise ValueError('Execute requires explicit providers')
        if start['mode'] != 'catalog' and start.get('prompt_profile_ref') != profile_ref(profile):
            raise ValueError('Prompt profile does not match start')
        if start['mode'] in ('preview', 'replay') and start.get('history'):
            _validate_history(start['history'], profile)
        self.run_id = start['run_id']
        self._cancelled.clear()
        self._cancel_errors.clear()
        self.process = subprocess.Popen(['node', '--import', 'tsx', str(LAB / 'bridge' / 'constructor.ts')],
            cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, encoding='utf-8', bufsize=1)
        events, stderr, messages = queue.Queue(), [], []
        def read_stdout():
            try:
                for line in self.process.stdout: events.put(('line', line))
            finally: events.put(('eof', None))
        def read_stderr():
            for line in self.process.stderr: stderr.append(line)
        threading.Thread(target=read_stdout, daemon=True).start()
        threading.Thread(target=read_stderr, daemon=True).start()
        deadline = time.monotonic() + timeout if timeout is not None else None
        pending = set()
        call_deadlines = {}
        expired_calls = {}
        timed_out = False
        active_collectors = []
        def record(message):
            messages.append(message)
            if journal: journal.append(message)
            if on_event: on_event(message)
        def record_late(call, result, capture_error):
            if isinstance(result, dict):
                record({'type': 'late_provider_result', 'run_id': self.run_id, 'call_id': call['call_id'],
                        'result': result, 'capture_error': capture_error})
        def stop_collectors():
            while active_collectors:
                collector = active_collectors.pop()
                try:
                    samples = collector.stop(self.run_id)
                    for sample in samples:
                        if sample.get('run_id') != self.run_id:
                            raise ValueError('Collector sample has a mismatched run_id')
                    helper({'op': 'validate_batch', 'items': [{'file': 'artifacts', 'entity': 'TelemetrySample',
                                                                 'value': sample} for sample in samples]})
                    for sample in samples: record({'type': 'collector_sample', 'run_id': self.run_id, 'sample': sample})
                except Exception as error:
                    record({'type': 'collector_error', 'run_id': self.run_id, 'message': str(error) or type(error).__name__})
        try:
            record(start)
            for collector in collectors:
                try:
                    collector.start(self.run_id)
                    active_collectors.append(collector)
                except Exception as error:
                    record({'type': 'collector_error', 'run_id': self.run_id, 'message': str(error) or type(error).__name__})
            self._send(start)
            while True:
                remaining = deadline - time.monotonic() if deadline is not None else None
                if remaining is not None and remaining <= 0:
                    if timed_out: raise TimeoutError('Bridge did not finish after cancellation')
                    timed_out = True
                    self.cancel('client_run_timeout')
                    deadline = time.monotonic() + 3
                    continue
                try: kind, line = events.get(timeout=remaining if remaining is not None else 0.5)
                except queue.Empty: continue
                except KeyboardInterrupt:
                    self.cancel('keyboard_interrupt')
                    deadline = time.monotonic() + 3
                    timed_out = True
                    continue
                if kind == 'eof': raise RuntimeError('Bridge ended without done: ' + ''.join(stderr))
                if kind == 'wire_ready':
                    call, wire, decision, gate = line
                    call_id = call['call_id']
                    if call_id not in pending or self._cancelled.is_set() or time.monotonic() >= call_deadlines[call_id]:
                        pending.discard(call_id)
                        expired_calls[call_id].set()
                        gate.set()
                        continue
                    if wire is not None and (not isinstance(wire, dict) or
                            any(str(key).lower() in ('headers', 'authorization', 'cookie') for key in wire)):
                        gate.set()
                        raise ValueError('Prepared wire request must omit authentication headers')
                    record({'type': 'wire_intent', 'run_id': self.run_id, 'call_id': call_id, 'wire_request': wire})
                    decision['send'] = (not self._cancelled.is_set() and call_id in pending and
                                        time.monotonic() < call_deadlines[call_id])
                    if not decision['send']:
                        pending.discard(call_id)
                        expired_calls[call_id].set()
                    gate.set()
                    continue
                if kind == 'provider':
                    call, result, capture_error = line
                    if call['call_id'] not in pending or self._cancelled.is_set():
                        record_late(call, result, capture_error)
                        pending.discard(call['call_id'])
                        continue
                    pending.discard(call['call_id'])
                    if capture_error:
                        record({'type': 'blob_capture_error', 'run_id': self.run_id,
                                'call_id': call['call_id'], 'message': capture_error})
                    if isinstance(result, BaseException):
                        result = {'v': '1.0', 'type': 'result', 'run_id': self.run_id, 'call_id': call['call_id'],
                                  'outcome': 'error', 'effective_prompt': call['_effective'],
                                  'raw_availability': 'unavailable' if call['arguments'] else 'not_applicable',
                                  'error': {'category': 'infra', 'message': str(result) or type(result).__name__,
                                            'retry_triggered': None, 'engine_code': None, 'evidence_ref': None}}
                    if result.get('run_id') != self.run_id or result.get('call_id') != call['call_id']:
                        raise ValueError('Provider returned a mismatched call')
                    record(result)
                    self._send(result)
                    continue
                message = json.loads(line)
                if message.get('v') != '1.0' or message.get('run_id') != self.run_id:
                    raise ValueError('Bridge protocol version or run_id mismatch')
                if message['type'] == 'done':
                    for expired in expired_calls.values(): expired.set()
                    self._cancel_calls()
                    with self._calls_changed:
                        self._calls_changed.wait_for(lambda: not self._active_calls, timeout=5)
                    while True:
                        try: remaining_kind, remaining = events.get_nowait()
                        except queue.Empty: break
                        if remaining_kind == 'provider': record_late(*remaining)
                    with self._calls_lock: failures = self._cancel_errors[:]
                    for failure in failures: record({'type': 'provider_cancel_error', 'run_id': self.run_id, **failure})
                    stop_collectors()
                    elapsed = int((time.monotonic() - runner_began) * 1000)
                    record({'type': 'client_run_timing', 'run_id': self.run_id, 'started_at': runner_started,
                            'elapsed_ms': elapsed, 'method': 'time.monotonic'})
                    if client_hardware_ref is not None:
                        sample = {'run_id': self.run_id, 'call_id': None, 'stage': 'run', 'layer': 'client',
                                  'hardware_ref': client_hardware_ref, 'metric_id': 'L_RUN_CLIENT', 'status': 'measured',
                                  'value': elapsed, 'reason': None, 'unit': 'ms', 'scope': 'process_tree', 'device_id': None,
                                  'relative_ms': elapsed, 'clock_id': 'client_monotonic', 'method': 'time.monotonic',
                                  'raw_ref': None, 'correlation': None}
                        record({'type': 'collector_sample', 'run_id': self.run_id, 'sample': sample})
                record(message)
                if message['type'] == 'trace' and message.get('event') == 'environment' and expected_environment_digest and \
                        message['data'].get('environment_digest') != expected_environment_digest:
                    raise ValueError('Constructor environment changed since experiment was created')
                if message['type'] == 'call':
                    call = message
                    if self._cancelled.is_set(): continue
                    started = datetime.fromisoformat(call['started_at'].replace('Z', '+00:00'))
                    age = max(0.0, (datetime.now(timezone.utc) - started).total_seconds())
                    call_deadlines[call['call_id']] = time.monotonic() + max(0.0, start['deadlines']['call_ms'] / 1000 - age)
                    expired_calls[call['call_id']] = threading.Event()
                    effective = None if call['arguments'] is None else render(profile, call['stage'], call['attempt'], call['arguments'], call['context'])
                    provider = providers[call['route']['provider_id']]
                    record({'type': 'provider_intent', 'run_id': self.run_id, 'call_id': call['call_id'],
                            'effective_prompt': effective, 'format': call['arguments']['format'] if call['arguments'] else None})
                    pending.add(call['call_id'])
                    with self._calls_changed:
                        if self._active_calls:
                            self._calls_changed.wait(timeout=min(1.0, start['deadlines']['call_ms'] / 2000))
                        busy = bool(self._active_calls)
                    if self._cancelled.is_set():
                        pending.discard(call['call_id'])
                        continue
                    if busy:
                        record({'type': 'provider_skipped', 'run_id': self.run_id, 'call_id': call['call_id'],
                                'reason': 'previous_provider_call_is_still_active'})
                        result = {'v': '1.0', 'type': 'result', 'run_id': self.run_id, 'call_id': call['call_id'],
                                  'outcome': 'error', 'effective_prompt': effective,
                                  'raw_availability': 'unavailable' if call['arguments'] else 'not_applicable',
                                  'error': {'category': 'busy', 'message': 'Previous provider request has not stopped',
                                            'retry_triggered': None, 'engine_code': None, 'evidence_ref': None}}
                        events.put(('provider', ({**call, '_effective': effective}, result, None)))
                        continue
                    if context_checker and call['op'] == 'generate':
                        assessment = context_checker(call, effective)
                        record({'type': 'context_check', 'run_id': self.run_id, 'call_id': call['call_id'], 'assessment': assessment})
                        if assessment.get('status') == 'measured' and assessment.get('value') is False:
                            result = {'v': '1.0', 'type': 'result', 'run_id': self.run_id, 'call_id': call['call_id'],
                                      'outcome': 'error', 'effective_prompt': effective, 'raw_availability': 'unavailable',
                                      'error': {'category': 'context', 'message': 'Prompt and output reserve exceed the context window',
                                                'retry_triggered': None, 'engine_code': None, 'evidence_ref': None}}
                            events.put(('provider', ({**call, '_effective': effective}, result, None)))
                            continue
                    if self._cancelled.is_set() or time.monotonic() >= call_deadlines[call['call_id']]:
                        pending.discard(call['call_id'])
                        expired_calls[call['call_id']].set()
                        record({'type': 'provider_skipped', 'run_id': self.run_id, 'call_id': call['call_id'],
                                'reason': 'call_deadline_expired_before_dispatch'})
                        continue
                    if hasattr(provider, 'prepare'): provider.prepare(call['call_id'])
                    with self._calls_lock: self._active_calls[call['call_id']] = provider
                    if self._cancelled.is_set(): self._cancel_calls(call['call_id'])
                    def invoke(call=call, provider=provider, effective=effective,
                               expired=expired_calls[call['call_id']]):
                        capture_error = None
                        result = RuntimeError('Provider call ended unexpectedly')
                        try:
                            if hasattr(provider, 'prepare_wire'):
                                wire = provider.prepare_wire(call, effective)
                                gate, decision = threading.Event(), {'send': False}
                                events.put(('wire_ready', (call, wire, decision, gate)))
                                while not gate.wait(0.05):
                                    if expired.is_set() or self._cancelled.is_set(): return
                                if not decision['send']: return
                            if expired.is_set() or self._cancelled.is_set(): return
                            result = provider.call(call, start, effective)
                            try:
                                for ref in _refs([result.get('error'), result.get('usage'), result.get('telemetry')]):
                                    if journal is None or not hasattr(provider, 'read_blob'):
                                        raise ValueError('Provider blob capture requires a journal and read_blob(ref)')
                                    journal.store_blob(ref, provider.read_blob(ref))
                            except Exception as exc:
                                capture_error = str(exc) or type(exc).__name__
                        except BaseException as exc: result = exc
                        finally:
                            if hasattr(provider, 'finish'):
                                try: provider.finish(call['call_id'])
                                except Exception as exc: capture_error = str(exc) or type(exc).__name__
                            events.put(('provider', ({**call, '_effective': effective}, result, capture_error)))
                            with self._calls_changed:
                                self._active_calls.pop(call['call_id'], None)
                                self._calls_changed.notify_all()
                    threading.Thread(target=invoke, daemon=True).start()
                elif message['type'] == 'done':
                    if message.get('preview'):
                        call = message['preview']
                        message['effective_preview'] = render(profile, call['stage'], call['attempt'], call['arguments'], call['context'])
                    return messages
                elif message['type'] not in ('trace', 'error'):
                    raise ValueError('Unexpected bridge message: ' + message['type'])
                elif message['type'] == 'trace' and message['event'] == 'model_result':
                    pending.discard(message.get('call_id'))
                    if message.get('call_id') in expired_calls: expired_calls[message['call_id']].set()
                    self._cancel_calls(message.get('call_id'))
        except BaseException as exc:
            record({'type': 'runner_error', 'message': str(exc) or type(exc).__name__, 'run_id': self.run_id,
                    'started_at': runner_started, 'elapsed_ms': int((time.monotonic() - runner_began) * 1000)})
            raise
        finally:
            for expired in expired_calls.values(): expired.set()
            stop_collectors()
            self._cancel_calls()
            with self._calls_changed:
                self._calls_changed.wait_for(lambda: not self._active_calls, timeout=5)
            if self.process.poll() is None:
                self.process.terminate()
                try: self.process.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    self.process.kill()
                    self.process.wait()
            for stream in (self.process.stdin, self.process.stdout, self.process.stderr):
                if stream: stream.close()
            self.process = None
            if journal: journal.seal()
