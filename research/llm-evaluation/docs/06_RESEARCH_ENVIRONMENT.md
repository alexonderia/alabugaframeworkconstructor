# Проект исследовательской среды

Расположение — `research/llm-evaluation/`. TypeScript-мост и JSON Schema реализованы в техническом фундаменте. Notebook 01 и Python-окружение реализованы. Ниже приведена логическая структура, включая проектируемые части Notebook 02. [Контракт реализации](07_PYTHON_RUNNER.md).

```text
research/llm-evaluation/
  docs/                           # текущая документация
  notebooks/
    01_generate.ipynb
    02_evaluate.ipynb              # проект
  pyproject.toml
  uv.lock
  llm_eval/
    dataset.py
    runner.py
    providers.py
    telemetry.py
    prompts.py
    artifacts.py
    evaluation.py                 # проект
    report.py                     # проект
  bridge/
    constructor.ts
  schemas/
    dataset.schema.json
    configurations.schema.json
    artifacts.schema.json
    bridge.schema.json
  datasets/
    development/
      sources/
      families/
      websites/
      presentations/
      verified_inputs/
    evaluation/                   # оценочные пакеты только для оценщика
  configs/
    experiments/
    models/
    hardware/
    rubrics/
    prompts/                     # сохранённые исследовательские профили промптов
    access.env.example
  tests/
    fixtures/
  artifacts/                      # рабочее хранилище вне Git
    generation/
    evaluation/
    reports/
```

Для закрытых данных пути `datasets/evaluation/` и `artifacts/` обозначают логические области, которые допускают отдельные корни. Генерирующий Notebook получает отдельный экспорт входной части релиза по allowlist. `datasets/control/` в рабочем дереве не требуется: входные пакеты контроля передаются участникам соответствующего эксперимента после заморозки, контрольные критерии — только оценщикам.

## Ответственность и зависимости

| Точка | Вход | Ответственность | Выход и независимость запуска |
| --- | --- | --- | --- |
| `01_generate.ipynb` | Конфигурации, generation bundle, выбранные модели, Node, локальный движок и доступные измерители | Просмотр и редактирование промптов генерации, preflight, лимиты времени и памяти, расписание, запуск, просмотр запросов и телеметрии | Замкнутый generation bundle с manifest и хешами. Запускается без judge и контрольных критериев |
| `02_evaluate.ipynb` | Завершённый generation bundle, criteria bundle, рубрика, пороги и при необходимости доступ к локальному Judge | Просмотр сохранённых промптов генерации, редактирование промптов judge, replay, смысловая оценка, согласование, статистика и отчёт | Отдельные `evaluation_id` и отчёты. Работает с файлом прежнего запуска, без подключения к inference-серверу генератора и без исполнения первого Notebook |
| `dataset.py` | Релизы и ссылки сущностей | Валидация схем, дедупликация ссылок, сборка видимого входа, preflight и расписание страт | `GenerationRequest`, `Material[]`, разрешённое verified state, рабочий manifest |
| `runner.py` | Manifest, адаптеры | Исполнение выбранного профиля и CLI/RPC транспорта с Node, статусы, timeout, политика оркестрации | Снимки и записи запусков |
| `providers.py` | Канонические вызовы и capabilities | Адаптеры локальных inference-серверов для генератора и Judge, обработка usage, finish reason и ошибок движка | Raw/parsed/usage либо структурированная ошибка. Каждый запрос логируется до отправки |
| `telemetry.py` | Scope, run/call IDs, часы и возможности хоста | Снимает метки времени клиента, принимает измерения движка и независимо собирает счётчики ОС и устройств | Наблюдаемые значения, выборки, provenance и причины отсутствия данных |
| `prompts.py` | Базовые сообщения, профиль, разрешённый контекст | Подстановка полей шаблона, построение предпросмотра и diff, проверка и хеширование профиля | Развёрнутые `system` и `user`, общая функция для обоих Notebook |
| `artifacts.py` | Trace и результаты | Типы сообщений, атомарное сохранение завершённых файлов, хеши, проверки целостности, чтение и verified replay | Генерации и оценки с независимыми версиями |
| `evaluation.py` | Артефакты и критерии | Детерминированные проверки, сбор blinded judge input, разбор, экспертное adjudication, применение рубрик и гейтов | Записи критериев, метрик и critical issues |
| `report.py` | Оценки и измерения | Сопоставление по assignment, веса, интервалы, разрезы по стендам, нагрузке и граница Парето | Таблицы, графики, сводные CSV/JSON и отчёт |

