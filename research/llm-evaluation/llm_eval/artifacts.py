"""Append-only run journals and validated, content-addressed generation bundles."""
import hashlib
import json
import os
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4
from ._node import helper


class Journal:
    def __init__(self, root, run_id=None):
        self.run_id = run_id or str(uuid4())
        if not isinstance(self.run_id, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,127}', self.run_id):
            raise ValueError('Invalid run identifier')
        self.path = Path(root) / self.run_id
        self.path.mkdir(parents=True, exist_ok=False)
        self.index = 0
        self._previous = '0' * 64
        self._lock = threading.RLock()
        self._closed = False

    def append(self, item):
        with self._lock:
            if self._closed: raise ValueError('Journal is sealed')
            return self._append(item)

    def _append(self, item):
        next_index = self.index + 1
        path = self.path / f'{next_index:06d}.json'
        temporary = path.with_name(path.name + '.' + uuid4().hex + '.tmp')
        digest = _digest(self._previous.encode('ascii') + b'\0' + _json_bytes(item))
        envelope = {'previous_sha256': self._previous, 'sha256': digest, 'value': item}
        try:
            with temporary.open('x', encoding='utf-8', newline='\n') as file:
                json.dump(envelope, file, ensure_ascii=False, indent=2, allow_nan=False)
                file.flush()
                os.fsync(file.fileno())
            # Publishing a hard link is atomic and fails if the target already exists.
            os.link(temporary, path)
            self.index = next_index
            self._previous = digest
        finally:
            temporary.unlink(missing_ok=True)

    def store_blob(self, ref, data):
        with self._lock:
            if self._closed: raise ValueError('Journal is sealed')
            return self._store_blob(ref, data)

    def _store_blob(self, ref, data):
        prefix = f'runs/{self.run_id}/blobs/'
        if not ref['path'].startswith(prefix):
            raise ValueError('Provider blob must be under its run-specific blobs directory')
        if not isinstance(data, bytes) or _digest(data) != ref['sha256']:
            raise ValueError('Provider blob digest mismatch')
        target = _safe_path(self.path, 'blobs/' + ref['path'][len(prefix):])
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            if _digest(target.read_bytes()) != ref['sha256']: raise ValueError('Provider blob path collision')
            return
        temporary = target.with_name(target.name + '.' + uuid4().hex + '.tmp')
        try:
            with temporary.open('xb') as output:
                output.write(data)
                output.flush()
                os.fsync(output.fileno())
            try: os.link(temporary, target)
            except FileExistsError:
                if _digest(target.read_bytes()) != ref['sha256']: raise
        finally:
            temporary.unlink(missing_ok=True)

    def seal(self):
        with self._lock: self._closed = True


def read_journal(path):
    """Return (records, integrity_checked); legacy raw journals stay readable."""
    files = sorted(Path(path).glob('*.json'))
    records, previous, mode = [], '0' * 64, None
    for index, file in enumerate(files, 1):
        if file.name != f'{index:06d}.json': raise ValueError('Journal sequence has a gap')
        if file.is_symlink(): raise ValueError('Journal entries cannot be symlinks')
        entry = json.loads(file.read_text(encoding='utf-8'))
        chained = isinstance(entry, dict) and set(entry) == {'previous_sha256', 'sha256', 'value'}
        if mode is None: mode = chained
        if mode != chained: raise ValueError('Mixed legacy and chained journal entries')
        if chained:
            expected = _digest(previous.encode('ascii') + b'\0' + _json_bytes(entry['value']))
            if entry['previous_sha256'] != previous or entry['sha256'] != expected:
                raise ValueError('Journal digest mismatch: ' + file.name)
            previous = expected
            records.append(entry['value'])
        else:
            records.append(entry)
    return records, bool(mode)


def _safe_path(root, name):
    if not isinstance(name, str) or not name or '\\' in name or ':' in name or any(ord(c) < 32 for c in name):
        raise ValueError('Invalid bundle path')
    if any(part in ('', '.', '..') for part in name.split('/')):
        raise ValueError('Invalid bundle path: ' + name)
    path = root.joinpath(*name.split('/'))
    if not path.resolve().is_relative_to(root.resolve()):
        raise ValueError('Bundle path escapes its root: ' + name)
    # Symlinks may change meaning between verification and reading.
    for parent in (path, *path.parents):
        if parent == root.parent: break
        if parent.is_symlink(): raise ValueError('Symlinks are not allowed in bundles')
    return path


def _digest(data):
    return hashlib.sha256(data).hexdigest()


def _json_bytes(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + '\n').encode('utf-8')


def _batches(values, size=64):
    for index in range(0, len(values), size): yield values[index:index + size]


class _SchemaBatch:
    def __init__(self): self.pending = []
    def append(self, item):
        self.pending.append(item)
        if len(self.pending) >= 64: self.flush()
    def flush(self):
        if self.pending:
            helper({'op': 'validate_batch', 'items': self.pending})
            self.pending.clear()


def _refs(value):
    if isinstance(value, dict):
        if set(value) == {'path', 'sha256', 'media_type'}:
            yield value
        for child in value.values(): yield from _refs(child)
    elif isinstance(value, list):
        for child in value: yield from _refs(child)


_SECRET_FIELD = {'authorization', 'proxyauthorization', 'apikey', 'accesskey', 'accesstoken',
                 'refreshtoken', 'token', 'password', 'secret', 'clientsecret', 'cookie', 'setcookie'}
_SECRET_TEXT = re.compile(r'-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._~+/-]{12,}|https?://[^/\s:@]+:[^/\s@]+@', re.I)


def _check_secrets(value):
    known = []
    for name, secret in os.environ.items():
        normalized = re.sub(r'[^a-z0-9]', '', name.lower())
        if len(secret) >= 8 and any(word in normalized for word in ('apikey', 'password', 'secret', 'accesstoken', 'authtoken')):
            known.append(secret)
    pending = [value]
    while pending:
        current = pending.pop()
        if isinstance(current, dict):
            for key, child in current.items():
                normalized = re.sub(r'[^a-z0-9]', '', str(key).lower())
                if normalized in _SECRET_FIELD: raise ValueError('Secret-like field cannot be exported: ' + str(key))
                pending.append(child)
        elif isinstance(current, (list, tuple)):
            pending.extend(current)
        elif isinstance(current, str):
            if _SECRET_TEXT.search(current): raise ValueError('Secret-like text cannot be exported')
            if any(secret in current for secret in known):
                raise ValueError('An environment credential appears in exported content')
            candidate = current.lstrip()
            if candidate.startswith(('{', '[')):
                try: nested = json.loads(candidate)
                except ValueError: continue
                if isinstance(nested, (dict, list)): pending.append(nested)


