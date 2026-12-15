"""Inventory newly introduced rules without asserting that they executed."""
from pathlib import Path
import json
from collections import Counter

HERE=Path(__file__).resolve().parent
RELEASE=HERE.parent/'development_extended_2026_v2'
PILOT=HERE.parent/'development'
def read(path): return json.loads(path.read_text(encoding='utf-8'))
manifest=read(RELEASE/'release.json')
pilot_ids={ref['id'] for refs in read(PILOT/'release.json')['datasets'].values() for ref in refs}
lines=['# Новые правила и готовность исполнения', '',
       'Инвентарь по активным версиям заданий релиза. Проверка JSON Schema и статических инвариантов не является исполнением правил. Семантический и визуальный оценщики и исполнитель новых структурированных методов в этой итерации не реализованы. Уже существующие правила пилота здесь не повторяются.', '',
       '| Задание и критерии | Правило | Метод | Назначение / ограничение |', '| --- | --- | --- | --- |']
counts=Counter()
for subset,refs in manifest['datasets'].items():
    for ref in refs:
        task=read(RELEASE/'generation'/subset/f"{ref['id']}@{ref['version']}.json")
        cr=task['criteria']; criteria=read(RELEASE/'evaluation/criteria'/f"{cr['id']}@{cr['version']}.json")
        if ref['id'] not in pilot_ids:
            rules=[r for field in ('requirements','facts','prohibitions') for r in criteria[field]]
        elif ref['id'] in ('web_return_strict','web_return_free') and ref['version']==3:
            old=read(PILOT/'evaluation/criteria'/f"{cr['id']}@2.json")
            existing={r['id'] for field in ('requirements','facts','prohibitions') for r in old[field]}
            rules=[r for field in ('requirements','facts','prohibitions') for r in criteria[field] if r['id'] not in existing]
        else:
            continue
        for rule in rules:
            method=rule['check']['method']; counts[method]+=1
            description=rule['description'].replace('|','\\|').replace('\n',' ')
            lines.append(f"| {ref['id']}@{ref['version']} / {cr['id']}@{cr['version']} | {rule['id']} | {method} | {description} |")
lines += ['', '## Сводка', '',
          f"Новых записей `semantic`: {counts['semantic']}; новых записей `widget_count`: {counts['widget_count']}.",
          '`widget_count` — `R_TABLE_PRESENT` в `crit_web_route_product_table@1`; нужны исполнитель и тесты выбора всех виджетов типа table, count и нижней границы 1. Правило `R_TABLE_ROLE` требует отдельной смысловой оценки только при наличии таблицы.',
          'Семантические правила требуют экспертного оценивания или будущего Text Judge; не приравнивать их к буквальному поиску. Общий ресурс quality_common@2 задаёт применение существующих рубрик и учёт issue_key. Визуальные и DOM-измерения требуют будущих артефактов и исполнителей.',
          'Статусы missing, unknown и N/A должны сохраняться отдельно. До фиксации EvaluationProfile этот инвентарь не является настройкой запуска и не является результатом модели.', '']
(HERE/'RULES_PENDING.md').write_text('\n'.join(lines),encoding='utf-8',newline='\n')
print('Inventoried',sum(counts.values()),'rules:',dict(counts))
