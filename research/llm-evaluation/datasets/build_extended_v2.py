"""Derive v2 immutably from the hashed v1 release; no model calls are made."""
import hashlib
import json
from copy import deepcopy
from pathlib import Path

HERE = Path(__file__).resolve().parent
PARENT = HERE / 'development_extended_2026_v1'
OUT = HERE / 'development_extended_2026_v2'
PARENT_SHA256 = 'e88c481aeceabb9d1f21cad27936f49d0566473ad2ba50d1eb688311edc44c0b'
METRICS_SHA256 = '8cdaa67c65d6e25de89e35ba2d2a74b06de3bfe0ee36f717d23d76fb5b4ab50b'

def sha(data):
    return hashlib.sha256(data).hexdigest()

def read(path):
    return json.loads(path.read_text(encoding='utf-8'))

def put(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError(f'Refusing to replace versioned file: {path}')
        return
    path.write_bytes(data)

def write(path, value):
    put(path, (json.dumps(value, ensure_ascii=False, indent=2)+'\n').encode('utf-8'))

parent_bytes = (PARENT/'release.json').read_bytes()
if sha(parent_bytes) != PARENT_SHA256:
    raise ValueError('Parent release manifest differs from the frozen input')
parent = json.loads(parent_bytes)
metric_bytes=(HERE.parent/'docs/05_EVALUATION_METRICS.md').read_bytes()
metric_sha=sha(metric_bytes)
if metric_sha != METRICS_SHA256:
    raise ValueError('Metric document differs from the version pinned by this release')
for path, expected in parent['files'].items():
    if sha((PARENT/path).read_bytes()) != expected:
        raise ValueError('Parent release digest mismatch: '+path)
if OUT.exists():
    existing=read(OUT/'release.json')
    if existing['release_id'] != 'development_extended_2026_v2':
        raise ValueError('Unexpected output release')
    for path, expected in existing['files'].items():
        if sha((OUT/path).read_bytes()) != expected:
            raise ValueError('Existing release digest mismatch: '+path)
for path in parent['files']:
    put(OUT/path,(PARENT/path).read_bytes())

manifest=deepcopy(parent)
manifest['release_id']='development_extended_2026_v2'
task=read(PARENT/'generation/websites/web_workshop_compare@1.json')
criterion=read(PARENT/'evaluation/criteria/crit_web_workshop_compare@1.json')
family=read(PARENT/'generation/families/fam_workshop_compare@1.json')
family_eval=read(PARENT/'evaluation/families/fam_workshop_compare@1.json')
task['version']=2
task['family']['version']=2
task['criteria']['version']=2
criterion['version']=2
removed=[r for r in criterion['requirements'] if r['id']=='R_SPEC_2']
assert len(removed)==1
criterion['requirements']=[r for r in criterion['requirements'] if r['id']!='R_SPEC_2']
choice=next(r for r in criterion['requirements'] if r['id']=='R_FORM')
choice['quality_context']['allowed_repetition']=[
    'Единая структура сопоставимых учебных модулей допустима, когда она помогает сравнению.'
]
criterion['alternatives'].append(
    'Повторение единой формы для сопоставимых модулей допустимо; само по себе разнообразие не является преимуществом.'
)
family['version']=2
family['base_task']['version']=2
family_eval['version']=2
for folder, value in [('generation/websites',task),('evaluation/criteria',criterion),
                      ('generation/families',family),('evaluation/families',family_eval)]:
    write(OUT/folder/f"{value['id']}@{value['version']}.json",value)
refs=manifest['datasets']['websites']
old={'id':'web_workshop_compare','version':1}
assert refs.count(old)==1
refs[refs.index(old)]={'id':'web_workshop_compare','version':2}

# Hash the exact authoritative metric document so the resource's reference can
# later be checked without treating its mutable pathname as a version pin.
rubric=(PARENT/'evaluation/rubrics/quality_common@1.md').read_text(encoding='utf-8')
rubric=rubric.replace('development_extended_2026_v1','development_extended_2026_v2')
rubric += ('\nЗафиксированный SHA-256 точных байтов `docs/05_EVALUATION_METRICS.md`: '
           f'`{metric_sha}`. При несовпадении требуется совместимая закреплённая версия, а не подмена рубрики.\n')
rubric_path='evaluation/rubrics/quality_common@2.md'
put(OUT/rubric_path,rubric.encode('utf-8'))
write(OUT/'evaluation/rubrics/quality_common@2.json',{
    'id':'quality_common','version':2,'kind':'rubric',
    'content_ref':{'path':rubric_path,'sha256':sha(rubric.encode('utf-8')),'media_type':'text/markdown'}})

for path in sorted(OUT.rglob('*')):
    if path.is_file():
        relative=path.relative_to(OUT).as_posix()
        if relative.startswith(('generation/','evaluation/')):
            manifest['files'][relative]=sha(path.read_bytes())
write(OUT/'release.json',manifest)
print('Created',manifest['release_id'],'with',len(manifest['files']),'files; metrics SHA-256',metric_sha)
