import re
import json
import difflib
import os
from functools import lru_cache
from pathlib import Path
from uuid import uuid4
from ._node import helper

DEFAULT = {'id': 'constructor_default', 'version': 1, 'target': 'generation', 'base': 'constructor', 'overrides': {}}
VARIABLE = re.compile(r'{{\s*([^{}]+?)\s*}}')
ALLOWED = {'base', 'request.prompt', 'request.audience', 'request.sources'}


@lru_cache(maxsize=64)
def _validate_serialized(serialized):
    profile = json.loads(serialized)
    helper({'op': 'validate_prompt', 'value': profile})
    def visit(value):
        if isinstance(value, dict):
            for v in value.values(): visit(v)
        elif isinstance(value, str):
            for name in VARIABLE.findall(value):
                if name not in ALLOWED: raise ValueError('Unknown template variable: ' + name)
    visit(profile.get('overrides', {}))


def validate_profile(profile):
    # Cache by value, never by mutable object identity. Rendering then does no I/O.
    serialized = json.dumps(profile, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)
    _validate_serialized(serialized)
    return profile


@lru_cache(maxsize=64)
def _hash_serialized(serialized):
    return helper({'op': 'hash', 'value': json.loads(serialized)})


def profile_ref(profile):
    validate_profile(profile)
    payload = {k: v for k, v in profile.items() if k != 'sha256'}
    serialized = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)
    digest = _hash_serialized(serialized)
    if 'sha256' in profile and profile['sha256'] != digest:
        raise ValueError('Prompt profile digest mismatch')
    return {'id': profile['id'], 'version': profile['version'], 'sha256': digest}


def render(profile, stage, attempt, base_messages, context):
    validate_profile(profile)
    options = profile.get('overrides', {}).get(stage, {})
    result = {}
    for role in ('system', 'user'):
        template = (options.get('retry', {}).get(role) if attempt > 1 else None)
        if template is None: template = options.get('default', {}).get(role)
        if template is None:
            result[role] = base_messages[role]
            continue
        values = {'base': base_messages[role], **{'request.' + k: context.get('request', {}).get(k, '') for k in ('prompt', 'audience', 'sources')}}
        result[role] = VARIABLE.sub(lambda match: str(values[match.group(1)] or ''), template)
    return result


def load_profile(path):
    profile = json.loads(Path(path).read_text(encoding='utf-8'))
    profile_ref(profile)
    return profile


def save_profile(directory, profile):
    """Publish a new version once; the digest excludes its own sha256 field."""
    ref = profile_ref(profile)
    frozen = {**profile, 'sha256': ref['sha256']}
    root = Path(directory)
    root.mkdir(parents=True, exist_ok=True)
    target = root / f"{ref['id']}@{ref['version']}.json"
    temporary = root / ('.' + uuid4().hex + '.tmp')
    try:
        with temporary.open('x', encoding='utf-8', newline='\n') as output:
            json.dump(frozen, output, ensure_ascii=False, indent=2)
            output.write('\n')
            output.flush()
            os.fsync(output.fileno())
        os.link(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)
    return target


def compare(base_messages, effective_messages):
    return {role: ''.join(difflib.unified_diff(
        base_messages[role].splitlines(keepends=True), effective_messages[role].splitlines(keepends=True),
        fromfile='constructor_' + role, tofile='effective_' + role)) for role in ('system', 'user')}