class BundleWriter:
    """Build a bundle from explicit, already captured records; publication is create-only.

    Configuration and hardware records must be supplied by the caller, never fabricated.
    """
    def __init__(self, destination):
        self.root = Path(destination).resolve()
        self.root.mkdir(parents=True, exist_ok=False)
        self.files = {}
        self.records = []
        self.closed = False

    def add_bytes(self, path, data, media_type):
        if self.closed: raise ValueError('Bundle is already closed')
        target = _safe_path(self.root, path)
        if path == 'manifest.json' or path in self.files: raise FileExistsError(path)
        if not isinstance(data, bytes): raise TypeError('Bundle data must be bytes')
        if media_type.startswith('text/') or media_type in ('application/json', 'application/x-ndjson'):
            _check_secrets(data.decode('utf-8'))
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.with_name(target.name + '.' + uuid4().hex + '.tmp')
        try:
            with temporary.open('xb') as output:
                output.write(data)
                output.flush()
                os.fsync(output.fileno())
            os.link(temporary, target)
        finally:
            temporary.unlink(missing_ok=True)
        digest = _digest(data)
        self.files[path] = digest
        return {'path': path, 'sha256': digest, 'media_type': media_type}

    def add_json(self, path, value, schema=None):
        ref = self.add_bytes(path, _json_bytes(value), 'application/json')
        if schema:
            file, entity = schema
            self.records.append({'file': file, 'entity': entity, 'ref': ref})
        return ref

    def finish(self, experiment_ref, environment_ref, planned_assignments, terminal_runs):
        if self.closed: raise ValueError('Bundle is already closed')
        index_ref = self.add_json('records.json', self.records)
        manifest = {'bundle_id': self.root.name, 'schema_version': '1.0',
                    'created_at': datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z'),
                    'status': 'closed', 'files': dict(self.files), 'experiment_ref': experiment_ref,
                    'environment_ref': environment_ref, 'planned_assignments': planned_assignments,
                    'terminal_runs': terminal_runs}
        # Verify before publishing the only terminal marker.
        _verify(self.root, manifest, index_ref=index_ref)
        payload = _json_bytes(manifest)
        temporary = self.root / ('manifest.' + uuid4().hex + '.tmp')
        try:
            with temporary.open('xb') as output:
                output.write(payload)
                output.flush()
                os.fsync(output.fileno())
            os.link(temporary, self.root / 'manifest.json')
        finally:
            temporary.unlink(missing_ok=True)
        self.closed = True
        return _digest(payload)


