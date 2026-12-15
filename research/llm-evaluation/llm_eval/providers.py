import json
import subprocess
import threading
from typing import Protocol
from ._node import LAB, ROOT, helper


class Provider(Protocol):
    def call(self, call: dict, start: dict, effective: dict | None) -> dict: ...


class FixtureProvider:
    def call(self, call, start, effective):
        return helper({'op': 'fixture', 'call': call, 'start': start, 'effective': effective})


class ConstructorHTTP:
    def __init__(self, endpoint, model, timeout_ms=120000):
        self.endpoint, self.model, self.timeout_ms = endpoint, model, timeout_ms
        self._lock = threading.Lock()
        self._active = {}
        self._cancelled = set()
        self._prepared = set()

    def prepare_wire(self, call, effective):
        return helper({'op': 'http_intent', 'endpoint': self.endpoint, 'model': self.model,
                       'call': call, 'effective': effective})

    def prepare(self, call_id):
        with self._lock:
            self._cancelled.discard(call_id)
            self._prepared.add(call_id)

    def finish(self, call_id):
        with self._lock:
            if call_id not in self._active:
                self._cancelled.discard(call_id)
                self._prepared.discard(call_id)

    def cancel(self, call_id):
        """Stop the adapter process, closing its active HTTP connection."""
        with self._lock:
            if call_id not in self._prepared: return
            self._cancelled.add(call_id)
            process = self._active.get(call_id)
            if process is not None and process.poll() is None:
                process.terminate()

    def call(self, call, start, effective):
        command = {'op': 'http', 'endpoint': self.endpoint, 'model': self.model,
                   'call': call, 'effective': effective, 'timeout_ms': self.timeout_ms}
        call_id = call['call_id']
        with self._lock:
            if call_id in self._cancelled:
                self._cancelled.discard(call_id)
                self._prepared.discard(call_id)
                raise RuntimeError('Provider call cancelled')
            self._prepared.add(call_id)
            process = subprocess.Popen(['node', '--import', 'tsx', str(LAB / 'bridge' / 'python-helper.ts')],
                cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                text=True, encoding='utf-8')
            self._active[call_id] = process
        try:
            try:
                stdout, stderr = process.communicate(json.dumps(command, ensure_ascii=False) + '\n',
                                                     timeout=self.timeout_ms / 1000 + 10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.communicate()
                raise TimeoutError('Constructor HTTP adapter timed out') from None
            if process.returncode:
                raise RuntimeError('Constructor HTTP adapter stopped: ' + stderr.strip())
            response = json.loads(stdout)
            if not response['ok']: raise ValueError(response['error'])
            return response['value']
        finally:
            with self._lock:
                self._active.pop(call_id, None)
                self._cancelled.discard(call_id)
                self._prepared.discard(call_id)
