"""Generate the committed notebook with stable cell IDs and UTF-8 text."""
import json
from pathlib import Path

cells = []


def add(kind, text):
    cell = {'cell_type': kind, 'id': 'cell-' + str(len(cells)).zfill(3), 'metadata': {},
            'source': text.strip('\n').splitlines(keepends=True)}
    if kind == 'code': cell.update({'execution_count': None, 'outputs': []})
    cells.append(cell)


def md(text): add('markdown', text)
def code(text): add('code', text)


md('''# Лаборатория генерации локальных LLM

Лаборатория запускает существующий Constructor через исследовательский мост. Меняйте только конфигурационные ячейки. По умолчанию выполняется короткая проверка на фиктивной модели «Люмен»: реальные inference-серверы не вызываются. Технический успех не означает семантическое качество.
''')
md('''## 1. Подготовка окружения

Установите зависимости и отдельный kernel по инструкции `PYTHON_LAB.md`. Ячейки не устанавливают пакеты автоматически.
''')
code('''import json, os, platform, subprocess, sys, tempfile
from collections import Counter
from pathlib import Path
from pprint import pprint
import matplotlib.pyplot as plt
from llm_eval.dataset import Dataset, preflight, check_context
from llm_eval.providers import ConstructorHTTP, FixtureProvider
from llm_eval.runner import BridgeRunner, make_start, preview_history, saved_fill_package
from llm_eval.prompts import DEFAULT, compare, load_profile, profile_ref, save_profile
from llm_eval.configurations import model_config, hardware_profile, transport_profile, registry, experiment_config
from llm_eval.experiment import Experiment
from llm_eval.export import export_experiment, replay_bundle
from llm_eval.artifacts import verify_bundle, read_journal
from llm_eval.telemetry import summarize, analyze

lab = Path.cwd()
if lab.name == 'notebooks': lab = lab.parent
if not (lab / 'bridge' / 'constructor.ts').is_file():
    raise RuntimeError('Откройте Notebook из каталога research/llm-evaluation или notebooks')
print('Python:', sys.version.split()[0])
print('Node:', subprocess.check_output(['node', '--version'], text=True).strip())
print('Рабочий каталог:', lab.resolve())
''')
md('''## 2. Датасет

По умолчанию выбран актуальный набор development. Фильтры применяются к исследовательским метаданным, но модель получает только разрешённый запрос, материалы и проверенное состояние. Файлы с критериями в этом Notebook не открываются.
''')
code('''dataset_name = 'development'  # development или lumen
filters = {}  # например {'kind': 'page', 'stage': 'fill', 'complexity': 'medium'}
dataset_path = (lab / 'datasets' / 'development' if dataset_name == 'development'
                else lab / 'tests' / 'fixtures' / 'lumen')
dataset = Dataset(dataset_path)
tasks = dataset.tasks(**filters)
print('Релиз:', dataset.release['release_id'], '; заданий:', len(tasks))
print('Типы:', dict(Counter(task['kind'] for task in tasks)))
print('Этапы:', dict(Counter(task['stage'] for task in tasks)))
pprint(tasks[:5])
''')
md('''## 3. Настройка локальных моделей

Добавляйте записи в `model_specs`. Адрес локального сервера берётся из переменной окружения, а не из сохраняемой конфигурации. Для штатного HTTP-маршрута sampling, reasoning, seed и лимит ответа не передаются: значения остаются запрошенными, но не объявляются применёнными. Данные inference-хоста заполняются отдельно от клиентской машины.
''')
code('''model_specs = [
    {'provider_id': 'fixture', 'adapter': 'fixture', 'model_id': 'fixture', 'engine': 'fixture',
     'weights_version': None, 'quantization': None, 'engine_version': None, 'context_window': None,
     'sampling': {}, 'max_output': None, 'reasoning': {}, 'seed_support': None},
    # Пример локального маршрута: задайте модель и переменную CONSTRUCTOR_LOCAL_ENDPOINT.
    # {'provider_id': 'local_one', 'adapter': 'constructor_http', 'model_id': '<идентификатор>',
    #  'engine': '<движок>', 'weights_version': None, 'quantization': None, 'engine_version': None,
    #  'context_window': None, 'sampling': {}, 'max_output': None, 'reasoning': {}, 'seed_support': None},
]
local_endpoint = os.environ.get('CONSTRUCTOR_LOCAL_ENDPOINT', '')
probe_servers = False  # явная проверка статуса; генерацию не выполняет
call_timeout_ms, run_timeout_ms = 120000, 300000
token_counters = {}  # provider_id -> функция (effective_messages, schema) с учётом chat template
warmup_residency = 'unknown'  # декларация исследователя: unknown, cold, warm или mixed
warmup_note = 'not_probed'    # сама лаборатория не выполняет скрытый прогрев
keep_alive_ms = None
model_records, providers, transports = {}, {}, {}
for spec in model_specs:
    key = spec['provider_id']
    model_records[key] = model_config('model_' + key, spec['model_id'], spec['engine'],
        weights_version=spec['weights_version'], quantization=spec['quantization'], engine_version=spec['engine_version'],
        context_window=spec['context_window'], sampling=spec['sampling'], max_output=spec['max_output'],
        reasoning=spec['reasoning'], seed_support=spec['seed_support'],
        effective_context=spec.get('effective_context'), effective_max_output=spec.get('effective_max_output'),
        capabilities=spec.get('capabilities'), weights_format=spec.get('weights_format'),
        parameter_count=spec.get('parameter_count'), accelerator=spec.get('accelerator'),
        placement=spec.get('placement'), parallelism=spec.get('parallelism'))
    route = 'local_engine' if spec['adapter'] == 'fixture' else 'constructor_http'
    transports[key] = transport_profile('transport_' + key, route, call_ms=call_timeout_ms, run_ms=run_timeout_ms,
                                         warmup_residency=warmup_residency, warmup_reason=warmup_note,
                                         keep_alive_ms=keep_alive_ms)
    if spec['adapter'] == 'fixture': providers[key] = FixtureProvider()
    elif spec['adapter'] == 'constructor_http' and local_endpoint:
        providers[key] = ConstructorHTTP(local_endpoint, spec['model_id'], timeout_ms=call_timeout_ms)
    else: print('Маршрут не настроен:', key)
host = hardware_profile('inference_host', 'inference_host')  # внесите реальные характеристики inference-хоста
client = hardware_profile('client_host', 'client')           # клиент и inference-хост могут различаться
if probe_servers:
    for key, provider in providers.items():
        call = {'v': '1.0', 'type': 'call', 'run_id': 'status-probe', 'call_id': 'status-' + key,
                'op': 'status', 'arguments': None, 'route': {'provider_id': key}}
        pprint(provider.call(call, {}, None))
print('Настроенные провайдеры:', list(providers))
''')
md('''## 4. Профиль промптов и предпросмотр

Для каждой роли задайте многострочную строку в тройных кавычках или оставьте `None`. Приоритет: retry, затем default, затем штатный текст. Доступны `{{base}}`, `{{request.prompt}}`, `{{request.audience}}`, `{{request.sources}}`. Подстановка однократная; произвольные выражения не исполняются.

Для позднего fill или повтора нужны сохранённые предыдущие ответы: без них нельзя точно предсказать зависимый промпт. Предпросмотр не вызывает модель.
''')
code('''outline_default_system = None
outline_default_user = None
outline_retry_system = None
outline_retry_user = None
fill_default_system = None
fill_default_user = None
fill_retry_system = None
fill_retry_user = None
profile_path = ''      # путь к сохранённой версии или пустая строка для штатной
save_profile_version = False
profile = load_profile(profile_path) if profile_path else {**DEFAULT, 'overrides': {}}
edited = False
for stage in ('outline', 'fill'):
    for attempt in ('default', 'retry'):
        for role in ('system', 'user'):
            value = globals()[f'{stage}_{attempt}_{role}']
            if value is not None:
                edited = True
                profile.setdefault('overrides', {}).setdefault(stage, {}).setdefault(attempt, {})[role] = value
if edited:
    profile.pop('sha256', None)
    if profile['id'] == 'constructor_default': profile['id'], profile['version'] = 'custom_prompt', 1
    elif profile_path: profile['version'] += 1
if save_profile_version:
    print('Сохранён профиль:', save_profile(lab / 'configs' / 'prompts', profile))
print('Профиль:', profile_ref(profile))

preview_task_id = ''  # пустая строка: первое выбранное задание
preview_target = None # например {'stage':'fill','section_index':0,'attempt':1}; для поздних этапов нужна history
preview_history_path = ''  # JSON-журнал предшествующего совместимого запуска
preview_saved_fill_path = ''  # JSON-журнал с сохранённым планом и префиксом для нового профиля
preview_saved_fill_index = 0
preview_task = next((task for task in tasks if not preview_task_id or task['ref']['id'] == preview_task_id), None)
preview_messages = []
if preview_task:
    preview_package = dataset.input(preview_task['set'], preview_task['ref'])
    if preview_saved_fill_path:
        saved_path = Path(preview_saved_fill_path)
        saved = read_journal(saved_path)[0] if saved_path.is_dir() else json.loads(saved_path.read_text(encoding='utf-8'))
        preview_package = saved_fill_package(preview_package, saved, preview_saved_fill_index)
    print('Запрос и материалы:'); pprint(preview_package)
    preview_start = make_start(preview_package, profile=profile)
    if preview_target is not None: preview_start['preview_target'] = preview_target
    if preview_history_path:
        if preview_target is None: raise ValueError('Для истории укажите preview_target')
        history_path = Path(preview_history_path)
        previous = read_journal(history_path)[0] if history_path.is_dir() else json.loads(history_path.read_text(encoding='utf-8'))
        previous_start = next(item for item in previous if item.get('type') == 'start')
        preview_start['routing'] = previous_start['routing']
        preview_start['history'] = preview_history(previous_start, previous, preview_target, profile)
    preview_messages = BridgeRunner().run(preview_start, profile=profile)
    preview_done = preview_messages[-1]
    if preview_done.get('preview'):
        base = preview_done['preview']['arguments']
        effective = preview_done['effective_preview']
        for role in ('system', 'user'):
            print('\\nИсходный', role, ':\\n', base[role], '\\nЭффективный', role, ':\\n', effective[role])
        print('Различия:'); pprint(compare(base, effective))
        print('Динамическая JSON Schema:'); pprint(base['format'])
    else: print('Предпросмотр недоступен:', preview_done.get('reason'))
''')
md('''## 5. Настройка эксперимента

E01 сравнивает сквозные запуски; E02 выбирает изолированные outline/fill; E03 позволяет отдельно указать конфигурации outline и fill. Один сохранённый эксперимент использует один профиль ядра; для другой группы запустите отдельный эксперимент.
''')
code('''experiment_kind = 'E01'  # E01, E02 или E03
selected_profile = 'document_staged'  # document_staged, fragment_direct, outline_only, fill_snapshot
repeats = 1
schedule_seed = 42
experiment_elapsed_limit_ms = None
max_trials = None
outline_provider = 'fixture'  # для E03
fill_provider = 'fixture'     # для E03

def task_profile(task):
    if task['stage'] == 'outline': return 'outline_only'
    if task['stage'] == 'fill': return 'fill_snapshot'
    return 'document_staged' if task['scope'] == 'document' else 'fragment_direct'

selected_tasks = [task for task in tasks if task_profile(task) == selected_profile]
if experiment_kind == 'E02' and selected_profile not in ('outline_only', 'fill_snapshot'):
    print('E02 требует выбрать outline_only или fill_snapshot.')
elif experiment_kind not in ('E01', 'E02', 'E03'):
    raise ValueError('На этом этапе поддерживаются только E01, E02 и E03')
print('Выбрано заданий для профиля:', len(selected_tasks))
''')
md('''## 6. Preflight

Расчёт включает штатные повторы Constructor. Точные сообщения будущего fill зависят от уже полученного плана и предыдущих ответов; фактический контекст нужно дополнительно проверить в inference-движке. Неподдерживаемые измерители не заменяются нулями.
''')
code('''arm_count = 1 if experiment_kind == 'E03' else len(model_specs)
print('Верхняя граница для всех заданий после фильтрации:')
pprint(preflight(tasks, arm_count, repeats))
print('План для выбранного профиля:')
pprint(preflight(selected_tasks, arm_count, repeats))
preflight_records = [('ModelConfig', value) for value in model_records.values()]
preflight_records += [('HardwareProfile', host), ('HardwareProfile', client)]
preflight_records += [('TransportProfile', value) for value in transports.values()] + [('PromptProfile', profile)]
registry(preflight_records)
print('Контракты конфигураций и выбранных генерационных входов проверены.')
print('Доступные измерители: время моста и данные провайдера; RAM и VRAM — неизвестны без host collector.')
print('Объявленные контекстные окна:', {k: v['context_window_tokens'] for k, v in model_records.items()})
print('Поддержка формата движком:', {k: v['capability_probe'] for k, v in transports.items()})
if preview_messages and preview_messages[-1].get('preview'):
    for key, model in model_records.items():
        check = check_context(preview_messages[-1]['preview'], preview_messages[-1]['effective_preview'],
                              model['context_window_tokens']['effective'], model['max_output_tokens']['effective'],
                              token_counters.get(key))
        print('Контекст первого доступного промпта', key, ':', check)
''')
md('''## 7. Выполнение

`run_mode='fixture'` выполняет один демонстрационный пример в временном каталоге. Для реальной модели необходимо выбрать `run_mode='real'`, настроить локальный маршрут и установить `confirm_real_run=True`. Для продолжения передайте путь `resume_experiment_path`. Выполнение последовательное; прерывание останавливает текущий запуск и сохраняет доступные события.
''')
code('''run_mode = 'fixture'  # fixture, real или disabled
confirm_real_run = False
resume_experiment_path = ''
retry_failed_assignments = False  # явный новый запуск завершённых с ошибкой заданий
retry_infrastructure_failures = False
experiments_dir = lab / 'artifacts' / 'generation'
experiment = None
run_dataset = dataset
run_tasks = selected_tasks
run_providers = providers
work_dir = None
if run_mode == 'fixture':
    if set(providers) != {'fixture'}: raise ValueError('Для fixture-демонстрации оставьте только fixture в model_specs')
    run_dataset = Dataset(lab / 'tests' / 'fixtures' / 'lumen')
    run_tasks = run_dataset.tasks(id='web_lumen_strict')
    work_dir = tempfile.TemporaryDirectory(prefix='constructor-lab-')
    experiments_dir = Path(work_dir.name)
    actual_profile = 'document_staged'
else:
    actual_profile = selected_profile

if run_mode in ('fixture', 'real'):
    if run_mode == 'real' and not confirm_real_run:
        print('Реальный запуск отключён: установите confirm_real_run=True после проверки preflight.')
    else:
        if experiment_kind == 'E02' and actual_profile not in ('outline_only', 'fill_snapshot'):
            raise ValueError('Для E02 выберите outline_only или fill_snapshot')
        if experiment_kind == 'E03' and actual_profile != 'document_staged':
            raise ValueError('E03 использует полный документ с профилем document_staged')
        if not run_tasks: raise ValueError('Нет заданий выбранного профиля')
        records = [('ModelConfig', v) for v in model_records.values()]
        records += [('HardwareProfile', host), ('HardwareProfile', client)]
        records += [('TransportProfile', v) for v in transports.values()] + [('PromptProfile', profile)]
        refs = registry(records)
        def ref(entity, item): return refs[(entity, item['id'], item['version'])]
        pairs = ({'mixed': (outline_provider, fill_provider)} if experiment_kind == 'E03'
                 else {'arm_' + key: (key, key) for key in model_records})
        arms = {}
        for arm_id, (out_key, fill_key) in pairs.items():
            if out_key not in run_providers or fill_key not in run_providers: raise ValueError('Провайдер не настроен')
            if transports[out_key]['route'] != transports[fill_key]['route']:
                raise ValueError('В одном arm выберите совместимый транспорт для обеих стадий')
            arms[arm_id] = {'outline': out_key, 'fill': fill_key,
                'stage_configuration_refs': {'outline': None if actual_profile == 'fill_snapshot' else ref('ModelConfig', model_records[out_key]),
                                             'fill': None if actual_profile == 'outline_only' else ref('ModelConfig', model_records[fill_key])},
                'hardware_ref': ref('HardwareProfile', host), 'client_hardware_ref': ref('HardwareProfile', client),
                'transport_ref': ref('TransportProfile', transports[fill_key]),
                'prompt_profile_ref': ref('PromptProfile', profile)}
        experiment = (Experiment(resume_experiment_path) if resume_experiment_path else
                      Experiment.create(experiments_dir, run_dataset, run_tasks, arms, repeats, schedule_seed, profile,
                                        configurations=records, experiment_kind=experiment_kind, experiment_profile=actual_profile,
                                        limits={'elapsed_ms': experiment_elapsed_limit_ms, 'trials': max_trials,
                                                'ram_bytes': None, 'vram_bytes': None}))
        def progress(assignment, run_id):
            done_count = sum(a['status'] == 'completed' for a in experiment.attempts())
            print('Задание', assignment['assignment_id'], assignment['task']['ref']['id'],
                  'arm', assignment['arm'], 'повтор', assignment['repeat'], 'run', run_id,
                  '; завершено', done_count, '/', len(experiment.plan['assignments']))
        def event(message):
            if message.get('event') == 'stage_start':
                print('  этап:', message['stage'], 'индекс:', message['section_index'], 'время, мс:', message['offset_ms'])
            if message.get('type') == 'done':
                current = Counter(item['status'] for item in experiment.attempts())
                print('  исход:', message['status'], 'причина:', message['reason'], 'время, мс:', message['elapsed_ms'],
                      '; завершено/ошибки/отменено:', current.get('completed', 0),
                      current.get('failed', 0) + current.get('infra', 0), current.get('cancelled', 0))
            if message.get('type') == 'experiment_stopped': print('Эксперимент остановлен:', message['reason'])
        results = experiment.run(run_dataset, run_providers, profile, progress, event,
                                 allow_real=(run_mode == 'real' and confirm_real_run), token_counters=token_counters,
                                 retry_failed=retry_failed_assignments, retry_infra=retry_infrastructure_failures)
        if run_mode == 'fixture' and any(item['status'] != 'completed' for item in results):
            raise AssertionError('Демонстрационный fixture-запуск не завершился')
        print('Сохранённый эксперимент:', experiment.path)
        pprint(results)
''')
md('''## 8. Просмотр результатов

Укажите фильтры по заданию, arm, повтору или статусу. Журнал содержит исходный запрос, намерение вызова и эффективный промпт, динамическую схему, ответы, снимки, ошибки и итоговый документ. Для отмены из другой ячейки или потока можно вызвать `experiment.cancel()`.
''')
code('''result_filter = {'task_id': '', 'arm': '', 'model': '', 'stage': '', 'status': '', 'error': '', 'repeat': None}
result_rows = []
if experiment:
    assignments = {a['assignment_id']: a for a in experiment.plan['assignments']}
    for attempt in experiment.attempts():
        assignment = assignments[attempt['assignment_id']]
        arm = experiment.plan['arms'][assignment['arm']]
        journal, _ = read_journal(experiment.path / 'runs' / attempt['run_id'])
        errors = summarize(journal)['errors']
        row = {**attempt, 'task_id': assignment['task']['ref']['id'], 'arm': assignment['arm'],
               'model': (arm['outline'], arm['fill']), 'stage': assignment['task']['stage'],
               'error': str(errors), 'repeat': assignment['repeat']}
        if all(not value or (value in row.get(key, ()) if key in ('model', 'error') else row.get(key) == value)
               for key, value in result_filter.items() if key != 'repeat') and (result_filter['repeat'] is None or row['repeat'] == result_filter['repeat']):
            result_rows.append(row)
    pprint(result_rows)
    inspect_run_id = result_rows[-1]['run_id'] if result_rows else ''
    if inspect_run_id:
        journal_dir = experiment.path / 'runs' / inspect_run_id
        messages, _ = read_journal(journal_dir)
        print('Записи запуска:', len(messages))
        for entry in messages:
            if entry.get('type') in ('start', 'provider_intent', 'wire_intent', 'result', 'done') or entry.get('event') in ('snapshot', 'model_result'):
                pprint(entry)
''')
md('''## 9. Эксплуатационный анализ

Таблицы и график отражают только технические наблюдения. При малой выборке p95 не является статистическим подтверждением различий; показатели качества и итоговое ранжирование здесь не рассчитываются.
''')
code('''if result_rows:
    durations = []
    journals = []
    counts = Counter(row['status'] for row in result_rows)
    for row in result_rows:
        journal, _ = read_journal(experiment.path / 'runs' / row['run_id'])
        journals.append(journal)
        elapsed = summarize(journal)['elapsed_ms']
        if elapsed is not None: durations.append(elapsed)
    print('Статусы и число наблюдений:', dict(counts), '; времена:', len(durations), '/', len(result_rows))
    pprint(analyze(journals))
    print('Доступные интервалы стадий и usage:')
    stage_observations = {'outline': [], 'fill': []}
    for journal in journals:
        summary = summarize(journal)
        pprint({'stage_total_ms': summary['stage_total_ms'], 'usage': summary['usage'],
                'server_elapsed_ms': summary['server_elapsed_ms']})
        for stage in stage_observations:
            value = summary['stage_total_ms'][stage]
            if value is not None: stage_observations[stage].append(value)
    if durations:
        ordered = sorted(durations)
        def percentile(q):
            pos = (len(ordered) - 1) * q
            lower = int(pos); upper = min(lower + 1, len(ordered) - 1)
            return ordered[lower] + (ordered[upper] - ordered[lower]) * (pos - lower)
        print('p50, p95 (мс):', percentile(.5), percentile(.95))
        plt.hist(durations, bins=min(10, len(durations)))
        plt.xlabel('Время запуска, мс'); plt.ylabel('Число запусков'); plt.show()
    available_stages = [stage for stage, values in stage_observations.items() if values]
    if available_stages:
        plt.bar(available_stages, [sum(stage_observations[s]) / len(stage_observations[s]) for s in available_stages])
        plt.ylabel('Среднее время стадии, мс')
        plt.title('Число наблюдений: ' + ', '.join(f'{s}={len(stage_observations[s])}' for s in available_stages))
        plt.show()
    plt.bar(list(counts), list(counts.values()))
    plt.ylabel('Число запусков'); plt.title('Технические исходы'); plt.show()
''')
md('''## 10. Экспорт и offline replay

Закрытый пакет содержит входы, журнал, конфигурации, снимки, модельные вызовы и документы. Перед передачей проверьте содержимое: ответы модели могут содержать конфиденциальную информацию. Второй Notebook может использовать manifest и записи без сервера генерации. Для offline replay требуется совместимая версия Constructor.
''')
code('''export_enabled = True  # в fixture-режиме пакет находится только во временном каталоге
export_path = ''       # для реального эксперимента укажите новый путь
close_unstarted_as_cancelled = False  # явно закрыть незапущенные назначения как отменённые
if experiment and export_enabled:
    if run_mode == 'real' and not export_path:
        print('Укажите export_path для экспорта реального эксперимента.')
    else:
        target = Path(export_path) if export_path else Path(work_dir.name) / 'bundle'
        frozen_arms = []
        for arm_id, arm in experiment.plan['arms'].items():
            frozen_arms.append({'arm_id': arm_id, **{key: arm[key] for key in ('stage_configuration_refs', 'hardware_ref',
                'client_hardware_ref', 'transport_ref', 'prompt_profile_ref')}})
        config = experiment_config(experiment, experiment_kind, frozen_arms, actual_profile)
        digest = export_experiment(experiment, run_dataset, target, config, close_unstarted=close_unstarted_as_cancelled)
        verified = verify_bundle(target)
        print('Пакет:', target, '\\nSHA-256 manifest:', digest, '\\nЗапусков:', len(verified['manifest']['terminal_runs']))
        replay_run = verified['manifest']['terminal_runs'][0]['run_id']
        if replay_run:
            replay_status = replay_bundle(target, replay_run)[-1]['status']
            print('Offline replay:', replay_status)
            if run_mode == 'fixture' and replay_status != 'completed': raise AssertionError('Ошибка fixture replay')
''')

notebook = {'cells': cells, 'metadata': {'kernelspec': {'display_name': 'Constructor LLM evaluation',
             'language': 'python', 'name': 'constructor-llm-eval'}, 'language_info': {'name': 'python', 'version': '3.14'}},
            'nbformat': 4, 'nbformat_minor': 5}
Path(__file__).with_name('01_generate.ipynb').write_text(json.dumps(notebook, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
