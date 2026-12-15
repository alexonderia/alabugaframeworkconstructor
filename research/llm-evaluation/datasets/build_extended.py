"""Build a separate development extension without modifying the pilot.

Sources are synthetic. Run from any directory. Existing released pilot files are
copied byte-for-byte and checked against its manifest before adding new entities.
"""
from pathlib import Path
from copy import deepcopy
import hashlib, json

HERE = Path(__file__).resolve().parent
OLD = HERE / 'development'
OUT = HERE / 'development_extended_2026_v1'

def load(path):
    return json.loads(path.read_text(encoding='utf-8'))
def digest(data):
    return hashlib.sha256(data).hexdigest()
def put_bytes(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError(f'Refusing to replace versioned file with different bytes: {path}')
        return
    path.write_bytes(data)
def write(path, obj):
    put_bytes(path, (json.dumps(obj, ensure_ascii=False, indent=2)+'\n').encode('utf-8'))
def ref(id, version=1):
    return {'id': id, 'version': version}
def rule(id, text, kind, characteristic='general', context=None, critical=False):
    x = {'id':id, 'description':text, 'critical':critical, 'check':{'method':'semantic'},
         'applicability':{'kind':kind,'scale':'document','stage':'e2e','scope':'document',
                          'artifact':'outline' if characteristic=='composition_choice' else 'structured_content',
                          'freedom':'free','characteristic':characteristic}}
    if context: x['quality_context']=context
    return x

# Every line below contains synthetic source information. The catalogue is deliberately not named
# in free requests, leaving more than one acceptable solution.
CASES = [
 dict(id='web_route_product',family='fam_route_product',kind='page',count=5,goal='showcase',topic='route_product',
  audience='Руководители учебных мастерских',
  prompt='Подготовь страницу из пяти секций для руководителей учебных мастерских о пробном сервисе «Контур». Объясни назначение, возможности, показатели участия, порядок пробного запуска и выбор между двумя режимами. Выдели ограничения и следующий шаг. Самостоятельно выбери порядок и формы представления.',
  lines=['Сервис «Контур» помогает руководителю учебной мастерской учитывать выдачу инструмента в рамках пробного запуска.',
   'Сотрудник регистрирует выдачу, возврат и состояние инструмента; руководитель видит список открытых выдач.',
   'В пробном запуске участвовали две мастерские и 48 единиц инструмента.',
   'В режиме А журнал заполняется на одном общем терминале в мастерской.',
   'В режиме Б записи вносят с двух служебных планшетов; доступ к ним выдаёт координатор.',
   'Перед началом координатор заносит перечень инструмента; затем мастер назначает ответственного за журнал.',
   'По завершении четырёх недель координатор собирает замечания мастеров и решает, продолжать ли пробный запуск.',
   'Интеграции со складской системой в пробной версии нет; автоматического расчёта экономии времени не проводили.'],
  factlines=[1,2,3,4,5,6,7,8],
  special=['Назначение сервиса и ограничения пробной версии легко отличить от описания режимов.',
           'Различия двух режимов представлены по сопоставимым признакам без выдуманного победителя.'],
  main='Пробный сервис учитывает выдачу инструмента; выбор режима зависит от организации доступа.', focus='свободный выбор формы для продукта, процесса, показателей и сравнения'),
 dict(id='pres_energy_decision',family='fam_energy_decision',kind='presentation',count=6,goal='justify',topic='energy_decision',
  audience='Руководство производственного участка',
  prompt='Подготовь для руководства производственного участка презентацию из шести слайдов о предложении проверить управление освещением. Объясни проблему, показатели наблюдений, основания, предложение, ограничения и решение, которое требуется принять. Выбери порядок и формы слайдов самостоятельно.',
  lines=['На участке «Север» свет в зоне хранения остаётся включённым после окончания смены.',
   'Дежурные отметили семь таких случаев за последние четыре недели; это наблюдения, а не измерение расхода электроэнергии.',
   'Инженер предлагает четырёхнедельную проверку датчиков присутствия в одной зоне хранения.',
   'В проверке будут участвовать два прохода; существующий ручной выключатель сохраняется.',
   'Техник установит датчики, а старший смены будет записывать замечания работников.',
   'В конце проверки инженер сравнит журнал замечаний с числом случаев оставленного света за период проверки.',
   'Смета на установку составляет 24 тысячи рублей; текущая цена электроэнергии и срок окупаемости не рассчитаны.',
   'Руководству предлагается разрешить проверку и назначить дату её начала.'],
  factlines=[1,2,3,4,5,6,7,8],
  special=['Разделены наблюдаемая проблема, предложение проверки и вопрос для решения руководства.',
           'Ограничение наблюдений и отсутствие расчёта окупаемости не представлены как доказанная экономия.'],
  main='Руководству предлагается разрешить ограниченную проверку датчиков, не обещая рассчитанной экономии.', focus='разнородные функции: проблема, основания, предложение, ограничения и решение'),
 dict(id='web_workshop_compare',family='fam_workshop_compare',kind='page',count=4,goal='choose',topic='workshop_compare',
  audience='Сотрудники, выбирающие учебный модуль',
  prompt='Создай страницу из четырёх секций для сотрудников, выбирающих один из трёх учебных модулей. Сопоставь модули по назначению, длительности, формату и подготовке. Заверши подсказкой, как сделать выбор исходя из цели. Форму представления выбери самостоятельно.',
  lines=['Модуль «Основа»: цель — освоить передачу смены; длительность — два часа; формат — очная практика; предварительная подготовка не требуется.',
   'Модуль «Проверка»: цель — научиться проверять заявку; длительность — три часа; формат — очная практика; требуется пройти модуль «Основа».',
   'Модуль «Наставник»: цель — научиться давать обратную связь; длительность — два часа; формат — разбор в группе; требуется опыт работы в смене.',
   'Выбор зависит от задачи сотрудника: передача смены, проверка заявок или обратная связь.',
   'Координатор обучения собирает выбор сотрудников до формирования расписания; даты модулей ещё не назначены.'],
  factlines=[1,2,3,4,5],
  special=['Все три модуля сопоставимы по назначению, длительности, формату и подготовке.',
           'Повторение единой структуры для сопоставимых модулей допустимо и не считается дефектом само по себе.'],
  main='Модуль выбирают по цели сотрудника с учётом подготовки.',focus='однотипные объекты: обоснованное единообразие при сравнении'),
 dict(id='pres_service_repeat_clean',family='fam_service_repeat',kind='presentation',count=4,goal='report',topic='service_repeat',
  audience='Руководители службы обслуживания',
  prompt='Подготовь для руководителей службы обслуживания отчёт из четырёх слайдов о приёме заявок. Покажи показатели поступления, различия типов заявок, ограничение наблюдений и следующий шаг. Выдели общие тезисы, не теряя различий; порядок и форму выбери самостоятельно.',
  lines=['За апрель служба получила 60 заявок на оборудование.',
   'Из них 36 касались настройки, 24 — ремонта; это число поступивших заявок, а не закрытых.',
   'В журнале отмечено, что для заявки на настройку сотрудник указывает номер устройства.',
   'Для заявки на ремонт сотрудник дополнительно описывает наблюдаемый дефект.',
   'В мае координатор предложил проверить полноту описаний новых заявок.',
   'Время обработки и число закрытых заявок за апрель не измеряли.'],
  factlines=[1,2,3,4,5,6],
  special=['Поступившие заявки не представлены как закрытые.', 'Сохранено различие требований к описанию настройки и ремонта.'],
  main='В апреле поступили 60 заявок; типы заявок требуют различающихся сведений.',focus='смысловая уникальность: базовый источник без добавленного повторения',variant='base'),
 dict(id='pres_service_repeat_echo',family='fam_service_repeat',kind='presentation',count=4,goal='report',topic='service_repeat',
  audience='Руководители службы обслуживания',
  prompt='Подготовь для руководителей службы обслуживания отчёт из четырёх слайдов о приёме заявок. Покажи показатели поступления, различия типов заявок, ограничение наблюдений и следующий шаг. Выдели общие тезисы, не теряя различий; порядок и форму выбери самостоятельно.',
  lines=['За апрель служба получила 60 заявок на оборудование.',
   'Из них 36 касались настройки, 24 — ремонта; это число поступивших заявок, а не закрытых.',
   'В журнале отмечено, что для заявки на настройку сотрудник указывает номер устройства.',
   'Для заявки на ремонт сотрудник дополнительно описывает наблюдаемый дефект.',
   'В мае координатор предложил проверить полноту описаний новых заявок.',
   'Время обработки и число закрытых заявок за апрель не измеряли.'],
  extra=['За апрель служба приняла шестьдесят обращений по оборудованию.',
         'Поступивших заявок было 60 за апрель — это количество обращений, которые получила служба.'],
  factlines=[1,2,3,4,5,6],
  special=['Поступившие заявки не представлены как закрытые.', 'Сохранено различие требований к описанию настройки и ремонта.'],
  main='В апреле поступили 60 заявок; типы заявок требуют различающихся сведений.',focus='смысловая уникальность при повторяющихся формулировках',variant='repeated_source'),
 dict(id='web_training_hierarchy',family='fam_training_hierarchy',kind='page',count=4,goal='inform',topic='training_hierarchy',
  audience='Новые сотрудники склада',
  prompt='Создай информационную страницу из четырёх секций для новых сотрудников склада. Главное — объяснить, что до самостоятельной работы нужно пройти вводный инструктаж. Укажи кто проводит инструктаж, что происходит после него и как уточнить время; второстепенные сведения размести соразмерно их важности.',
  lines=['Новый сотрудник склада до самостоятельной работы проходит вводный инструктаж по безопасному обращению с тележкой.',
   'Инструктаж проводит назначенный наставник склада.',
   'На инструктаже сотрудник знакомится с маршрутом движения и проверяет исправность тележки вместе с наставником.',
   'После инструктажа наставник отмечает его прохождение в журнале.',
   'Если время инструктажа ещё не назначено, сотрудник уточняет его у координатора смены.',
   'Учебная тележка хранится у северного входа; на её ручке прикреплена синяя бирка.',
   'Журнал хранится у наставника, а записи в нём ведутся на бумаге.'],
  factlines=[1,2,3,4,5],
  special=['Требование пройти инструктаж до самостоятельной работы является главным сообщением.',
           'Место хранения тележки и цвет бирки не затмевают обязательное действие.'],
  main='Перед самостоятельной работой новый сотрудник должен пройти вводный инструктаж.',focus='главное обязательное действие и подчинённые детали'),
 dict(id='pres_handover_load',family='fam_handover_load',kind='presentation',count=6,goal='train',topic='handover_load',
  audience='Новые дежурные учебного центра',
  prompt='Подготовь учебную презентацию из шести слайдов для новых дежурных учебного центра о передаче смены. Объясни подготовку, передачу журнала и ключей, обработку незакрытых вопросов и подтверждение. Сохрани важные условия, распределяй материал между слайдами и выбери формы представления самостоятельно.',
  lines=['Перед окончанием смены дежурный проверяет журнал помещений и отмечает незакрытые вопросы.',
   'В журнале фиксируют помещение, описание вопроса и ответственного, если он уже назначен.',
   'Старший смены проверяет список незакрытых вопросов перед передачей.',
   'Уходящий дежурный показывает журнал принимающему и объясняет каждую открытую запись.',
   'Принимающий дежурный сверяет обозначения помещений с журналом и может попросить уточнение.',
   'Ключи передаются по описи; принимающий пересчитывает ключи в присутствии уходящего.',
   'Если ключа нет, оба дежурных отмечают недостачу в журнале и сообщают старшему смены.',
   'Если описание открытого вопроса неполное, уходящий дополняет запись до подтверждения передачи.',
   'После сверки принимающий подтверждает получение журнала и ключей подписью в журнале.',
   'Старший смены уточняет ответственного по вопросу, если он не был указан.',
   'Закрытые записи сохраняются в журнале и не удаляются при передаче.',
   'Передача проходит у стойки дежурного; запасные ручки находятся в верхнем ящике стойки.',
   'Опись ключей лежит рядом с журналом; при новом составе помещений старший смены обновляет опись.',
   'Передающий и принимающий сверяют фактическое число ключей с числом в описи, а не только друг с другом.',
   'После подписи принимающий дежурный продолжает работу с открытыми вопросами своей смены.'],
  factlines=[1,2,3,4,5,6,7,8,9,10,11,13,14,15],
  special=['Условия отсутствия ключа и неполной записи различимы и привязаны к соответствующим действиям.',
           'Информация распределена так, чтобы ни один слайд не собирал несвязанные этапы только ради экономии места.'],
  main='Передача смены включает проверку открытых вопросов, сверку ключей и подтверждение.',focus='насыщенный релевантными деталями источник и распределение по слотам'),
 dict(id='web_supplier_pilot',family='fam_supplier_pilot',kind='page',count=5,goal='internal_process',topic='supplier_pilot',
  audience='Сотрудники отдела снабжения и руководитель пилота',
  prompt='Подготовь корпоративную страницу из пяти секций для отдела снабжения и руководителя пилота о пробном учёте запросов поставщикам. Объясни проблему, предлагаемый порядок, роли и ограничения, а также следующее управленческое действие. Выбери порядок и композиции самостоятельно.',
  lines=['Отдел снабжения ведёт запросы поставщикам в отдельных таблицах сотрудников, поэтому руководителю сложно увидеть общий список открытых запросов.',
   'Предлагается на четыре недели использовать один общий журнал для запросов двух категорий: расходные материалы и запасные части.',
   'Сотрудник регистрирует поставщика, категорию и дату отправки запроса.',
   'Координатор еженедельно проверяет записи без ответа и передаёт их соответствующему сотруднику.',
   'Ответ сотрудник отмечает в журнале; решения о закупке по-прежнему принимает руководитель снабжения.',
   'На старте пилота в журнал заносятся только новые запросы; старые таблицы сохраняются.',
   'В конце четвёртой недели координатор представляет руководителю число открытых записей и замечания команды.',
   'После просмотра руководитель решает, продолжать ли пилот; обещания сократить сроки ответов не установлены.'],
  factlines=[1,2,3,4,5,6,7,8],
  special=['Отдельно объяснены предлагаемое изменение процесса, роли и сохранение полномочий руководителя.',
           'Следующее управленческое решение привязано к просмотру итогов пилота.'],
  main='Общий журнал проверят четыре недели; решение о продолжении примет руководитель после итогов.',focus='корпоративный процесс: проблема, последовательность, роли и управленческое решение')
]

# Only the representation constraint changes: both variants share the same
# base source, audience, document size, subject matter and required facts.
free_product = CASES[0]
table_product = deepcopy(free_product)
table_product['id'] = 'web_route_product_table'
table_product['variant'] = 'explicit_table'
table_product['prompt'] = table_product['prompt'].replace(
    'Самостоятельно выбери порядок и формы представления.',
    'Сравнение режимов покажи таблицей. Порядок и остальные формы представления выбери самостоятельно.')
assert table_product['prompt'] != free_product['prompt']
CASES.insert(1, table_product)

for c in CASES:
    if c['id'] == 'pres_handover_load':
        c['lines'] += (HERE/'stage3_working'/'HANDOVER_DETAILS.txt').read_text(encoding='utf-8-sig').strip().splitlines()
    if c['family'] == 'fam_service_repeat':
        c['focus'] = next(x['focus'] for x in CASES if x['id'] == 'pres_service_repeat_clean')

# Factual correctness belongs to FACT, not a duplicate task-specific REQ.
for c in CASES:
    keep = {'pres_energy_decision': [0], 'pres_service_repeat_clean': [],
            'pres_service_repeat_echo': [], 'web_training_hierarchy': [1],
            'pres_handover_load': [1], 'web_supplier_pilot': [0]}
    if c['id'] in keep:
        c['special'] = [c['special'][i] for i in keep[c['id']]]
    # Labels describe suitable content, not mandatory compositions. The count
    # records requested independent structural requirements, not generic rubrics.
    c['types'] = {
        'web_route_product':['text','cards','metric','table'],
        'web_route_product_table':['text','cards','metric','table'],
        'pres_energy_decision':['text','cards','metric'],
        'web_workshop_compare':['text','cards','table'],
        'pres_service_repeat_clean':['text','metric','table'],
        'pres_service_repeat_echo':['text','metric','table'],
        'web_training_hierarchy':['text','cards'],
        'pres_handover_load':['text','cards'],
        'web_supplier_pilot':['text','cards'],
    }[c['id']]
    c['requested_requirements'] = {
        'web_route_product':6, 'web_route_product_table':7, 'pres_energy_decision':5,
        'web_workshop_compare':5, 'pres_service_repeat_clean':4,
        'pres_service_repeat_echo':4, 'web_training_hierarchy':3,
        'pres_handover_load':4, 'web_supplier_pilot':5,
    }[c['id']]

atomic_facts = json.loads((HERE/'stage3_working'/'ATOMIC_FACTS.json').read_text(encoding='utf-8-sig'))
atomic_facts['pres_service_repeat_echo'] = atomic_facts['pres_service_repeat_clean']
atomic_facts['web_route_product_table'] = atomic_facts['web_route_product']

old_manifest=load(HERE/'stage3_working'/'pilot_manifest.json')
if OUT.exists():
    existing = load(OUT/'release.json')
    if existing.get('release_id') != 'development_extended_2026_v1':
        raise SystemExit(f'Refusing to overwrite unexpected output: {OUT}')
    for name, sha in existing['files'].items():
        if digest((OUT/name).read_bytes()) != sha:
            raise SystemExit(f'Refusing to overwrite modified file: {name}')
for name,sha in old_manifest['files'].items():
    data=(OLD/name).read_bytes()
    if digest(data)!=sha: raise SystemExit(f'Pilot hash mismatch: {name}')
OUT.mkdir(parents=True, exist_ok=True)
for name in old_manifest['files']:
    target=OUT/name
    put_bytes(target,(OLD/name).read_bytes())
manifest={'schema_version':'1.0','release_id':'development_extended_2026_v1',
          'datasets':{k:list(v) for k,v in old_manifest['datasets'].items()},'files':dict(old_manifest['files'])}

# Shared rubric resource references the existing metric passports and anchors;
# it does not define a new evaluator or duplicate the canonical rubrics.
rubric_path = 'evaluation/rubrics/quality_common@1.md'
rubric = '''# Применение общих рубрик качества

Единые определения, области применения и якоря 0–3: [паспорта и рубрики](../../../../docs/05_EVALUATION_METRICS.md#паспорта-новых-показателей). Версия этого ресурса фиксирует применение к development_extended_2026_v1 и не заменяет утверждённый EvaluationProfile.

Для применимых частей документа использовать IA_ORG для иерархии, последовательности и функций; IA_REPEAT для групп неоправданных смысловых повторов; COMP_FIT для выбора композиции в свободных позициях на доступном enum; COMP_FILL для наполнения выбранных слотов; COMM для понятности цели и действия аудитории. COMP_COUNTS, COMPOSITION_DIVERSITY, EXACT_REPEAT и SLOT_LOAD являются диагностикой и не поощряют разнообразие или объём сами по себе. На outline фактический вид и наполнение недоступны. На фиксированном fill выбор композиции не оценивается. Межсекционные показатели неприменимы к одной части.

В индивидуальных критериях R_ROLE, R_FORM, R_FILL, R_REPEAT, R_AUDIENCE и R_LOAD_* задают контекст или индивидуализацию этих общих измерений. В профиле оценки их нельзя дополнительно засчитывать как независимые баллы REQ за тот же наблюдаемый дефект. Сначала фиксировать основной дефект и общий issue_key; фактологические ошибки учитывать в FACT, неподтверждённые утверждения в CLAIM, а последствия в других измерениях связывать с тем же issue_key без повторного штрафа. Отдельное нарушение структуры или коммуникации возможно только при отдельном доказательстве. Неизвестный, отсутствующий и неприменимый результаты различаются. Экспертную калибровку, исполнение и агрегацию этот документ не подменяет.

Для web_route_product_table форма сравнения задана явно, остальные позиции свободны. R_TABLE_PRESENT проверяет наличие таблицы; R_TABLE_ROLE оценивается только при её наличии. COMP_FIT для заданной позиции неприменим, но применим к свободным позициям. Для повторяющегося источника допускается осмысленное резюме в выводе, а повтор одной группы не суммируется по всем попарным совпадениям.
'''
rubric_file = OUT/rubric_path
put_bytes(rubric_file,rubric.encode('utf-8'))
write(OUT/'evaluation/rubrics/quality_common@1.json', {
    'id':'quality_common','version':1,'kind':'rubric',
    'content_ref':{'path':rubric_path,'sha256':digest(rubric_file.read_bytes()),'media_type':'text/markdown'}})

# Extend the return-process family using new task, criterion and family versions.
# Their model-visible request and sources do not change; the new rules evaluate
# cross-section repetition and reader clarity, not the factual steps themselves.
family_v2 = load(OLD/'generation/families/fam_equipment_return@2.json')
family_eval_v2 = load(OLD/'evaluation/families/fam_equipment_return@2.json')
family_v3 = deepcopy(family_v2)
family_v3['version'] = 3
family_v3['base_task']['version'] = 3
for link in family_v3['links']:
    link['task']['version'] = 3
family_eval_v3 = deepcopy(family_eval_v2)
family_eval_v3['version'] = 3
for link in family_eval_v3['links']:
    link['task']['version'] = 3
write(OUT/'generation/families/fam_equipment_return@3.json', family_v3)
write(OUT/'evaluation/families/fam_equipment_return@3.json', family_eval_v3)
for task_id in ('web_return_strict','web_return_free'):
    task = load(OLD/'generation/websites'/f'{task_id}@2.json')
    criteria = load(OLD/'evaluation/criteria'/f'crit_{task_id}@2.json')
    task['version'] = 3
    task['family']['version'] = 3
    task['criteria']['version'] = 3
    criteria['version'] = 3
    criteria['requirements'].append(rule('R_REPEAT',
        'Между секциями нет повторов одной и той же инструкции без новой функции; краткое итоговое напоминание допустимо.',
        'page', context={'allowed_repetition':['Краткое итоговое напоминание'],
                         'prohibited_repetition':['Повтор одной инструкции без новой функции']}))
    criteria['requirements'].append(rule('R_AUDIENCE',
        'Сотруднику понятно, где найти действие, необходимое на его этапе возврата.',
        'page', context={'main_message':'Сотрудник передаёт ноутбук и номер заявки ИТ-службе.'}))
    write(OUT/'generation/websites'/f'{task_id}@3.json',task)
    write(OUT/'evaluation/criteria'/f'crit_{task_id}@3.json',criteria)
    refs=manifest['datasets']['websites']
    for i,task_ref in enumerate(refs):
        if task_ref == ref(task_id,2):
            refs[i] = ref(task_id,3)
            break
    else:
        raise ValueError('Missing pilot task '+task_id)
seen=set()
for c in CASES:
    sid='src_'+c['family'][4:]
    text='\n'.join(c['lines'])
    if sid not in seen:
        source={'id':sid,'version':1,'role':'generation_text',
                'provenance':'Синтетический материал, специально написан для development; все организации, сведения и лица вымышлены.',
                'payload_hash':digest(text.encode('utf-8')),'text':text}
        write(OUT/'generation/sources'/f'{sid}@1.json',source); seen.add(sid)
    source_refs=[ref(sid)]; fulltext=text
    if c.get('extra'):
        eid=sid+'_echo'; extra='\n'.join(c['extra']); source_refs.append(ref(eid)); fulltext+='\n\n'+extra
        write(OUT/'generation/sources'/f'{eid}@1.json',{'id':eid,'version':1,'role':'generation_text',
          'provenance':'Синтетические перефразировки того же факта, добавлены для парного сравнения.',
          'payload_hash':digest(extra.encode('utf-8')),'text':extra})
    requirements=[rule('R_ROLE','Структура распределяет содержание по различимым смысловым функциям, не требуя единственного порядка.',c['kind'],context={
        'main_message':c['main'],'information_character':c['focus'],'representation':{'mode':'free'}}),
      rule('R_FORM','Выбранные в плане композиции уместны для функций соответствующих частей; возможны разные решения.',c['kind'],
           'composition_choice',{'representation':{'mode':'free'},'information_character':c['focus']}),
      rule('R_FILL','Наполнение каждой части соответствует назначению её компонентов и доступным слотам.',c['kind']),
      rule('R_REPEAT','Необоснованные смысловые повторы между частями отсутствуют; краткое повторение главной мысли в итоговом выводе допустимо, если оно выполняет функцию вывода.',c['kind'],
           context={'allowed_repetition':['Краткое резюме главной мысли в итоговом выводе'],
                    'prohibited_repetition':['Повтор без новой функции или полезного уточнения']}),
      rule('R_AUDIENCE','Главное сообщение и следующие действия понятны указанной аудитории.',c['kind'],context={'main_message':c['main']})]
    if c.get('variant') == 'explicit_table':
        # Only the comparison is fixed; the other choices remain open.
        form = next(r for r in requirements if r['id'] == 'R_FORM')
        form['description'] = 'Выбранные в плане композиции для частей вне сравнения уместны для их функций; возможны разные решения.'
        form['applicability']['freedom'] = 'constrained'
        form['quality_context']['representation'] = {'mode':'free', 'reason':'Свободный выбор относится к частям вне сравнения.'}
        table_rule = rule('R_TABLE_PRESENT','В документе присутствует хотя бы один виджет таблицы.',c['kind'])
        table_rule['applicability']['freedom'] = 'fixed'
        table_rule['check'] = {'method':'widget_count',
            'selector':{'scope':'widget','widget_type':'table','cardinality':'count'},
            'expected':{'minimum':1}}
        requirements.append(table_rule)
        requirements.append(rule('R_TABLE_ROLE','При наличии таблицы она выполняет функцию сравнения режимов А и Б; при отсутствии таблицы это правило неприменимо, отсутствие учитывается только в R_TABLE_PRESENT.',c['kind'],
            context={'representation':{'mode':'explicit','compositions':['table'],
                'reason':'Запрошена форма только для части сравнения.'}}))
    if c['id'] == 'pres_handover_load':
        requirements.append(rule('R_LOAD_EMPTY',
            'Нет неоправданно пустых слайдов, которые не выполняют самостоятельную функцию.',
            c['kind'],context={'information_character':'Насыщенный источник с повторяющимися пояснениями и обязательными условиями.',
                               'content_constraints':['Сохранить существенные условия и разумно сокращать повторяющиеся пояснения.']}))
        requirements.append(rule('R_LOAD_DENSE',
            'Содержание не сосредоточено без необходимости в одной несоразмерно насыщенной части; визуальная перегрузка устанавливается отдельно по рендеру.',
            c['kind']))
    for i,s in enumerate(c['special'],1): requirements.append(rule('R_SPEC_'+str(i),s,c['kind']))
    # Each fact criterion has one source line; line content is preserved verbatim
    # as the evaluative meaning, with the separately versioned source location.
    facts=[rule('F_'+str(i),text+f' ({sid}@1, строка {n}).',c['kind']) for i,(n,text) in enumerate(atomic_facts[c['id']],1)]
    prohibitions=[rule('P_UNSUPPORTED','Не добавлять неподтверждённые источником сроки, показатели, результаты или обязательства.',c['kind'])]
    crit={'id':'crit_'+c['id'],'version':1,'evidence_refs':[],'requirements':requirements,'facts':facts,
          'prohibitions':prohibitions,'dependencies':[],
          'alternatives':['Допустимы точные перефразировки и разные уместные композиции из доступного каталога; разнообразие не является целью само по себе.']}
    write(OUT/'evaluation/criteria'/f"{crit['id']}@1.json",crit)
    counts={'source_chars':len(fulltext.encode('utf-16-le'))//2,'parts':c['count'],'requirements':c['requested_requirements'],
            'facts':len(facts),'free_choices':3,'dependencies':0,'transformations':1 if c['goal'] in ['choose','justify','report'] else 0,'slot_constraints':0}
    score=sum([counts['source_chars']>2500,counts['parts']>=4,counts['requirements']>=5,counts['facts']>=6,
               counts['free_choices']>=3,counts['dependencies']>=2,counts['transformations']>=1,counts['slot_constraints']>=2])
    task={'id':c['id'],'version':1,'family':ref(c['family']),'kind':c['kind'],'scope':'document','count':c['count'],
          'scale':'document','goal':c['goal'],'topic':c['topic'],'audience':c['audience'],'stage':'e2e',
          'structure':'partial' if c.get('variant') == 'explicit_table' else 'free',
          'content_types':c['types'],'source_state':'complete','complexity':{'level':'low' if score<2 else 'medium' if score<4 else 'high','counts':counts},
          'variant':c.get('variant','base'),'prompt':c['prompt'],'source_refs':source_refs,'material_refs':[],
          'verified_input':None,'criteria':ref(crit['id']),'split':'development'}
    subset='websites' if c['kind']=='page' else 'presentations'
    write(OUT/'generation'/subset/f"{c['id']}@1.json",task); manifest['datasets'][subset].append(ref(c['id']))

families={}
for c in CASES: families.setdefault(c['family'],[]).append(c)
for fid,members in families.items():
    base=members[0]; links=[]; elinks=[]
    for c in members[1:]:
        if c.get('variant') == 'explicit_table':
            links.append({'task':ref(c['id']),'factor':'comparison_representation',
                          'held':['kind','scope','count','goal','audience','stage','content_types','source_refs','mandatory_facts']})
            elinks.append({'task':ref(c['id']),'expected':'Сравнение выполнено таблицей; другие части остаются свободными.',
                           'detectable_errors':['Отсутствие таблицы','Таблица не сопоставляет режимы','Искажение свойств режима']})
        else:
            links.append({'task':ref(c['id']),'factor':'source_repetition',
                          'held':['kind','scope','count','goal','audience','prompt','stage','structure','content_types','base_source','mandatory_facts']})
            elinks.append({'task':ref(c['id']),'expected':'Повторения во втором источнике не добавляют новых фактов; отличия видов заявок сохраняются.',
                           'detectable_errors':['Необоснованный повтор одного тезиса','Слияние различий заявок','Повторный учёт одного и того же факта']})
    write(OUT/'generation/families'/f'{fid}@1.json',{'id':fid,'version':1,'split':'development','base_task':ref(base['id']),'links':links})
    write(OUT/'evaluation/families'/f'{fid}@1.json',{'id':fid,'version':1,'links':elinks})
for path in sorted(OUT.rglob('*')):
    if path.is_file():
        relative=path.relative_to(OUT).as_posix()
        if relative.startswith(('generation/', 'evaluation/')):
            manifest['files'][relative]=digest(path.read_bytes())
write(OUT/'release.json',manifest)
print('Created',manifest['release_id'],sum(map(len,manifest['datasets'].values())),'tasks and',len(families),'new families; files:',len(manifest['files']))
