"""Freeze the source inputs whose digests define the Constructor bridge."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path
from ._node import ROOT, helper
from .runner import BridgeRunner


def _files(directory):
    root = ROOT.resolve()
    result = []
    for path in (ROOT / directory).rglob('*'):
        if path.is_symlink(): raise ValueError('Source snapshot does not accept symlinks: ' + str(path))
        if path.is_file():
            if not path.resolve().is_relative_to(root): raise ValueError('Source path escapes checkout')
            result.append(path.relative_to(ROOT).as_posix())
    return sorted(result)


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def _source_bytes(path):
    data = (ROOT / path).read_bytes()
    if path == 'research/llm-evaluation/notebooks/01_generate.ipynb':
        notebook = json.loads(data.decode('utf-8'))
        # Saved cell outputs may contain user data and are not executable source.
        notebook = {'nbformat': notebook['nbformat'], 'nbformat_minor': notebook['nbformat_minor'],
                    'cells': [{'cell_type': cell['cell_type'], 'source': cell['source']} for cell in notebook['cells']]}
        return (json.dumps(notebook, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n').encode('utf-8')
    return data


def capture_source_snapshot():
    messages = BridgeRunner().run({'v': '1.0', 'type': 'start', 'run_id': 'freeze-environment', 'mode': 'catalog'})
    identity = next(m['data'] for m in messages if m.get('event') == 'environment')
    bridge = _files('research/llm-evaluation/bridge') + ['research/llm-evaluation/schemas/' + name + '.schema.json'
              for name in ('dataset', 'configurations', 'artifacts', 'bridge')]
    ai = _files('packages/ai/src')
    document_core = _files('packages/document-core/src')
    python_files = [path for path in _files('research/llm-evaluation/llm_eval') if path.endswith('.py')]
    server_files = _files('apps/ai-server/src')
    laboratory = python_files + server_files + ['research/llm-evaluation/.python-version', 'research/llm-evaluation/pyproject.toml', 'research/llm-evaluation/uv.lock',
                                 'research/llm-evaluation/notebooks/01_generate.ipynb',
                                 'research/llm-evaluation/tests/fixtures/provider.ts']
    paths = sorted(set(bridge + ai + document_core + laboratory + ['package.json', 'package-lock.json',
                      'research/llm-evaluation/package-lock.json']))
    contents = {path: _source_bytes(path).decode('utf-8') for path in paths}
    maps = [{path: _sha(contents[path].encode('utf-8')) for path in group}
            for group in (bridge, ai, ai + document_core, laboratory)]
    digest = helper({'op': 'hash_batch', 'values': maps})
    if digest[:3] != [identity['bridge_digest'], identity['prompt_digest'], identity['contracts_digest']]:
        raise ValueError('Sources changed while environment was being frozen')
    if _sha(contents['package-lock.json'].encode('utf-8')) != identity['npm_lock_digest'] or \
       _sha(contents['research/llm-evaluation/package-lock.json'].encode('utf-8')) != identity['bridge_lock_digest']:
        raise ValueError('Lockfiles changed while environment was being frozen')
    product = json.loads(contents['package.json'])
    archive = product['dependencies']['@alabuga/framework'].removeprefix('file:')
    archive_path = (ROOT / archive).resolve()
    if not archive_path.is_relative_to(ROOT.resolve()) or _sha(archive_path.read_bytes()) != identity['framework_digest']:
        raise ValueError('Framework archive changed while environment was being frozen')
    # Freeze only runtime-relevant paths. Notebook code is captured separately
    # without saved outputs; evaluation files and local secrets are excluded.
    git_paths = [path for path in paths if path != 'research/llm-evaluation/notebooks/01_generate.ipynb']
    diff = subprocess.check_output(['git', 'diff', '--binary', 'HEAD', '--', *git_paths], cwd=ROOT, timeout=60).decode('utf-8')
    untracked = subprocess.check_output(['git', 'ls-files', '--others', '--exclude-standard', '-z', '--', *paths],
                                       cwd=ROOT, timeout=60).decode('utf-8').split('\0')
    untracked = sorted(path for path in untracked if path)
    return {'environment_digest': identity['environment_digest'], 'constructor_commit': identity['constructor_commit'],
            'bridge_digest': identity['bridge_digest'], 'prompt_digest': identity['prompt_digest'],
            'contracts_digest': identity['contracts_digest'], 'framework_digest': identity['framework_digest'],
            'laboratory_digest': digest[3], 'laboratory_files': laboratory, 'files': contents,
            'tracked_diff_scope': 'runtime_sources_excluding_notebook_outputs', 'tracked_diff': diff,
            'untracked_paths': untracked,
            'python_version': sys.version.split()[0],
            'npm_version': subprocess.check_output(['npm', '--version'], text=True, shell=sys.platform == 'win32', timeout=60).strip()}


def verify_source_snapshot(snapshot, identity):
    for key in ('environment_digest', 'constructor_commit', 'bridge_digest', 'prompt_digest', 'contracts_digest', 'framework_digest'):
        if snapshot.get(key) != identity.get(key): raise ValueError('Frozen source identity mismatch: ' + key)
    for key in ('npm_version', 'python_version'):
        if identity.get(key) is not None and snapshot.get(key) != identity[key]:
            raise ValueError('Frozen runtime version mismatch: ' + key)
    files = snapshot['files']
    if snapshot.get('tracked_diff_scope') != 'runtime_sources_excluding_notebook_outputs' or \
            any(path not in files for path in snapshot.get('untracked_paths', [])):
        raise ValueError('Invalid frozen source inventory')
    bridge = sorted(path for path in files if path.startswith('research/llm-evaluation/bridge/'))
    bridge += ['research/llm-evaluation/schemas/' + name + '.schema.json'
               for name in ('dataset', 'configurations', 'artifacts', 'bridge')]
    ai = sorted(path for path in files if path.startswith('packages/ai/src/'))
    core = sorted(path for path in files if path.startswith('packages/document-core/src/'))
    if not bridge or not ai or not core: raise ValueError('Incomplete source snapshot')
    maps = [{path: _sha(files[path].encode('utf-8')) for path in group} for group in (bridge, ai, ai + core)]
    if helper({'op': 'hash_batch', 'values': maps}) != [identity['bridge_digest'], identity['prompt_digest'], identity['contracts_digest']]:
        raise ValueError('Frozen source content does not match Constructor digests')
    for name, key in [('package-lock.json', 'npm_lock_digest'),
                      ('research/llm-evaluation/package-lock.json', 'bridge_lock_digest')]:
        if _sha(files[name].encode('utf-8')) != identity[key]: raise ValueError('Frozen lockfile mismatch: ' + name)
    laboratory = snapshot['laboratory_files']
    lab_map = {path: _sha(files[path].encode('utf-8')) for path in laboratory}
    if helper({'op': 'hash', 'value': lab_map}) != snapshot['laboratory_digest']:
        raise ValueError('Frozen laboratory source mismatch')


def verify_current_laboratory(snapshot):
    if snapshot['python_version'] != sys.version.split()[0] or snapshot['npm_version'] != \
            subprocess.check_output(['npm', '--version'], text=True, shell=sys.platform == 'win32', timeout=60).strip():
        raise ValueError('Python or npm version changed since the experiment was created')
    paths = snapshot['laboratory_files']
    current_python = [path for path in _files('research/llm-evaluation/llm_eval') if path.endswith('.py')]
    if set(current_python) != {path for path in paths if path.startswith('research/llm-evaluation/llm_eval/')}:
        raise ValueError('Laboratory module set changed since the experiment was created')
    if set(_files('apps/ai-server/src')) != {path for path in paths if path.startswith('apps/ai-server/src/')}:
        raise ValueError('AI server source set changed since the experiment was created')
    current = {path: _sha(_source_bytes(path)) for path in paths}
    if helper({'op': 'hash', 'value': current}) != snapshot['laboratory_digest']:
        raise ValueError('Laboratory source changed since the experiment was created')
