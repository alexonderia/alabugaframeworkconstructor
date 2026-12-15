import json
import random
from pathlib import Path
from ._node import LAB, helper


class Dataset:
    def __init__(self, root=LAB / 'datasets' / 'development'):
        self.root = Path(root).resolve()
        self.release = json.loads((self.root / 'release.json').read_text(encoding='utf-8'))

    def verify(self):
        return helper({'op': 'verify', 'root': str(self.root)})

    def tasks(self, **filters):
        """Metadata is used for selection only; it is never included in model input."""
        allowed = {'kind', 'scope', 'stage', 'family', 'complexity', 'id', 'goal', 'topic', 'scale', 'structure', 'source_state', 'content_types'}
        if set(filters) - allowed:
            raise ValueError('Unsupported filters: ' + ', '.join(sorted(set(filters) - allowed)))
        result = helper({'op': 'list', 'root': str(self.root)})
        def matches(task, key, value):
            actual = task['ref']['id'] if key == 'id' else task.get(key)
            if key == 'family': actual = actual['id']
            choices = value if isinstance(value, (list, tuple, set)) else [value]
            return any(item in actual for item in choices) if isinstance(actual, list) else actual in choices
        return [task for task in result if all(matches(task, k, v) for k, v in filters.items())]

    def input(self, group, ref, verified=False):
        return helper({'op': 'input', 'root': str(self.root), 'set': group, 'ref': ref, 'verified': verified})

    def provenance(self, group, ref):
        return helper({'op': 'provenance', 'root': str(self.root), 'set': group, 'ref': ref})


def schedule(tasks, arms, repeats=1, seed=0):
    if not isinstance(repeats, int) or isinstance(repeats, bool) or repeats < 1 or not arms:
        raise ValueError('At least one arm and repeat are required')
    if len(set(arms)) != len(arms): raise ValueError('Duplicate arms are not allowed')
    rng = random.Random(seed)
    blocks = [(task, repeat) for task in tasks for repeat in range(repeats)]
    rng.shuffle(blocks)
    order = list(arms)
    rng.shuffle(order)
    assignments = []
    for index, (task, repeat) in enumerate(blocks):
        shift = index % len(order)
        balanced = order[shift:] + order[:shift]
        assignments.extend({'task': task, 'arm': arm, 'repeat': repeat} for arm in balanced)
    for i, item in enumerate(assignments): item['assignment_id'] = f'assignment-{i + 1:05d}'
    return assignments


def preflight(tasks, arms=1, repeats=1):
    if arms < 1 or repeats < 1: raise ValueError('arms and repeats must be positive')
    budget = sum(2 * (1 + task['count']) if task['stage'] == 'e2e' else 2 for task in tasks)
    return {'tasks': len(tasks), 'arms': arms, 'repeats': repeats,
            'runs': len(tasks) * arms * repeats, 'max_generate_calls': budget * arms * repeats,
            'context_check': 'Exact later prompts depend on earlier model responses.'}


def check_context(call, effective, context_limit, response_reserve, token_counter=None):
    """Check one actual prompt if a model-specific counter includes its chat template.

    A character count is not a token count; absent a suitable counter, report
    the check as missing rather than treating the text as fitting.
    """
    if call.get('arguments') is None:
        return {'status': 'not_applicable', 'value': None, 'reason': 'status_operation'}
    if token_counter is None:
        return {'status': 'missing', 'value': None, 'reason': 'model_tokenizer_unavailable'}
    if context_limit is None or response_reserve is None:
        return {'status': 'missing', 'value': None, 'reason': 'context_limit_or_response_reserve_unknown'}
    count = token_counter(effective, call['arguments']['format'])
    if not isinstance(count, int) or isinstance(count, bool) or count < 0:
        raise ValueError('Token counter must return a nonnegative integer')
    return {'status': 'measured', 'value': count + response_reserve <= context_limit,
            'prompt_tokens': count, 'response_reserve': response_reserve, 'context_limit': context_limit}