def _verify(root, manifest, index_ref=None):
    root = Path(root).resolve()
    items = _SchemaBatch()
    items.append({'file': 'artifacts', 'entity': 'GenerationArtifact', 'value': manifest})
    if manifest.get('status') != 'closed': raise ValueError('Bundle is not closed')
    files = manifest['files']
    for name, expected in files.items():
        path = _safe_path(root, name)
        if not path.is_file() or _digest(path.read_bytes()) != expected:
            raise ValueError('Bundle file missing or digest mismatch: ' + name)
    entries = list(root.rglob('*'))
    if any(path.is_symlink() for path in entries): raise ValueError('Symlinks are not allowed in bundles')
    actual = {p.relative_to(root).as_posix() for p in entries if p.is_file()}
    if actual - set(files) - {'manifest.json'}:
        raise ValueError('Unlisted bundle files: ' + ', '.join(sorted(actual - set(files) - {'manifest.json'})))
    def check_ref(ref):
        if files.get(ref['path']) != ref['sha256']:
            raise ValueError('Unresolved bundle reference: ' + ref['path'])
    for ref in _refs(manifest): check_ref(ref)
    # Validate references in untyped input, journals and trace files as well.
    journal_hash_inputs, journal_hash_expected, journals = [], [], {}
    for name in files:
        path = _safe_path(root, name)
        if name.endswith('.json'):
            value = json.loads(path.read_text(encoding='utf-8'))
            _check_secrets(value)
            for ref in _refs(value): check_ref(ref)
            if name.startswith('runs/') and name.endswith('/journal.json'):
                if not isinstance(value, list): raise ValueError('Invalid run journal')
                path_parts = name.split('/')
                if len(path_parts) != 3: raise ValueError('Invalid run journal path')
                expected_run_id = path_parts[1]
                if expected_run_id in journals: raise ValueError('Duplicate run journal')
                journals[expected_run_id] = value
                calls = {}
                intents = {}
                for message in value:
                    kind = message.get('type')
                    if 'run_id' in message and message['run_id'] != expected_run_id:
                        raise ValueError('Journal message belongs to another run')
                    if kind in ('start', 'call', 'result', 'trace', 'done', 'error'):
                        items.append({'file': 'bridge', 'entity': kind.capitalize(), 'value': message})
                    if kind == 'call':
                        if message['call_id'] in calls: raise ValueError('Duplicate journal call ID')
                        calls[message['call_id']] = message
                    if kind == 'provider_intent': intents[message['call_id']] = message
                    if message.get('event') == 'model_result':
                        record = message['data']['record']
                        call, result = record['call'], record['result']
                        if calls.get(call['call_id']) != call or result['call_id'] != call['call_id'] or result['run_id'] != call['run_id']:
                            raise ValueError('Model result does not match the journal call')
                        intent = intents.get(call['call_id'])
                        if intent and result['effective_prompt'] is not None and intent['effective_prompt'] != result['effective_prompt']:
                            raise ValueError('Model result differs from the frozen effective prompt')
                        journal_hash_inputs.append({'call': call, 'result': result})
                        journal_hash_expected.append(record['sha256'])
                        items.append({'file': 'bridge', 'entity': 'Result', 'value': result})
        elif name.endswith('.jsonl'):
            for line in path.read_text(encoding='utf-8').splitlines():
                value = json.loads(line)
                _check_secrets(value)
                for ref in _refs(value): check_ref(ref)
                if value.get('type') == 'trace':
                    items.append({'file': 'bridge', 'entity': 'Trace', 'value': value})
    index_ref = index_ref or {'path': 'records.json', 'sha256': files.get('records.json'), 'media_type': 'application/json'}
    check_ref(index_ref)
    records = json.loads(_safe_path(root, index_ref['path']).read_text(encoding='utf-8'))
    if not isinstance(records, list): raise ValueError('Invalid records index')
    known = set()
    values = []
    for record in records:
        if set(record) != {'file', 'entity', 'ref'}: raise ValueError('Invalid record entry')
        ref = record['ref']
        check_ref(ref)
        if ref['path'] in known: raise ValueError('Duplicate record: ' + ref['path'])
        known.add(ref['path'])
        value = json.loads(_safe_path(root, ref['path']).read_text(encoding='utf-8'))
        for child_ref in _refs(value): check_ref(child_ref)
        items.append({'file': record['file'], 'entity': record['entity'], 'value': value})
        values.append((record['file'], record['entity'], ref, value))
    expected_roots = [('configurations', 'ExperimentConfig', manifest['experiment_ref']),
                      ('artifacts', 'Environment', manifest['environment_ref'])]
    for file, entity, ref in expected_roots:
        if not any((f, e, r) == (file, entity, ref) for f, e, r, _ in values):
            raise ValueError('Missing typed bundle root: ' + entity)
    plan = manifest['planned_assignments']
    terminal = manifest['terminal_runs']
    assignment_ids = [item['assignment_id'] for item in plan]
    terminal_ids = [item['assignment_id'] for item in terminal]
    if len(set(assignment_ids)) != len(assignment_ids) or len(set(terminal_ids)) != len(terminal_ids) or set(assignment_ids) != set(terminal_ids):
        raise ValueError('Each planned assignment must have exactly one terminal outcome')
    runs = [v for f, e, _, v in values if (f, e) == ('artifacts', 'Run')]
    run_ids = [r['run_id'] for r in runs]
    if len(set(run_ids)) != len(run_ids): raise ValueError('Duplicate run ID')
    plans = {item['assignment_id']: item for item in plan}
    for run_id, journal in journals.items():
        if not journal or journal[0].get('type') != 'assignment' or journal[0].get('assignment_id') not in plans:
            raise ValueError('Journal has no valid planned assignment')
    for run in runs:
        assignment = plans.get(run['assignment_id'])
        if not assignment or any(run[k] != assignment[k] for k in ('task_ref', 'arm_id', 'repeat_index')):
            raise ValueError('Run does not match its planned assignment')
        if run['terminal_status'] == 'completed' and run['profile'] != 'outline_only' and run['final_ref'] is None:
            raise ValueError('Completed document has no final artifact')
        parent = run['parent_run_id']
        if parent is not None and (parent == run['run_id'] or parent not in journals or
                journals[parent][0]['assignment_id'] != run['assignment_id']):
            raise ValueError('Run parent does not reference an earlier attempt of the same assignment')
    parents = {run['run_id']: run['parent_run_id'] for run in runs}
    for run_id in parents:
        seen = set()
        current = run_id
        while current in parents and parents[current] is not None:
            if current in seen: raise ValueError('Run parent chain contains a cycle')
            seen.add(current)
            current = parents[current]
    for item in terminal:
        if item['run_id'] is None and (item['status'] not in ('cancelled', 'infra') or not item['reason']):
            raise ValueError('An assignment without a run must explain its terminal outcome')
        if item['run_id'] is not None and not any(r['run_id'] == item['run_id'] and
                r['assignment_id'] == item['assignment_id'] and r['terminal_status'] == item['status'] and
                r['termination_reason'] == item['reason'] for r in runs):
            raise ValueError('Terminal outcome has no matching Run')
    calls = [v for f, e, _, v in values if (f, e) == ('artifacts', 'ModelCall')]
    call_keys = [(c['run_id'], c['call_id']) for c in calls]
    if len(set(call_keys)) != len(call_keys) or any(run_id not in run_ids for run_id, _ in call_keys):
        raise ValueError('Duplicate or orphan model call')
    calls_by_key = {(call['run_id'], call['call_id']): call for call in calls}
    for run in runs:
        journal = journals.get(run['run_id'])
        if journal is None: raise ValueError('Run has no captured journal')
        starts = [m for m in journal if m.get('type') == 'start']
        if len(starts) != 1 or starts[0]['profile'] != run['profile'] or starts[0]['prompt_profile_ref'] != run['prompt_profile_ref']:
            raise ValueError('Run identity does not match its start message')
        trace_text = _safe_path(root, run['trace_ref']['path']).read_text(encoding='utf-8')
        trace_records = [json.loads(line) for line in trace_text.splitlines()]
        if trace_records != [m for m in journal if m.get('type') == 'trace']:
            raise ValueError('Trace differs from its run journal')
        done = next((m for m in reversed(journal) if m.get('type') == 'done'), None)
        error = next((m for m in reversed(journal) if m.get('type') == 'runner_error'), None)
        if done:
            if any(run[key] != done[source] for key, source in [('terminal_status', 'status'),
                    ('termination_reason', 'reason'), ('started_at', 'started_at'), ('elapsed_ms', 'elapsed_ms'),
                    ('stage_timings', 'stage_timings')]):
                raise ValueError('Run terminal data differs from its journal')
            document = json.loads(_safe_path(root, run['final_ref']['path']).read_text(encoding='utf-8')) if run['final_ref'] else None
            if document != done['document']: raise ValueError('Final document differs from the journal')
            draft_path = 'runs/' + run['run_id'] + '/draft.json'
            if draft_path not in files or json.loads(_safe_path(root, draft_path).read_text(encoding='utf-8')) != done['draft']:
                raise ValueError('Final draft differs from the journal')
        elif not error or run['terminal_status'] != 'infra' or run['elapsed_ms'] != error.get('elapsed_ms'):
            raise ValueError('Run has no matching terminal evidence')
        journal_calls = [m for m in journal if m.get('type') == 'call']
        if {(run['run_id'], call['call_id']) for call in journal_calls} != {key for key in calls_by_key if key[0] == run['run_id']}:
            raise ValueError('Model call records do not cover the run journal')
        intents = {m['call_id']: m for m in journal if m.get('type') == 'provider_intent'}
        wire_intents = {m['call_id']: m['wire_request'] for m in journal if m.get('type') == 'wire_intent'}
        traces = {m['call_id']: m['data'] for m in journal if m.get('event') == 'model_result'}
        sent = {m['call_id']: m for m in journal if m.get('type') == 'result'}
        for original in journal_calls:
            call = calls_by_key[(run['run_id'], original['call_id'])]
            for key in ('op', 'stage', 'section_index', 'attempt', 'started_at', 'offset_ms'):
                if call[key] != original[key]: raise ValueError('Model call differs from its journal: ' + key)
            if call['configuration_ref'] != original['route']['configuration_ref']:
                raise ValueError('Model call route differs from its journal')
            if original['arguments'] is not None:
                args = original['arguments']
                base = json.loads(_safe_path(root, call['base_prompt_ref']['path']).read_text(encoding='utf-8'))
                schema = json.loads(_safe_path(root, call['schema_ref']['path']).read_text(encoding='utf-8'))
                effective = json.loads(_safe_path(root, call['request_ref']['path']).read_text(encoding='utf-8'))
                intent = intents.get(original['call_id'])
                expected_effective = intent['effective_prompt'] if intent else {'status': 'unknown', 'reason': 'interrupted_before_intent'}
                if base != {'system': args['system'], 'user': args['user']} or schema != args['format'] or effective != expected_effective:
                    raise ValueError('Prompt or dynamic schema differs from its journal')
            details = traces.get(original['call_id'])
            result = details['record']['result'] if details else sent.get(original['call_id'])
            intent = intents.get(original['call_id'])
            prepared_wire = wire_intents.get(original['call_id'], intent.get('wire_request') if intent else None)
            if result:
                if call['raw_availability'] != result['raw_availability'] or call['error'] != result.get('error'):
                    raise ValueError('Model result differs from its record')
                if call['http_status'] != result.get('http_status') or call['finish_reason'] != result.get('finish_reason'):
                    raise ValueError('HTTP status or finish reason differs from its journal')
                if 'wire_request' in result and (not call['wire_request_ref'] or
                        json.loads(_safe_path(root, call['wire_request_ref']['path']).read_text(encoding='utf-8')) != result['wire_request']):
                    raise ValueError('Wire request differs from its journal')
                if prepared_wire is not None and 'wire_request' in result and prepared_wire != result['wire_request']:
                    raise ValueError('Wire request differs from its pre-send intent')
                if 'http_response' in result and (not call['http_response_ref'] or
                        _safe_path(root, call['http_response_ref']['path']).read_bytes().decode('utf-8') != result['http_response']):
                    raise ValueError('HTTP response differs from its journal')
                if 'usage' in result and call['usage'] != result['usage']:
                    raise ValueError('Usage differs from its journal')
                if 'payload' in result:
                    if not call['parsed_ref'] or json.loads(_safe_path(root, call['parsed_ref']['path']).read_text(encoding='utf-8')) != result['payload']:
                        raise ValueError('Parsed response differs from its journal')
                if 'raw_response' in result:
                    if not call['raw_response_ref'] or _safe_path(root, call['raw_response_ref']['path']).read_bytes().decode('utf-8') != result['raw_response']:
                        raise ValueError('Raw response differs from its journal')
            if prepared_wire is not None and (not result or 'wire_request' not in result):
                if not call['wire_request_ref'] or json.loads(_safe_path(root, call['wire_request_ref']['path']).read_text(encoding='utf-8')) != \
                        {'status': 'prepared_not_confirmed', 'request': prepared_wire}:
                    raise ValueError('Prepared wire request was not retained')
            if details and (call['raw_validation'] != details['raw_validation'] or call['parsed_validation'] != details['parsed_validation']):
                raise ValueError('Validation result differs from the bridge trace')
            if details and call['elapsed_ms'] != details['elapsed_ms']:
                raise ValueError('Call timing differs from the bridge trace')
    items.flush()
    hashes = [digest for batch in _batches(journal_hash_inputs) for digest in helper({'op': 'hash_batch', 'values': batch})]
    if hashes != journal_hash_expected: raise ValueError('Model result history hash mismatch')
    config_entities = {'ModelConfig', 'HardwareProfile', 'TransportProfile', 'PromptProfile'}
    configs = [(entity, value) for file, entity, _, value in values
               if file == 'configurations' and entity in config_entities]
    identities = [(entity, value['id'], value['version']) for entity, value in configs]
    if len(set(identities)) != len(identities): raise ValueError('Duplicate configuration identity')
    digest_inputs = [{k: v for k, v in value.items() if not (entity == 'PromptProfile' and k == 'sha256')}
                     for entity, value in configs]
    digests = helper({'op': 'hash_batch', 'values': digest_inputs}) if digest_inputs else []
    registry = {(entity, value['id'], value['version'], digest): value for (entity, value), digest in zip(configs, digests)}
    def resolve(entity, ref):
        if ref is None: return None
        value = registry.get((entity, ref['id'], ref['version'], ref['sha256']))
        if value is None: raise ValueError('Unresolved configuration reference: ' + entity + '/' + ref['id'])
        return value
    experiment = next(v for f, e, r, v in values if (f, e, r) == expected_roots[0])
    environment = next(v for f, e, r, v in values if (f, e, r) == expected_roots[1])
    releases = [(ref, value) for f, e, ref, value in values if (f, e) == ('dataset', 'DatasetRelease')]
    if len(releases) != 1 or releases[0][0]['path'] != 'dataset/release.json' or releases[0][0]['sha256'] != experiment['dataset_hash'] or \
            releases[0][1]['release_id'] != experiment['dataset_release']:
        raise ValueError('Missing or mismatched frozen dataset release')
    release = releases[0][1]
    for name, digest in files.items():
        if name.startswith('dataset/generation/'):
            relative = name.removeprefix('dataset/')
            if release['files'].get(relative) != digest:
                raise ValueError('Generation file does not match its dataset release: ' + relative)
    entities = {}
    for file, entity, ref, value in values:
        if file != 'dataset' or entity == 'DatasetRelease': continue
        if not ref['path'].startswith('dataset/generation/'):
            raise ValueError('Dataset record is outside the generation boundary')
        key = (entity, value['id'], value['version'])
        if key in entities: raise ValueError('Duplicate dataset record')
        folders = {'Task': 'websites' if value.get('kind') == 'page' else 'presentations',
                   'Family': 'families', 'Source': 'sources', 'VerifiedInput': 'verified_inputs'}
        if entity not in folders or ref['path'] != f"dataset/generation/{folders[entity]}/{value['id']}@{value['version']}.json":
            raise ValueError('Dataset record identity does not match its path')
        if entity == 'Source' and value.get('role') not in ('generation_text', 'generation_material'):
            raise ValueError('Evaluation source cannot be included in a generation bundle')
        entities[key] = value
    def entity(kind, ref):
        value = entities.get((kind, ref['id'], ref['version']))
        if value is None: raise ValueError('Unresolved generation record: ' + kind + '/' + ref['id'])
        return value
    for run in runs:
        task = entity('Task', run['task_ref'])
        if run['dataset_release'] != experiment['dataset_release'] or run['profile'] != experiment['profile']:
            raise ValueError('Run dataset or profile differs from the experiment')
        if not any(run['task_ref'] in release['datasets'][group] for group in ('websites', 'presentations')):
            raise ValueError('Run task is not listed in the dataset release')
        for run_key, task_key in [('family_ref', 'family'), ('source_refs', 'source_refs'),
                                  ('material_refs', 'material_refs'), ('criteria_ref', 'criteria')]:
            if run[run_key] != task[task_key]: raise ValueError('Run provenance differs from dataset task')
        family = entity('Family', run['family_ref'])
        members = [family['base_task'], *(link['task'] for link in family['links'])]
        if run['task_ref'] not in members or task['split'] != family['split']:
            raise ValueError('Task is not a member of the frozen family')
        if run['verified_input_ref'] is not None:
            if run['verified_input_ref'] != task['verified_input']: raise ValueError('Wrong verified input reference')
            verified = entity('VerifiedInput', run['verified_input_ref'])
            if verified['request_ref'] != run['task_ref']: raise ValueError('Verified input belongs to another task')
        for role, refs in [('generation_text', run['source_refs']), ('generation_material', run['material_refs'])]:
            for ref in refs:
                source = entity('Source', ref)
                if source['role'] != role: raise ValueError('Invalid generation source role')
                if role == 'generation_text' and _digest(source['text'].encode('utf-8')) != source['payload_hash']:
                    raise ValueError('Text source payload mismatch')
                if role == 'generation_material':
                    asset_name = 'dataset/generation/' + source['asset_path']
                    if files.get(asset_name) != source['payload_hash'] or source['material']['src'] != source['asset_path']:
                        raise ValueError('Material asset missing or mismatched')
    input_requests = []
    for run in runs:
        task = entity('Task', run['task_ref'])
        package = json.loads(_safe_path(root, run['request_ref']['path']).read_text(encoding='utf-8'))
        if set(package) != {'request', 'materials', 'verified_state', 'asset_refs'}:
            raise ValueError('Invalid generation input package')
        input_requests.append({'set': 'websites' if task['kind'] == 'page' else 'presentations',
                               'ref': run['task_ref'],
                               'verified': bool(package['verified_state'] and package['verified_state']['type'] == 'full_outline')})
    expected_inputs = [item for batch in _batches(input_requests) for item in
                       helper({'op': 'inputs', 'root': str(root / 'dataset'), 'inputs': batch})]
    for run, expected in zip(runs, expected_inputs):
        package = json.loads(_safe_path(root, run['request_ref']['path']).read_text(encoding='utf-8'))
        if any(package[key] != expected[key] for key in ('request', 'materials', 'verified_state')) or run['profile'] != expected['profile']:
            raise ValueError('Saved generation input does not match the frozen dataset')
        expected_assets = {material['src']: 'dataset/generation/' + material['src'] for material in package['materials']}
        if set(package['asset_refs']) != set(expected_assets) or any(
                package['asset_refs'][src]['path'] != path for src, path in expected_assets.items()):
            raise ValueError('Material asset references do not match input')
    documents = [json.loads(_safe_path(root, run['final_ref']['path']).read_text(encoding='utf-8'))
                 for run in runs if run['final_ref'] is not None]
    for batch in _batches(documents): helper({'op': 'validate_documents', 'values': batch})
    if environment['dirty'] and environment['diff_ref'] is None:
        raise ValueError('Dirty environment requires a source snapshot reference')
    if environment['diff_ref'] is not None:
        from .environment import verify_source_snapshot
        catalog = json.loads(_safe_path(root, environment['catalog_ref']['path']).read_text(encoding='utf-8'))
        catalog_hash = helper({'op': 'hash', 'value': catalog})
        identity_keys = ('constructor_commit', 'framework_version', 'framework_digest', 'npm_lock_digest',
                         'bridge_lock_digest', 'bridge_digest', 'prompt_digest', 'contracts_digest', 'replay_version')
        identity = {key: environment[key] for key in identity_keys}
        identity['catalog_sha256'] = catalog_hash
        digest = helper({'op': 'hash', 'value': {**identity, 'node_version': environment['node_version']}})
        snapshot = json.loads(_safe_path(root, environment['diff_ref']['path']).read_text(encoding='utf-8'))
        verify_source_snapshot(snapshot, {**environment, 'environment_digest': digest})
    task_keys = {(task['id'], task['version']) for task in experiment['task_refs']}
    arms = {arm['arm_id']: arm for arm in experiment['arms']}
    if len(arms) != len(experiment['arms']): raise ValueError('Duplicate experiment arm')
    expected = {(task_id, version, arm, repeat)
                for task_id, version in task_keys for arm in arms for repeat in range(experiment['repeats'])}
    actual = {(item['task_ref']['id'], item['task_ref']['version'], item['arm_id'], item['repeat_index']) for item in plan}
    if len(actual) != len(plan) or actual != expected:
        raise ValueError('Assignments do not match experiment tasks, arms and repeats')
    for arm in experiment['arms']:
        for ref in arm['stage_configuration_refs'].values(): resolve('ModelConfig', ref)
        if resolve('HardwareProfile', arm['hardware_ref'])['role'] != 'inference_host' or \
           resolve('HardwareProfile', arm['client_hardware_ref'])['role'] != 'client':
            raise ValueError('Experiment hardware roles are incorrect')
        resolve('TransportProfile', arm['transport_ref'])
        resolve('PromptProfile', arm['prompt_profile_ref'])
    for run in runs:
        arm = arms[run['arm_id']]
        if any(run[key] != arm[key] for key in ('stage_configuration_refs', 'hardware_ref',
                'client_hardware_ref', 'transport_ref', 'prompt_profile_ref')):
            raise ValueError('Run configuration differs from its experiment arm')
        for ref in run['stage_configuration_refs'].values(): resolve('ModelConfig', ref)
        for key in ('hardware_ref', 'client_hardware_ref'): resolve('HardwareProfile', run[key])
        resolve('TransportProfile', run['transport_ref'])
        resolve('PromptProfile', run['prompt_profile_ref'])
    runs_by_id = {run['run_id']: run for run in runs}
    for call in calls:
        model = resolve('ModelConfig', call['configuration_ref'])
        if any(call[key] != model[key] for key in ('model_id', 'engine', 'engine_version', 'weights_digest')):
            raise ValueError('Model call identity differs from its frozen configuration')
        if call['configuration_ref'] not in runs_by_id[call['run_id']]['stage_configuration_refs'].values():
            raise ValueError('Model call configuration is not routed by its run')
    samples = [v for f, e, _, v in values if (f, e) == ('artifacts', 'TelemetrySample')]
    for sample in samples:
        run = runs_by_id.get(sample['run_id'])
        if not run or (sample['call_id'] is not None and (sample['run_id'], sample['call_id']) not in call_keys):
            raise ValueError('Orphan telemetry sample')
        expected_hardware = run['client_hardware_ref'] if sample['layer'] == 'client' else run['hardware_ref']
        if sample['hardware_ref'] != expected_hardware:
            raise ValueError('Telemetry is attributed to the wrong hardware')
    return manifest