Python фиксируется версией и lock-файлом, используется локальное окружение и Jupyter kernel из него. На первом шаге достаточно библиотеки валидации JSON Schema, HTTP-клиента, табличного анализа и статистики. Node и npm используются из версии, заявленной в Constructor, с закреплённым npm lockfile. Версию инструментария мост записывает в manifest. Модульная логика вызывается Notebook и тестами одинаково. [Версии проекта](../../../package.json) · [Экспорты AI](../../../packages/ai/package.json).

## Просмотр и редактирование промптов в Notebook

В обоих Notebook предусмотреть редактируемую ячейку «Промпты» с многострочными значениями `system` и `user` и выбором профиля. Рядом вывести полный текст с переносами и отдельное сравнение с базовой версией. Правки хранятся в ячейке до сохранения версии. Для повторных запусков профиль можно загрузить из `configs/prompts/`.

| Notebook | Что можно редактировать | Что можно посмотреть |
| --- | --- | --- |
| `01_generate.ipynb` | `system` и `user` отдельно для `outline` и `fill`. Опциональные переопределения для повторной попытки каждой стадии | До запуска — штатные и развёрнутые сообщения и schema для выбранного задания, стадии и индекса секции. После — точные сообщения и schema любого вызова в журнале, включая исправления |
| `02_evaluate.ipynb` | `system` и `user` оценщика, опционально сообщения его технического повтора | До оценки — развёрнутый запрос judge по выбранному `blind_artifact_id`. После оценки — сохранённые сообщения judge и отдельно исходные промпты генерации из неизменяемого bundle |

- Единый `PromptProfile` содержит `id`, `version`, `target=generation/judge`, `base=constructor/rubric` соответственно и `overrides`. Ключ override — `outline`, `fill` или `judge` с вложенными `default` и `retry`. В каждом из них допустимы строки `system` и `user`. В роли действует точный приоритет `retry` при повторе, затем `default`, затем исходное сообщение. Отсутствие правок даёт профиль `constructor_default` или `judge_default`. Хеш вычисляется по каноническому JSON профиля.
- Строка override заменяет соответствующее сообщение. `{{base}}` вставляет текущее исходное сообщение для роли и попытки, поэтому возможны добавление инструкций и полная замена текста. Генерационные шаблоны также поддерживают `{{request.prompt}}`, `{{request.audience}}`, `{{request.sources}}` из видимого входа. У judge `{{judge_input}}` доступен в `user` и содержит только слепой пакет. Подстановки выполняются за один проход, неизвестные имена отклоняются при preflight. Например, `fill.default.system` может содержать `{{base}}` и следующей строкой «Формулируй каждую карточку как законченную мысль». Полная замена явно определяет, какой исходный контекст включить. Транспортная JSON Schema, слоты, проверки и лимиты ядра берутся из закреплённого кода.
- Предпросмотр использует тот же сборщик сообщений, что и запуск, и выполняется без запросов к API. Мост отлавливает первый вызов `generate` со служебным `status` и останавливает пробный запуск. Для предпросмотра конкретного fill подаётся уже полученный или проверенный план и префикс секций. Будущие fill и исправления зависят от ответов предыдущих вызовов. Их точные сообщения доступны после соответствующих событий или при offline replay уже сохранённой истории. Preview указывает происхождение плана и префикса.
- В `AIProvider.generate` варианты применяются к `system` и `user` после всех штатных преобразований, перед вызовом адаптера. Сохраняются исходные сообщения Constructor, вычисленные эффективные сообщения и при наличии фактический wire payload, поскольку провайдер может по-своему упаковать их. Для status поля промпта неприменимы. В judge преобразование выполняется после формирования слепого пакета. Модуль рендера получает только данные разрешённой области. При полной замене user-сообщения judge слепой пакет должен присутствовать через `{{judge_input}}` или `{{base}}`.
- Сохранение правки создаёт новую версию профиля для следующего запуска. Повторная оценка с изменённым промптом judge создаёт новый `evaluation_id` и использует прежний bundle. Replay сверяет базовые сообщения с выводом закреплённого ядра, воспроизводит те же подстановки и сверяет эффективные сообщения с журналом. Подробные запросы с закрытым текстом выводятся в авторизованной сессии Notebook, исходные экспортируемые Notebook сохраняются без таких outputs. [Оценивание и калибровка](05_EVALUATION_METRICS.md) · [Правила эксперимента](03_METHODOLOGY.md).

## Мост к Constructor

```mermaid
flowchart LR
    A["Notebook 01 / Python"] -->|"start, model result"| B["Node bridge / tsx"]
    B -->|"requestSchema, generateDraft"| C["AI и Framework из frozen checkout"]
    B -->|"status / generate / save events"| A
    A --> H["Локальный inference-сервер"]
    H --> D["Generation bundle"]
    I["Независимый сборщик на хосте"] --> D
    A --> D
    D --> E["Notebook 02 / Python"]
    F["Критерии и рубрики"] --> E
    E -->|"offline replay"| B
    E --> G["Оценки и отчёт"]
```

