"""Read-only independent stage-4 inventory. Writes evidence only beside this script."""
import hashlib
import json
from collections import Counter
from pathlib import Path
import sys

LAB = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(LAB))
from llm_eval.dataset import Dataset

OUT = Path(__file__).resolve().parent
ROOT = LAB / 'datasets/development_extended_2026_v2'
def read(path):
    return json.loads(path.read_text(encoding='utf-8'))
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
def entity(folder, ref):
    return read(ROOT / folder / f"{ref['id']}@{ref['version']}.json")

release = read(ROOT / 'release.json')
evidence = {'release_sha256': sha(ROOT / 'release.json'), 'files': {}, 'tasks': [], 'rules': []}
for rel, expected in release['files'].items():
    path = ROOT / rel
    actual = sha(path) if path.exists() else None
    evidence['files'][rel] = {'expected': expected, 'actual': actual, 'ok': actual == expected}
dataset = Dataset(ROOT)
evidence['contract_verify'] = dataset.verify()
for group, refs in release['datasets'].items():
    for ref in refs:
        task = entity('generation/' + group, ref)
        criteria = entity('evaluation/criteria', task['criteria'])
        prepared = dataset.input(group, ref)
        sources = [entity('generation/sources', r) for r in task['source_refs']]
        rules = [(bucket, rule) for bucket in ('requirements','facts','prohibitions') for rule in criteria[bucket]]
        for bucket, rule in rules:
            evidence['rules'].append({'task': ref, 'criteria': task['criteria'], 'bucket': bucket, **rule})
        c = task['complexity']['counts']
        flags = [c['source_chars'] > 2500, c['parts'] >= 4, c['requirements'] >= 5,
                 c['facts'] >= 6, c['free_choices'] >= 3, c['dependencies'] >= 2,
                 c['transformations'] >= 1, c['slot_constraints'] >= 2]
        score = sum(flags)
        level = 'low' if score < 2 else 'medium' if score < 4 else 'high'
        evidence['tasks'].append({'group': group, 'task': task, 'criteria': criteria,
            'sources': sources, 'prepared_keys': list(prepared),
            'methods': dict(Counter(r['check']['method'] for _, r in rules)),
            'computed_complexity': level, 'complexity_score': score,
            'complexity_matches': level == task['complexity']['level'],
            'source_utf16': len('\n\n'.join(s['text'] for s in sources).encode('utf-16-le')) // 2})
evidence['methods'] = dict(Counter(r['check']['method'] for r in evidence['rules']))
evidence['counts'] = {key: dict(Counter(x['task'][key] for x in evidence['tasks']))
                      for key in ('kind','stage','goal','source_state','structure')}
evidence['historical'] = {}
for name in ('development', 'development_extended_2026_v1'):
    root = LAB / 'datasets' / name
    manifest = read(root / 'release.json')
    evidence['historical'][name] = {'manifest_sha256': sha(root / 'release.json'),
        'files': len(manifest['files']),
        'self_hashes_ok': all(sha(root / p) == h for p,h in manifest['files'].items()),
        'preserved_in_v2': all((ROOT / p).read_bytes() == (root / p).read_bytes()
                               for p in manifest['files'])}
(OUT / 'evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
print(json.dumps({k:v for k,v in evidence.items() if k not in ('files','tasks','rules')}, ensure_ascii=False, indent=2))
print('All manifest hashes:', all(x['ok'] for x in evidence['files'].values()), len(evidence['files']))
print('Complexity formula mismatches:', [x['task']['id'] for x in evidence['tasks'] if not x['complexity_matches']])