def verify_bundle(root):
    root = Path(root).resolve()
    manifest_path = _safe_path(root, 'manifest.json')
    payload = manifest_path.read_bytes()
    manifest = json.loads(payload.decode('utf-8'))
    return {'manifest': _verify(root, manifest), 'manifest_sha256': _digest(payload)}


def validate_metric_invariants(metric):
    """Check arithmetic relationships after QualityMetricResult schema validation."""
    if metric['status'] != 'measured':
        return
    name, value = metric['metric_id'], metric['value']
    if name == 'COMP_COUNTS':
        frequencies = value['frequencies']
        sections = value['total_sections']
        if (sum(frequencies.values()) != sections or
            sum(count > 0 for count in frequencies.values()) != value['unique_compositions'] or
            any(count == 0 for count in frequencies.values()) or
            len(value['catalog_sizes']) != sections or
            any(size > value['catalog_union_size'] for size in value['catalog_sizes'])):
            raise ValueError('Inconsistent composition counts')
        longest, adjacent = value['longest_run'], value['adjacent_same_fraction']
        if sections < 2:
            if longest is not None or adjacent is not None:
                raise ValueError('Inter-section measures require at least two sections')
        elif longest is None or not 1 <= longest <= sections or adjacent is None:
            raise ValueError('Missing or invalid inter-section measures')
    elif name == 'N_CALL':
        generation, repair = value['generation'], value['repair']
        if generation is not None and repair is not None and repair > generation:
            raise ValueError('Repair calls exceed generation calls')
    elif name == 'U_GPU' and value['mean_percent'] > value['max_percent']:
        raise ValueError('GPU mean exceeds observed maximum')
    elif name == 'STAB' and value['repeat_count'] < 2 and value['sample_sd'] is not None:
        raise ValueError('Sample deviation requires at least two repeats')
    elif name == 'EXACT_REPEAT' and any(len(group['paths']) < 2 for group in value['groups']):
        raise ValueError('Repeated text group requires at least two paths')


