"""Format audit inventories from captured evidence; this is not a Judge."""
import csv
import hashlib
import io
import json
import re
from pathlib import Path

OUT=Path(__file__).resolve().parent
LAB=OUT.parents[1]
data=json.loads((OUT/'evidence.json').read_text(encoding='utf-8'))
contexts={'R_ROLE':'IA_ORG','R_FORM':'COMP_FIT (outline)','R_FILL':'COMP_FILL',
          'R_REPEAT':'IA_REPEAT','R_AUDIENCE':'COMM','R_LOAD_EMPTY':'IA_ORG / COMP_FILL',
          'R_LOAD_DENSE':'COMP_FILL'}
new_ids={'web_route_product','web_route_product_table','web_workshop_compare','web_training_hierarchy',
         'web_supplier_pilot','pres_energy_decision','pres_service_repeat_clean','pres_service_repeat_echo','pres_handover_load'}
rows=[]
for a in data['tasks']:
    task=a['task'];criteria=a['criteria'];sources={f"{s['id']}@{s['version']}":s['text'].splitlines() for s in a['sources']}
    for bucket in ('requirements','facts','prohibitions'):
        for rule in criteria[bucket]:
            if rule['check']['method']!='semantic':continue
            ids=[];source='';excerpt='';checked='not_fact'
            if bucket=='facts':
                match=re.search(r'(src_[a-z0-9_]+@\d+), строка (\d+)',rule['description'])
                if match:
                    source=f'{match[1]}:{match[2]}'
                    lines=sources.get(match[1],[]);index=int(match[2])-1
                    checked='source_line_resolves' if 0<=index<len(lines) else 'missing_source_line'
                    if checked=='source_line_resolves':excerpt=lines[index]
                else:checked='source_locator_missing'
            primary={'requirements':'REQ','facts':'FACT','prohibitions':'CLAIM'}[bucket]
            note='Сверено с запросом и источником; допустима смысловая эквивалентность, без требования эталонной фразы.'
            if rule['id'] in contexts:
                primary=contexts[rule['id']]
                note='Контекст общей рубрики; не включать вторым независимым баллом в REQ. Нужны evidence и issue_key.'
            if bucket=='prohibitions':
                note='Учитывать уникальное дополнительное утверждение; искажение обязательного факта остаётся в FACT.'
            if task['id'] in new_ids and (bucket=='facts' or rule['id']=='P_UNSUPPORTED'):
                ids.append('A4-01')
                note+=' Некритичность требует предметного пересмотра; A4-01 не означает, что каждое это правило должно стать critical.'
            if rule['id'].startswith('R_SPEC') or rule['id'].startswith('R_LOAD'):
                ids.append('A4-05')
                note+=' При пересечении с общими рубриками или FACT выбирать один основной дефект.'
            if task['id']=='pres_handover_load' and rule['id']=='F_3':
                ids.append('A4-04');note+=' Два независимо пропускаемых поля: помещение и описание; нужна атомизация.'
            rows.append({'task':f"{task['id']}@{task['version']}",
                'criteria':f"{criteria['id']}@{criteria['version']}",'bucket':bucket,'rule_id':rule['id'],
                'critical':rule['critical'],'primary_dimension':primary,
                'applicability':json.dumps(rule.get('applicability',{'policy':'legacy task/stage inference'}),ensure_ascii=False),
                'source':source,'source_check':checked,'source_excerpt':excerpt,
                'description':rule['description'],'audit_status':'reviewed_design_not_model_output',
                'findings':','.join(ids),'review_note':note})
stream=io.StringIO(newline='');writer=csv.DictWriter(stream,fieldnames=list(rows[0]),lineterminator='\n')
writer.writeheader();writer.writerows(rows)
(OUT/'semantic_rules.csv').write_text(stream.getvalue(),encoding='utf-8-sig')
assert len(rows)==402
assert all(r['source_check']=='source_line_resolves' for r in rows if r['bucket']=='facts')
programs=[r for r in data['rules'] if r['check']['method']!='semantic']
(OUT/'program_rules.json').write_text(json.dumps(programs,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
root=LAB/'datasets/development_extended_2026_v2'
after={p:hashlib.sha256((root/p).read_bytes()).hexdigest() for p in data['files']}
assert all(h==data['files'][p]['actual'] for p,h in after.items())
history=LAB/'datasets/history/development_pilot_2026'
hm=json.loads((history/'release.json').read_text(encoding='utf-8'))
extra={'semantic_rules':len(rows),'semantic_fact_locators':sum(r['bucket']=='facts' for r in rows),
    'post_audit_files_unchanged':len(after),
    'original_pilot':{'release_id':hm['release_id'],'manifest_sha256':hashlib.sha256((history/'release.json').read_bytes()).hexdigest(),
       'files':len(hm['files']),'self_hashes_ok':all(hashlib.sha256((history/p).read_bytes()).hexdigest()==h for p,h in hm['files'].items())},
    'external_linux_snapshot_available':(LAB.parents[1]/'.linux-check/checkout/research/llm-evaluation/datasets').exists()}
(OUT/'review_checks.json').write_text(json.dumps(extra,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(extra,ensure_ascii=False,indent=2))