1. Одно дочернее Node-подключение на worker, JSON Lines UTF‑8 по stdin/stdout, логи в stderr. Версионированные сообщения `start,call,result,trace,done,error` с `run_id` и `call_id` там, где есть вызов. `start` содержит нормированный запрос, профиль, опциональный verified state. `call` содержит `status/generate`, phase, section_index, attempt и точные arguments. `result` содержит parsed payload или структурированную ошибку, ссылки на raw/usage. `trace` сохраняет клоны snapshots. `done` терминален. Python может применить дедлайн и передать отмену мосту, затем дать ограниченное время на сохранение частичного результата.
2. `generateDraft` вызывает исследовательский `AIProvider` с `contentOnly=true`, поэтому в мост попадают реальные system, user и schema **после** всех преобразований. Стадию и индекс определять по вызову ядра и stage/current события `save`. Attempt считать по паре стадии и индекса, status вести отдельно. Для `document_staged` сохранить принятый outline, затем вызвать ядро снова с этим `DraftResult` и нужным провайдером. Если план не принят, запуск завершается ошибкой этапа outline. Для `fill_snapshot` использовать проверенный план и `only`. Встроенные проверки текста остаются в ядре. Использовать observational callback `check`, который пишет скомпилированный снимок и возвращает пустой массив, без `services.fitSlide` в текстовом профиле.
3. Контракты, Zod refinements, палитры, слот-реестр, композиции, шаблоны и валидация извлекаются из замороженной версии Framework и Constructor. `catalog(kind)` и `slots(composition,kind)` экспортируют справочный снимок. Псевдослучайные ID шаблонного документа не участвуют в хеше справочника. `requestSchema` и валидаторы выполняются в Node. В manifest записать SHA‑256 архива Framework, lockfile, файлов сборки промптов и кода контрактов. Отдельный snapshot `system,user,format` у каждого вызова включает конкретный эффективный контекст. Python описывает исследовательские сущности и расширенные метрики. [Построение промптов](../../../packages/ai/src/generate.ts#L16) · [Слоты и команды](../../../packages/ai/src/commands.ts#L8) · [Проверка документа](../../../apps/editor/src/document-validation.ts#L32).
4. Для штатной опоры адаптер вызывает `/api/ai/generate`, сохраняет HTTP-конверт и доступную `telemetry`. Источник помечает `raw_availability=parsed_only`. `runtime.json` не используется как журнал. Когда нужны параметры или измерения вне штатного контракта, локальный адаптер обращается напрямую к движку через его фактический API. Ядро AI остаётся тем же. Профиль фиксирует отличия в schema enforcement, preflight, таймаутах, streaming, concurrency и доступных полях. Базовый профиль использует один активный запрос, без скрытых повторов. В первом контуре достаточно штатного адаптера, его расширенной регистрации ответов и фиктивного провайдера для тестов. Дополнительные движки подключаются через тот же интерфейс. Облачный адаптер является возможным расширением интерфейса и не входит в обязательную реализацию. [HTTP и телеметрия](../../../apps/ai-server/src/ai-server.ts#L80).
5. Replay использует тот же commit, lockfile и профиль промптов. Перед выдачей каждого сохранённого значения или исключения фиктивному `AIProvider` он сравнивает хеши исходных и эффективных сообщений и схемы. Для сравнения snapshots заменять только нестабильные UUID/время с сохранением связности ссылок. Хеши исходных данных вычисляются без такого преобразования. Первая политика прекращается при повторной попытке и годится для первичного успеха только если предыдущие ответы образуют полный совместимый путь. При попытке несовпадающего replay артефакт остаётся доступным, техническое переисполнение помечается как несовместимое. [Политики first/automatic](03_METHODOLOGY.md).
6. Граничные тесты сравнивают вывод моста и прямого `generateDraft` на одних fixtures. Нужны обе ветки count, staged/direct, invalid raw, retry, sourceId, удаление optional CTA и partial, неуспех последующего fill, смена модели на сохранённом плане и совпадение ранее использованных абзацев. Снимки промежуточного плана и compiled Section сравниваются до уровня полей. Тест с запрещённым критерием-маркером проверяет отсутствие любых оценочных ключей в сообщении `call`. [Существующие fixture-тесты](../../../tests/ai.test.ts) · [Проверки contentOnly](../../../tests/ai-content.test.ts) · [Имеющийся live-harness](../../../scripts/ai-live.mjs#L57).

## Профили моделей, оборудования и телеметрии

| Сущность | Обязательные характеристики | Проверка воспроизводимости |
| --- | --- | --- |
| `ModelConfig` | `id,version,model_id,family,weights_version,weights_digest,parameter_count,weights_format,quantization,engine,engine_version,context_window_tokens,sampling,seed_support,reasoning,max_output_tokens,accelerator,placement,parallelism,endpoint_ref,capabilities` | `quantization` хранит метод, уровень и происхождение весов. `placement` описывает число и ID GPU, разрешённый CPU offload и фактическое распределение слоёв или памяти, если движок его раскрывает. `accelerator` включает backend, параметры его ускорения и сборки. `parallelism` задаёт запросы, потоки CPU, batching/слоты движка. Контекст и предел ответа фиксируются как запрошенные и эффективные значения |
| `HardwareProfile` | `id,version,fingerprint,gpus[],cpu,ram_bytes,os,drivers,compute_runtime,background_policy,collector_version` | На GPU фиксировать модель, стабильный device ID, полную VRAM и доступную VRAM перед блоком при наличии замера. CPU содержит модель, число доступных физических и логических ядер. ОС, драйверы GPU и вычислительная среда содержат версии. Хеш профиля позволяет разделять результаты разных стендов |
| `TransportProfile` | `id,version,route,streaming,capability_probe,schema_mode,schema_keywords,timeouts,client_concurrency,warmup,cache_policy` | `route=constructor_http/local_engine`. Профиль фиксирует поддерживаемые параметры и доступные счётчики. `warmup` определяет резидентность cold/warm, keep-alive и идентификатор прогрева. Замеры допускают `unknown` с причиной |
| `TelemetrySample` | `run_id,call_id,stage,layer,metric_id,value,unit,status,reason,scope,device_id,relative_ms,clock_id,method,raw_ref` | `layer=client/engine/host`, `scope=request/process_tree/device/host`. Nullable поля сохраняют отсутствие конкретного измерения. Значение имеет один источник и единицу. Отметка `relative_ms` описывает время в шкале измерителя. Для событий на разных хостах сохранять способ корреляции и погрешность. Не вычислять разность часов разных хостов без общей шкалы |

`hardware_ref` в рукаве и записи запуска относится к inference-хосту, `client_hardware_ref` — к исследовательскому клиенту. У паспорта есть `role=client/inference_host`. В sample поле `hardware_ref` привязывает `engine/host` к фактическому inference-хосту, `client` — к клиенту. Для сопоставления часов используется `correlation={method,uncertainty_ms}` либо null. Совпадение физической машины указывается явно.

Архив хранит паспорт конфигурации и наблюдения по вызову отдельно. Запрошенные и раскрытые движком эффективные параметры сохраняются раздельно. Поля с неизвестным значением допускают `null` с причиной в `field_status`, обязательные характеристики идентичности стенда и весов для подтверждающей серии согласуются на пилоте. Для вариантов разных квантизаций нужен общий идентификатор исходных весов, а `weights_digest` идентифицирует конкретный локальный артефакт. Фактическую выгрузку/загрузку и выбранные GPU подтверждать через доступное состояние runtime. Неизвестное размещение или резидентность помечается в отчёте.

Сборщик измеряет CPU/GPU и RAM/VRAM независимо от адаптера, запускается до измерительного блока и завершает сбор после его терминального события. Он пишет baseline, scope, идентификаторы процессов/устройств, интервал и причины пропусков. Клиент пишет монотонные границы run, стадии и вызова, включая начало отправки и терминальные события. Движок добавляет собственные поля загрузки модели, prefill, decode, token usage и причины завершения, если их предоставляет. Клиентский TTFT разрешён только при наблюдении подтверждённого события вывода токена. Серверные timings сохраняются в исходном виде с нормализованной единицей. Отсутствующие показания не восстанавливаются по другим каналам. [Формулы и применимость](05_EVALUATION_METRICS.md).

## Контракт обмена

Формат — JSON manifest, JSONL для неизменяемого журнала, UTF‑8 файлы для первичных payload и больших снимков. Все перечисленные поля присутствуют в записи. Поля с `null` допускают неизвестное или неприменимое значение. Причину указывают в предусмотренных полях статуса. Поля идентификаторов стабильны внутри bundle. Timestamps — ISO 8601 UTC. Длительности целые миллисекунды. `blob_ref={path,sha256,media_type}`. Относительный путь должен разрешаться внутри bundle. Хеш — SHA‑256 байтов файла. Для хеша структурированного payload использовать зафиксированную канонизацию JSON с отсортированными ключами и UTF‑8, включая точное содержимое строк и последовательность массива.

| Запись | Ключевые поля и типы | Связь / условие |
| --- | --- | --- |
| `prompt_profiles.json` | Массив снимков `{id,version,target,base,overrides,sha256}` | Профиль фиксируется в собственном bundle генерации или оценки. `prompt_profile_ref` содержит `{id,version,sha256}`. Базовые версии привязаны к Constructor commit или rubric version соответственно |
| `experiment.json` | `experiment_id,experiment_kind(E01…E11),schema_version,dataset_release,dataset_hash,criteria_release_ref,rubric_version,mode(comparable/tuned),profile,task_refs[],arms[],schedule_seed,repeats,limits,artifact_format_version` | `arms[]` содержит `{arm_id,stage_configuration_refs,hardware_ref,transport_ref,prompt_profile_ref}`. Профиль по этапам позволяет назначать разные модели. `limits` фиксирует время и число проб, ограничения памяти при наличии. Ссылка на критерии не выдаёт контент |
| `configurations.json` | Снимки `ModelConfig[]`, `HardwareProfile[]`, `TransportProfile[]` с версиями и хешами | `configuration_ref`, `hardware_ref`, `transport_ref` разрешаются внутри bundle. Параметры фактического вызова хранятся отдельно |
| `environment.json` | `constructor_commit,dirty,framework_version,framework_digest,npm_lock_digest,node_version,npm_version,python_version,prompt_digest,contracts_digest,catalog_ref,capabilities[],platform,replay_version` | Требуется чистый commit или полностью зафиксированный diff в закрытом снимке. Ссылки на вычисляемые snapshot и версию моста |
| `manifest.json` | `bundle_id,schema_version,created_at,status(open/closed),files{path:sha256},experiment_ref,environment_ref,planned_assignments[],terminal_runs[]` | `assignment` — task/config/repeat с заданным планом. Закрывается после записи всех результатов либо явной терминальной причины незавершения |
| `runs.jsonl` | `run_id,assignment_id,task_ref,family_ref,dataset_release,source_refs[],material_refs[],criteria_ref,arm_id,profile,stage_configuration_refs,hardware_ref,transport_ref,prompt_profile_ref,repeat_index,sampling_seed\|null,residency_state,residency_before[],cache_state,started_at,elapsed_ms,queue_ms,stage_timings[],terminal_status,termination_reason\|null,parent_run_id\|null,request_ref,verified_input_ref\|null,trace_ref,first_ref\|null,final_ref\|null` | `stage_configuration_refs={outline,fill}` с null для неприменимой стадии. `residency_state=cold/warm/mixed/unknown` описывает профиль начальной резидентности. `residency_before` хранит состояние по каждой используемой модели. `stage_timings` хранит `{stage,section_index,start_ms,end_ms,status}`. Терминальные состояния `completed/failed/cancelled/infra` |
| `calls.jsonl` | `run_id,call_id,op(status/generate),stage(outline/fill/connection),section_index\|null,attempt,configuration_ref,model_id,engine,engine_version,weights_digest\|null,requested_parameters,effective_parameters,residency_state,request_ref,base_prompt_ref\|null,raw_response_ref\|null,parsed_ref\|null,wire_request_ref\|null,schema_ref\|null,raw_availability,http_status\|null,finish_reason\|null,error\|null,started_at,offset_ms,elapsed_ms,usage,engine_telemetry_ref\|null` | `error={category,message,retry_triggered,engine_code,evidence_ref}` либо null. `usage` содержит `input,output,cache_read,cache_write,reasoning,raw_ref,semantics_ref` с nullable значениями и статусами по каналам. У `generate` `base_prompt_ref` указывает на исходный `{system,user}`, а `request_ref` — на эффективный `{system,user,format}`. У `status` ссылки на промпты и схему имеют значение null |
| `trace.jsonl` | `run_id,event_index,call_id\|null,phase,section_index\|null,attempt\|null,snapshot_ref,issues[]` | Снимки принятого плана, результата `check` до ответа об ошибке, промежуточного/финального `DraftResult` и валидированного документа. План до нормализации и команды доступны в raw/snapshot или реконструируются закреплённым replay. Причина неполного состояния сохраняется явно |
| `telemetry.jsonl` | Записи `TelemetrySample`. Для ряда: `samples_ref`, `sample_interval_ms`, `baseline_ref`, `coverage` | Измеритель независим от генерации. `coverage` сообщает число измерений и пропусков. Для недоступного показателя статус `unsupported/not_applicable/missing` и причина. `value=null` сохраняет отсутствие поля |
| `workload_blocks.jsonl` | `block_id,arm_id,concurrency,trial_count,profile,residency_state,started_at,elapsed_ms,run_ids[],completed_count,success_count` | Только для нагрузочных блоков. `success_count` может быть null в bundle генерации, вычисляется из оценки по тем же run IDs |
| `evaluations.jsonl` | `evaluation_id,run_id,source_bundle_digest,criteria_ref,rubric_version,evaluation_method_version,snapshot_ref,blind_artifact_id,deterministic_results,judge_prompt_profile_refs[],judge_records[],expert_records[],decisions[],issues[],metrics[],evaluated_at` | Метрика `{id,value,status,reason,inputs[]}`, criterion decision хранит значение, метод и evidence. Issue содержит `issue_key,criterion_id,critical,evidence`. Попытка Judge сохраняет конфигурацию локального движка и стенд, версии rubric и промпта, `base_prompt_ref`, `request_ref`, фактический wire payload при наличии, raw ответ и собственные длительности/usage |
| `report_manifest.json` | `report_id,evaluation_id,aggregation_version,comparison_set,prompt_profile_refs[],judge_prompt_profile_refs[],statistical_seed,thresholds,weighting,excluded_assignments[],outputs[]` | Протокол получения таблиц и подтверждения гипотез. Каждое исключение с обеими ветками и причиной |

Raw сохранять до разбора и преобразования, редактировать только в отдельно отмеченных представлениях отчёта. Учётные данные и заголовки авторизации никогда не записывать. Создать run и запись намерения до вызова, завершение и хеши писать атомарным rename. После прерывания неизвестное получение ответа помечать как `unknown` в журнале вызова. Повтор получает новый `run_id` согласно протоколу. Готовые файлы закрытого bundle неизменяемы. Артефакты eval добавляются в отдельную область, отчёты строятся из выбранной версии оценки. [Воспроизводимость](03_METHODOLOGY.md) · [Формулы](05_EVALUATION_METRICS.md).

В `ModelCall` поля `raw_validation` и `parsed_validation` хранят статус, булево значение или null и причину. При `raw_availability=parsed_only` значение исходной проверки равно null. Hash структурированных полей вычисляется по RFC 8785, ссылки на файлы содержат SHA-256 точных байтов. Поля хранения и transport-сообщения версионируются независимо от продуктовых Zod-контрактов. [Схемы и правила сохранения](07_PYTHON_RUNNER.md).

## Git, доступ и последовательность реализации

В Git размещаются спецификация, код, фиктивные fixtures, схемы, шаблоны конфигураций, lock-файл, малый неперсональный development и шаблоны конфигураций моделей и стендов. Из Git исключаются секреты, `.env`, кеши, окружение, notebook outputs с данными, сырой trace, закрытый контроль, исходники внутренних материалов, оценки с приватными цитатами и большие бинарные результаты. Артефакты размещаются в утверждённом хранилище с разделением прав чтения. Генератор и Judge получают только разрешённые данные. Адреса локальных движков задаются настройками. При наличии аутентификации конфигурация содержит имена переменных, секреты берутся из окружения или принятого хранилища. Для воспроизводимости хранить служебные метаданные и ограничивать доступ к полным запросам и ответам.

Порядок реализации и статус. Шаги 1–3 описывают основу, соответствующую имеющимся схемам, мосту и Notebook 01. Шаги 4–5 расширены в [спецификации следующей итерации](10_NEXT_ITERATION_SPEC.md).

1. Закрепить один release схем и небольшой development bundle, автоматически проверить ссылки, размеры и источники.
2. Реализовать `constructor.ts` и фиктивный provider, выполнить parity, capture и replay. Убедиться, что в диффе приложения отсутствуют изменения.
3. Реализовать Python runner, проверки лимитов, журнал, базовый сбор времени и ошибок, первый Notebook. Начать с fixture-запусков без ключей. Проверить preview без сетевых вызовов, редактирование по стадиям и попыткам, сохранение точного текста и паритет исходного режима.
4. Написать технические проверки и вызовы оценщика, второй Notebook и тест независимой оценки с read-only generation bundle. Проверить, что правка промпта judge создаёт новую оценку на прежнем bundle. Проверить replay, отсутствие полномочий генерации, ошибки и корректность интервалов и вычисления эксплуатационных метрик на fixtures. Отдельно проверить отсутствие TTFT в штатном профиле, недоступность ресурсного счётчика, ошибки OOM и сохранение полного trace при прерывании.
5. Калибровать экспертов и локального Judge, проверить доступные счётчики на стенде, запустить пилот, заморозить конфигурации, датасет, статистику и контроль. [План эксперимента](03_METHODOLOGY.md).


## Фактическая база и границы расширения

`01_generate.ipynb` и сборщик Notebook существуют. Реализация генерации включает `dataset.py` для assembly входа, `configurations.py` и `prompts.py` для профилей, `experiment.py` для плана/журнала, `runner.py` и `providers.py` для транспорта, `telemetry.py` для сводок, `environment.py` для снимка окружения, `artifacts.py` и `export.py` для bundle и replay. Notebook 02, его оценочные модули, браузерный адаптер и оценочные вызовы Judge проектируются. В схемах есть `EvaluationArtifact` и `ReportManifest`, что даёт основу для обмена результатами. Тесты моста покрывают parity, изолированный fill, первичный/автоматический replay, ошибки, отмену и parsed_only. Python-тесты покрывают режимы и bundle. Они подтверждают область имеющейся реализации по исходникам тестов, измерение визуальных рубрик в их обязанности не входит. [Модули](../llm_eval) · [Notebook 01](../notebooks/01_generate.ipynb) · [Bridge tests](../tests/bridge.test.ts) · [Python lab tests](../tests/test_python_lab.py) · [Схемы артефактов](../schemas/artifacts.schema.json).

### Достаточность Generation Bundle

| Данные | Имеющийся источник | Что требуется |
| --- | --- | --- |
| Исходный, разобранный и итоговый план, история попыток | `ModelCall.raw_response_ref/parsed_ref/schema_ref`, журнал, `model_result`, принятый `DraftResult.outline` в snapshot/draft, `VerifiedState` из input. Raw может быть parsed_only | Привести к представлениям raw/parsed/accepted с ref и статусом доказательства, сохранить список кандидатов и ограничения выбора по позиции |
| Нормализация | Исходные вызовы, состояния, `compiled`, финальный снимок, ошибки; часть промежутка восстанавливается совместимым replay | Структурированное происхождение sourceId и замен, привязка к стадии/попытке; задним числом сохранять unknown для недоказуемых переходов |
| Композиции и идентификаторы | Outline и enum, `compiled` с section/widget ID, `document.json` с ID и optional `composition`. В `table` AI ID отличается от поля рендера | Карта индекс/outline/call/section/widget/slot, отдельно AI ID и canonical render composition, источник и уверенность сопоставления |
| Исходные материалы | request с эффективными sources, архивные Task, Source, Family, VerifiedInput и разрешённые материалы по версии из релиза | Для Judge иметь стабильные refs для цитирования и выровнять источник с эффективной отправленной выдержкой. Разметка закрыта от Notebook 01 |
| Изображения и ресурсы | `input.json.asset_refs` и копии только файлов перечисленных материалов по manifest. Документ содержит URI, но не универсальную карту всех байтов, внешних ссылок, CSS-фонов и шрифтов | Отдельный ресурсный индекс URI → blob/version/MIME/hash/load policy. Снимок доступных байтов и причины недоступности, без сетевого «дотягивания» из Notebook 02 |
| Версии Constructor и Framework | `environment.json`, source snapshot, lock digest, `framework_version/framework_digest` и каталог | Фактический архив Framework в bundle не гарантирован, снимок исходников ориентирован на ядро и не включает полную оболочку браузера. Нужны закрытый архив или доступное по digest хранилище и render build/identity |
| Offline-рендеринг и профиль B | Сохранённый AFDocument есть для тех запусков, где ядро его вернуло. Текстовый профиль не содержит историю проверки и коррекции B | Отдельный совместимый render profile, хеш браузера/оболочки и ресурсного набора. Для B дополнительно сигналы checkSection, версии fit, снимки до/после и связи с попытками |

[Экспорт снимков, источников и assets](../llm_eval/export.py#L149) · [отпечаток окружения](../llm_eval/environment.py#L37) · [снимки и compiled](../bridge/run.ts#L178) · [поля Environment](../bridge/core.ts). Старый bundle пригоден для технической и текстовой оценки при доступных refs. Для A он пригоден условно, когда точные версии renderer и нужные ресурсы разрешены и проверены. Рендер-пакет и lineage допускаются как отдельно закрытые производные артефакты. Исходный bundle и его манифест неизменяемы.

### Notebook 02

| Область | Независимый вход | Сохраняемый выход |
| --- | --- | --- |
| 1. Загрузка | Generation Bundle, внешние criteria refs | Индекс assignment/run и режим чтения |
| 2. Целостность | Manifest + файлы и refs | Вердикты schema/digest, совместимость и причины отсутствия |
| 3. Technical | Совместимый bundle, snapshots и вызовы; при необходимости отдельный offline replay | V_RAW, V_PARSED, T_STAGE, T_DOC и гейты. Replay на сохранённых ответах, только при совпадении ядра |
| 4. JSON | Разобранный артефакт и критерии | Метрики, селекторы, компонентные счётчики, повторы и evidence |
| 5. Информационная архитектура | Карта частей, источники, опубликованные рубрики | Карта смысловых наблюдений, применимость, оценки/запрос экспертной разметки |
| 6. Композиции | Enum, план, compiled и карта соответствия | COMP_COUNTS, COMPOSITION_DIVERSITY, вход COMP_FIT/COMP_FILL |
| 7. Text Judge | Замороженный blinded text pack и текстовый профиль | Сырые и разобранные оценки, abstain, ошибки |
| 8. Браузер | Проверенный AFDocument, ресурсы, RenderProfile | RenderArtifact, DOMSnapshot, снимки, ресурсные логи |
| 9. DOM | DOMSnapshot и при необходимости неизменяемые изображения | Объективные наблюдения, проверки допуска и классификация |
| 10. Просмотр | Снимки и lineage | Видимые слайды, секции, контактные листы и coverage |
| 11. Vision Judge | Независимый blinded image pack и профиль | Визуальные решения, evidence с координатами, ошибки |
| 12. Эксперты | Слепые input и назначение критериев | Независимые вердикты, согласование после закрытия первичных оценок |
| 13. Калибровка | CalibrationCase, экспертные и judge записи | Отчёт по рубрикам метода и допуск к сопровождению экспертов |
| 14. Дефекты | Наблюдения, provenance, профиль C при диагностике | DefectRecord, подтверждённость, последствия |
| 15. Сравнение | Замороженный набор оценок и исходных назначений | Парные разрезы, охват, неопределённость, гейты и статистика |
| 16. Экспорт | Выбранные версии оценок и артефактов | Закрытый Evaluation Bundle и ReportManifest, таблицы и ссылки |

Каждая область может стартовать с совместимых закрытых входов и повторно вычислять только собственный слой. Ошибка загрузки кадра блокирует зависящий от него результат с причиной. Техническая и семантическая оценки доступны без браузера и Vision; визуальные рубрики допускают эксперта. Генерация, профили моделей и телеметрия остаются в Notebook 01, для Notebook 02 разрешены только чтение результатов, воспроизведение на сохранённых входах и отдельные опциональные локальные оценщики.

### Модули и границы исполнения

- Переиспользовать `artifacts.py`, `export.py` и schemas для проверки исходных ссылок и replay. Для оценки расширить запись и проверку отдельного bundle. `prompts.py` переиспользовать на уровне валидации и развёртывания шаблонов. Роли оценщиков и профили версионируются отдельно.
- `evaluation.py` объединяет детерминированные правила, IA/композиционное представление, применимость, решения и гейты. `judges.py` содержит сборку слепых пакетов, общий адаптер локальных оценщиков с разными валидаторами ответов для текста и изображений, хранение ответов и adjudication. Транспорт текста переиспользовать при поддержке, схема мультимодальных сообщений требует отдельного входного адаптера. Общая логика калибровки работает на результатах обеих модальностей раздельно.
- `visual.py` управляет браузерным процессом и reader для DOM/artifacts, сохраняет связи снимков и назначение профиля. TypeScript-адаптер рендеринга в локальном Playwright worker использует редакторскую обёртку либо штатный standalone, browser DOM измеряется в этой же среде. Ни моста генерации, ни отдельных сервисов в браузерном процессе не требуется. Импортировать публичные валидаторы и каталог теми же версиями, а разбор trace и текстовый offline replay оставить существующему мосту.
- `report.py` считает семейные контрасты, калибровку и матрицы охвата, экспортирует ReportManifest. Классификация дефектов сначала является функциями обработки наблюдений в `evaluation.py`, а исходные evidence доступны в визуальном и текстовом слоях. Разделять файлы по сложившимся зависимостям, не по каждому ID метрики. Имена будущих файлов описывают распределение ответственности.

```mermaid
flowchart LR
  D["Задания и профили"] --> N1["Notebook 01"]
  N1 --> B["Мост Constructor"]
  B --> N1
  N1 --> G["Закрытый Generation Bundle"]
  G --> V["Notebook 02 · проверка"]
  V --> T["Технические и JSON-метрики"]
  V --> S["Слепой пакет Text Judge"]
  V --> P["Playwright и штатный Framework"]
  P --> O["DOM и скриншоты"]
  O --> R["DOM-метрики"]
  O --> I["Слепой пакет Vision и эксперта"]
  T --> E["Evaluation Bundle"]
  S --> E
  R --> E
  I --> E
  E --> A["Сравнение и ReportManifest"]
```

```mermaid
flowchart LR
  C["Калибровочные случаи"] --> X["Независимая экспертная разметка"]
  C --> T["Text Judge"]
  C --> V["Vision Judge"]
  T --> CT["Калибровка Text"]
  V --> CV["Калибровка Vision"]
  X --> CT
  X --> CV
  CT --> P["Версионированный EvaluationProfile"]
  CV --> P
  P --> N["Notebook 02"]
```

[Реализация следующей итерации](10_NEXT_ITERATION_SPEC.md) · [Режимы рендера](08_VISUAL_EVALUATION.md).