def validate_judge_profile_binding(result, judge_profile, evaluation_profile):
    if (judge_profile['modality'] != result['modality'] or judge_profile['model_ref'] != result['model_ref'] or
        judge_profile['prompt_profile_ref'] != result['prompt_profile_ref']):
        raise ValueError('Judge result does not match its frozen profile')
    if evaluation_profile[result['modality'] + '_judge_ref'] != result['judge_profile_ref']:
        raise ValueError('Judge is not selected in the evaluation profile')


def validate_judge_modalities(selected_judges):
    if (len(selected_judges) == 2 and
        selected_judges['text']['prompt_profile_ref'] == selected_judges['vision']['prompt_profile_ref']):
        raise ValueError('Text and vision judges require separately versioned prompt profiles')


def verify_evaluation_bundle(root, generation_root):
    """Verify an independent evaluation package against its immutable source bundle."""
    return _verify_derived_bundle(root, generation_root, 'EvaluationBundle')


def verify_render_bundle(root, generation_root):
    """Verify a render package without requiring an evaluation package."""
    return _verify_derived_bundle(root, generation_root, 'RenderBundle')


def _verify_derived_bundle(root, generation_root, entity):
    root = Path(root).resolve()
    source = verify_bundle(generation_root)
    manifest_bytes = _safe_path(root, 'manifest.json').read_bytes()
    manifest = json.loads(manifest_bytes.decode('utf-8'))
    helper({'op': 'validate_batch', 'items': [
        {'file': 'artifacts', 'entity': entity, 'value': manifest},
    ]})
    if manifest['source_bundle_digest'] != source['manifest_sha256']:
        raise ValueError('Evaluation references a different generation bundle')

    files = manifest['files']
    source_files = source['manifest']['files']
    source_root = Path(generation_root).resolve()
    indexed_runs = None
    if 'records.json' in source_files:
        source_records = json.loads(_safe_path(source_root, 'records.json').read_text(encoding='utf-8'))
        indexed_runs = {}
        for record in source_records:
            if (record['file'], record['entity']) == ('artifacts', 'Run'):
                run = json.loads(_safe_path(source_root, record['ref']['path']).read_text(encoding='utf-8'))
                indexed_runs[run['run_id']] = run
    if set(files) & set(source_files):
        raise ValueError('Derived bundle path collides with generation bundle')
    for name, expected in files.items():
        path = _safe_path(root, name)
        if not path.is_file() or _digest(path.read_bytes()) != expected:
            raise ValueError('Evaluation file missing or digest mismatch: ' + name)
    entries = list(root.rglob('*'))
    if any(path.is_symlink() for path in entries):
        raise ValueError('Symlinks are not allowed in bundles')
    actual = {path.relative_to(root).as_posix() for path in entries if path.is_file()}
    if actual - set(files) - {'manifest.json'}:
        raise ValueError('Unlisted evaluation bundle file')

    records = []
    seen = set()
    for entry in manifest['records']:
        reference = entry['ref']
        name = reference['path']
        if name in seen or files.get(name) != reference['sha256']:
            raise ValueError('Duplicate or unresolved evaluation record: ' + name)
        seen.add(name)
        value = json.loads(_safe_path(root, name).read_text(encoding='utf-8'))
        _check_secrets(value)
        records.append((entry, value))

    helper({'op': 'validate_batch', 'items': [
        {'file': entry['file'], 'entity': entry['entity'], 'value': value}
        for entry, value in records
    ]})
    profiles = {}
    renders = {}
    records_by_path = {entry['ref']['path']: (entry, value) for entry, value in records}
    configurations = [(entry, value) for entry, value in records if entry['file'] == 'configurations']
    digest_values = [{k: v for k, v in value.items()
                      if not (entry['entity'] == 'PromptProfile' and k == 'sha256')}
                     for entry, value in configurations]
    digests = [digest for batch in _batches(digest_values)
               for digest in helper({'op': 'hash_batch', 'values': batch})]
    for (entry, value), digest in zip(configurations, digests):
        key = (entry['entity'], value['id'], value['version'])
        if key in profiles:
            raise ValueError('Duplicate evaluation profile identity')
        if entry['entity'] == 'PromptProfile' and value.get('sha256', digest) != digest:
            raise ValueError('Prompt profile digest mismatch')
        profiles[key] = (digest, value)
    for entry, value in records:
        if entry['entity'] == 'RenderArtifact':
            if value['id'] in renders:
                raise ValueError('Duplicate render identity')
            renders[value['id']] = value

    def resolve_profile(reference, entity):
        key = (entity, reference['id'], reference['version'])
        profile = profiles.get(key)
        if not profile or profile[0] != reference['sha256']:
            raise ValueError('Unresolved evaluation profile: ' + entity)
        return profile[1]

    def resolve_record(reference, entity):
        record = records_by_path.get(reference['path'])
        if not record or record[0]['ref'] != reference or record[0]['entity'] != entity:
            raise ValueError('Unresolved typed evaluation reference: ' + entity)
        return record[1]

    def resolve_resource(reference, kind):
        resource = resolve_profile(reference, 'EvaluationResource')
        if resource['kind'] != kind:
            raise ValueError('Evaluation resource has wrong kind: ' + kind)

    def source_run(run_id, read=False):
        if indexed_runs is not None:
            if run_id not in indexed_runs:
                raise ValueError('Evaluation record references an unknown generation run')
            return indexed_runs[run_id]
        path = 'runs/' + run_id + '/run.json'
        if path not in source_files:
            raise ValueError('Evaluation record references an unknown generation run')
        if read:
            return json.loads(_safe_path(source_root, path).read_text(encoding='utf-8'))
        return None

    for entry, value in records:
        if 'source_bundle_digest' in value and value['source_bundle_digest'] != source['manifest_sha256']:
            raise ValueError('Evaluation record references a different generation bundle')
        if 'run_id' in value:
            source_run(value['run_id'])
        for reference in _refs(value):
            name, digest = reference['path'], reference['sha256']
            if files.get(name) != digest and source_files.get(name) != digest:
                raise ValueError('Unresolved evaluation reference: ' + name)
        if entry['entity'] == 'JudgeProfile':
            model = resolve_profile(value['model_ref'], 'ModelConfig')
            prompt = resolve_profile(value['prompt_profile_ref'], 'PromptProfile')
            if prompt['target'] != 'judge':
                raise ValueError('Judge profile references a generation prompt')
            if ((model['weights_digest'] is not None and model['weights_digest'] != value['weights_sha256']) or
                (model['weights_version'] is not None and model['weights_version'] != value['weights_version'])):
                raise ValueError('Judge weights differ from model configuration')
            for reference in value['rubric_refs']:
                resolve_resource(reference, 'rubric')
            if value['calibration_ref'] is not None:
                resolve_resource(value['calibration_ref'], 'calibration')
        if entry['entity'] == 'EvaluationProfile':
            for field, kind in [('criteria_release_ref', 'criteria_release'), ('gate_policy_ref', 'gate_policy'),
                                ('applicability_policy_ref', 'applicability_policy'), ('missing_policy_ref', 'missing_policy'),
                                ('aggregation_ref', 'aggregation'), ('adjudication_ref', 'adjudication')]:
                resolve_resource(value[field], kind)
            for field, kind in [('rubrics', 'rubric'), ('method_refs', 'method'), ('calibration_refs', 'calibration')]:
                for reference in value[field]:
                    resolve_resource(reference, kind)
            selected_judges = {}
            for modality in ('text', 'vision'):
                reference = value[modality + '_judge_ref']
                if reference is not None:
                    judge = resolve_profile(reference, 'JudgeProfile')
                    if judge['modality'] != modality:
                        raise ValueError('Evaluation profile has wrong judge modality')
                    selected_judges[modality] = judge
            validate_judge_modalities(selected_judges)
            if value['render_profile_ref'] is not None:
                resolve_profile(value['render_profile_ref'], 'RenderProfile')
        if entry['entity'] == 'RenderProfile':
            for field, kind in [('resources_ref', 'resources'), ('fonts_ref', 'fonts'),
                                ('scenario_ref', 'render_scenario')]:
                resolve_resource(value[field], kind)
            resolve_resource(value['checks']['dom_rules_ref'], 'dom_rules')
        if entry['entity'] == 'RenderArtifact':
            profile = resolve_profile(value['profile_ref'], 'RenderProfile')
            if profile['route'] != value['route']:
                raise ValueError('Render profile route mismatch')
            for reference in value['visual_artifacts']:
                if resolve_record(reference, 'VisualArtifact')['render_id'] != value['id']:
                    raise ValueError('Visual artifact belongs to another render')
            for reference in value['dom_snapshots']:
                if resolve_record(reference, 'DOMSnapshot')['render_id'] != value['id']:
                    raise ValueError('DOM snapshot belongs to another render')
            if value['route'] in ('saved_document', 'product_route'):
                document = value['source_document']
                recorded_run = source_run(value['run_id'])
                recorded_documents = [] if recorded_run is None else [
                    recorded_run.get('first_ref'), recorded_run.get('final_ref')]
                if (source_files.get(document['path']) != document['sha256'] or
                    not document['path'].startswith('runs/' + value['run_id'] + '/') and
                    document not in recorded_documents):
                    raise ValueError('Rendered document is not in generation bundle')
            document = value['source_document']
            document_root = root if files.get(document['path']) == document['sha256'] else Path(generation_root).resolve()
            document_value = json.loads(_safe_path(document_root, document['path']).read_text(encoding='utf-8'))
            helper({'op': 'validate_documents', 'values': [document_value]})
            document_sections = {section['id'] for section in document_value['pages']}
            if not set(value['section_ids']).issubset(document_sections):
                raise ValueError('Render references an unknown document section')
        if entry['entity'] in ('QualityMetricResult', 'JudgeResult'):
            resolve_profile(value['evaluation_profile_ref'], 'EvaluationProfile')
        if entry['entity'] == 'QualityMetricResult':
            validate_metric_invariants(value)
            task_ref = source_run(value['run_id'], read=True)['task_ref']
            task_name = task_ref['id'] + '@' + str(task_ref['version']) + '.json'
            task_paths = ['dataset/generation/' + group + '/' + task_name for group in ('websites', 'presentations')]
            matching = [name for name in task_paths if name in source_files]
            if len(matching) != 1:
                raise ValueError('Cannot resolve task for metric')
            task = json.loads(_safe_path(source_root, matching[0]).read_text(encoding='utf-8'))
            if value['document_kind'] != task['kind'] or value['section_count'] != task['count']:
                raise ValueError('Metric applicability does not match generation task')
        if entry['entity'] == 'JudgeResult':
            profile = resolve_profile(value['judge_profile_ref'], 'JudgeProfile')
            evaluation_profile = resolve_profile(value['evaluation_profile_ref'], 'EvaluationProfile')
            validate_judge_profile_binding(value, profile, evaluation_profile)
            if value['modality'] == 'vision':
                visual_files = {}
                for reference in value['visual_artifacts']:
                    visual = resolve_record(reference, 'VisualArtifact')
                    visual_files[(visual['file']['path'], visual['file']['sha256'])] = visual
                for decision in value['decisions']:
                    for evidence in decision['evidence']:
                        artifact = evidence['artifact_ref']
                        visual = visual_files.get((artifact['path'], artifact['sha256']))
                        if visual is None:
                            raise ValueError('Vision evidence is not part of its visual input')
                        region = evidence['image_region']
                        if (region is None or region['x'] < 0 or region['y'] < 0 or
                            region['width'] <= 0 or region['height'] <= 0 or
                            region['x'] + region['width'] > visual['pixel_width'] or
                            region['y'] + region['height'] > visual['pixel_height']):
                            raise ValueError('Vision evidence region is missing or outside the image')
        if entry['entity'] == 'CalibrationCase':
            resolve_profile(value['judge_profile_ref'], 'JudgeProfile')
            experts_by_artifact = {}
            for reference in value['expert_annotations']:
                annotation = resolve_record(reference, 'ExpertAnnotation')
                if (annotation['calibration_case_id'] != value['id'] or
                    annotation['calibration_case_version'] != value['version'] or
                    annotation['metric_id'] != value['metric_id'] or
                    annotation['rubric_version'] != value['rubric_version']):
                    raise ValueError('Expert annotation does not match calibration case')
                artifact = annotation['artifact_ref']
                if artifact not in (value['baseline_artifact'], value['modified_artifact']):
                    raise ValueError('Expert annotation references a different calibration artifact')
                identity = (artifact['path'], artifact['sha256'])
                experts = experts_by_artifact.setdefault(identity, set())
                if annotation['expert_id'] in experts:
                    raise ValueError('Duplicate expert annotation for calibration artifact')
                experts.add(annotation['expert_id'])
            for artifact in (value['baseline_artifact'], value['modified_artifact']):
                if len(experts_by_artifact.get((artifact['path'], artifact['sha256']), set())) < 2:
                    raise ValueError('Calibration artifact requires two independent experts')
            if value['adjudication_ref'] is not None:
                adjudication = resolve_record(value['adjudication_ref'], 'ExpertAdjudication')
                if (adjudication['calibration_case_id'] != value['id'] or
                    adjudication['calibration_case_version'] != value['version'] or
                    adjudication['metric_id'] != value['metric_id'] or
                    adjudication['rubric_version'] != value['rubric_version'] or
                    adjudication['expert_annotation_refs'] != value['expert_annotations']):
                    raise ValueError('Adjudication does not match calibration annotations')
        if entry['entity'] == 'ResourceIndex':
            seen_uris = set()
            for resource in value['resources']:
                if resource['logical_uri'] in seen_uris:
                    raise ValueError('Duplicate resource URI')
                seen_uris.add(resource['logical_uri'])
                if resource['resolution_status'] == 'available' and (
                    resource['sha256'] != resource['blob_ref']['sha256'] or
                    resource['media_type'] != resource['blob_ref']['media_type']
                ):
                    raise ValueError('Resource identity differs from its blob')
        if entry['entity'] == 'SnapshotLineage':
            run = source_run(value['run_id'], read=True)
            if run['assignment_id'] != value['assignment_id']:
                raise ValueError('Snapshot lineage assignment does not match generation run')
            snapshot_path = value['snapshot_ref']['path']
            if snapshot_path.startswith('runs/') and not snapshot_path.startswith('runs/' + value['run_id'] + '/'):
                raise ValueError('Snapshot lineage belongs to another generation run')
        if entry['entity'] in ('VisualArtifact', 'DOMSnapshot'):
            render = renders.get(value['render_id'])
            if not render:
                raise ValueError('Visual or DOM record references an unknown render')
            if entry['ref'] not in (render['visual_artifacts'] if entry['entity'] == 'VisualArtifact'
                                    else render['dom_snapshots']):
                raise ValueError('Render does not reference its visual or DOM record')
            if entry['entity'] == 'VisualArtifact' and (
                value['source_document'] != render['source_document'] or
                value['render_profile_ref'] != render['profile_ref']
            ):
                raise ValueError('Visual artifact source or profile mismatch')
            if entry['entity'] == 'VisualArtifact' and value['section_id'] is not None and \
                    value['section_id'] not in render['section_ids']:
                raise ValueError('Visual artifact references an unknown rendered section')
            if entry['entity'] == 'DOMSnapshot':
                if any(element['section_id'] not in render['section_ids'] for element in value['elements']):
                    raise ValueError('DOM element references an unknown rendered section')
                element_ids = [element['element_id'] for element in value['elements']]
                if len(element_ids) != len(set(element_ids)):
                    raise ValueError('Duplicate DOM element identity')
                observation_ids = set()
                for observation in value['observations']:
                    if observation['id'] in observation_ids:
                        raise ValueError('Duplicate DOM observation identity')
                    observation_ids.add(observation['id'])
                    if any(item not in element_ids for item in observation['element_ids']):
                        raise ValueError('DOM observation references unknown element')
        if entry['entity'] == 'CalibrationCase':
            modified = value['modified_artifact']
            if modified['sha256'] in source_files.values():
                raise ValueError('Modified calibration artifact belongs to generation bundle')
    return {'manifest': manifest, 'manifest_sha256': _digest(manifest_bytes)}

