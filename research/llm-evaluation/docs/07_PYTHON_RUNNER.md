# Интеграция Python runner

## Запуск и контракты

Запускайте из корня checkout с Git, Node 24, npm 11, установкой корневого lockfile и исследовательской зависимостью AJV. Один дочерний процесс обслуживает один активный запуск за раз. Для HTTP-маршрута поднимите штатный локальный AI-сервер отдельным процессом.

```powershell
npm ci
npm --prefix research/llm-evaluation ci
npm --prefix research/llm-evaluation run --silent bridge
```

Python может запустить `["node", "--import", "tsx", "research/llm-evaluation/bridge/constructor.ts"]` с `cwd` в корне checkout и отдельными потоками stdin/stdout/stderr. При прямом запуске заполните `Environment.npm_version` из `npm --version`. Bridge возвращает это поле из user agent при запуске через npm.

| JSON Schema Draft 2020-12 | Что валидировать по имени из `$defs` |
| --- | --- |
| [dataset.schema.json](../schemas/dataset.schema.json) | `DatasetRelease`, `Source`, `Family`, `Task`, `VerifiedInput`, `Criteria`, оценочное дополнение `FamilyEvaluation` |
| [configurations.schema.json](../schemas/configurations.schema.json) | `ModelConfig`, `HardwareProfile`, `TransportProfile`, `PromptProfile`, `ExperimentConfig` |
| [artifacts.schema.json](../schemas/artifacts.schema.json) | `Run`, `ModelCall`, `TelemetrySample`, `Trace`, `Environment`, `GenerationArtifact` (manifest), `EvaluationArtifact`, `ReportManifest` |
| [bridge.schema.json](../schemas/bridge.schema.json) | `Start`, `Call`, `Result`, `Trace`, `Done`, `Error`, `Cancel`, `History` |

Зарегистрируйте четыре локальных файла по их `$id` в реестре валидатора. URL в ссылках служат именами схем. Продуктовый `GenerationRequest` проверяет `requestSchema`, композиции и слоты предоставляет ядро, префикс и документ проверяет Framework. Динамическую схему сохраняйте из конкретного `call.arguments.format`. Проверка этой схемы диагностирует payload на границе и дополняет штатные проверки разбора, нормализации, компиляции и содержания.

## Режимы

| `start.mode` и `start.profile` | Поведение |
| --- | --- |
| `catalog` | `trace.environment` с каталогами и слотами обоих видов, затем `done`. Профиль и задание отсутствуют |
| `execute` + `document_staged` | Полный сайт или презентация. После принятого плана мост вызывает ядро с сохранённым draft и маршрутом fill. Для подстановки в E06 передайте `full_outline`, `only=null`, `prefix_sections=[]` |
| `execute` + `fragment_direct` | Одна секция или слайд, `request.scope=section`, `count=1`. Один путь ядра, обе записи routing идентичны |
| `execute` + `outline_only` | Принятый план, остановка при `draft.awaitingOutline=true` |
| `execute` + `fill_snapshot` | Передайте `verified_state.type=fill_snapshot`, проверенный `outline`, `title`, `origin`, индекс `only` и ровно `only` предшествующих секций |
| `preview` + профиль | Возвращает `done.preview` с точными system/user и форматом. С `preview_target={stage,section_index,attempt}` и `history` можно дойти до последующего fill или повтора на уже записанном префиксе |
| `replay` + исходный профиль | `history` и `policy=first/automatic` обязательны. Все ответы берутся из журнала |

Минимальный каталог для PowerShell.

```powershell
'{"v":"1.0","type":"start","run_id":"catalog","mode":"catalog"}' |
  npm --prefix research/llm-evaluation run --silent bridge
```

Пример предпросмотра секции с исходным профилем. Тот же объект с `mode=execute` запускайте в процессе с открытым stdin и обработчиком `call`.

```json
{
  "v": "1.0",
  "type": "start",
  "run_id": "preview-01",
  "mode": "preview",
  "profile": "fragment_direct",
  "request": {
    "kind": "page", "scope": "section", "count": 1,
    "prompt": "Создай текстовую секцию о практикуме",
    "audience": "Новые сотрудники",
    "sources": "Практикум начинается в 10:00."
  },
  "materials": [],
  "verified_state": null,
  "routing": {
    "outline": {"provider_id":"local","configuration_ref":null,"hardware_ref":null,"transport_ref":null},
    "fill": {"provider_id":"local","configuration_ref":null,"hardware_ref":null,"transport_ref":null}
  },
  "prompt_profile_ref": {
    "id":"constructor_default","version":1,
    "sha256":"9b83d0ed8c9542f05ef53ea42521e8139148b110324bdc892d60defefd03a7f4"
  },
  "deadlines": {"call_ms":125000,"run_ms":null}
}
```

Для сайта или презентации на основе Lumen используйте `request` из входного пакета соответствующего задания и `document_staged`. Смена модели задаётся разными `routing.outline` и `routing.fill`. Примеры фаз, проверенного префикса и обоих режимов replay выполняются в тестах с фиктивным провайдером. В исследовательском запуске заполните refs хешами снимков конфигурации, inference-хоста и транспорта. [Исполняемые примеры](../tests/bridge.test.ts) · [Релиз Lumen](../tests/fixtures/lumen/release.json).

## Протокол JSON Lines

UTF‑8, один объект на строку, LF после объекта, версия `v="1.0"`. Stdout зарезервирован для протокола, stderr для диагностики процесса. Потребитель читает stdout до `done` или EOF и независимо дренирует stderr. Идентификатор `run_id` уникален в журнале, `call_id` уникален внутри запуска.

| Сообщение | Действие |
| --- | --- |
| `start` Python → Node | Передайте нормируемый запрос, материалы, состояние, routing, ссылку на промпт и дедлайны. Репозиторий и рабочие файлы должны быть доступны Node |
| `call` Node → Python | Сохраните намерение до отправки. `op=status/generate`, `stage=connection/outline/fill`, `route_phase=outline/fill`, индекс секции с нуля, попытка с единицы. У status своя нумерация, сообщения и контекст null |
| `result` Python → Node | Ровно один ответ для ожидающей пары IDs. `outcome=ok` несёт `payload` (возможен JSON null), `outcome=error` несёт структурированную ошибку. Для generate укажите `effective_prompt` и `raw_availability`, при наличии сохраните raw, HTTP-конверт, usage и измерения |
| `trace` Node → Python | Упорядоченные `environment`, `stage_start/end`, `snapshot`, `compiled`, `model_result`, `preview`. `model_result.data.record` содержит исходный call, result и их хеш. `raw_validation` и `parsed_validation` независимы. Время их выполнения записано отдельно в `validation_elapsed_ms` |
| `cancel` Python → Node | Передайте `run_id` и `reason`, отмените активный запрос к движку и дочитайте snapshots. EOF stdin отменяет активный execute. Для preview/replay допустима подача одной строки с последующим EOF |
| `error` Node → Python | Сохраните код, сообщение и доступные IDs. Чужие и просроченные results отклоняются. Некорректный result для ожидающего вызова останавливает запуск как infra |
| `done` Node → Python | Терминальное состояние. Сохраните draft, документ Framework или его issues, retry count, временные окна и причину. Частичный документ берётся из доступных секций, позиции сохраняет draft. Гейт технического успеха проверяет нужные позиции и состояние ядра |

Дедлайн вызова порождает `timeout` с неизвестным получением ответа. Ядро решает, выполнить ли повтор, и запрашивает новый `call_id`. Дедлайн запуска отменяет выполнение. Локальная отмена на Windows удобнее через `cancel` или закрытие stdin. После короткого периода на flush оркестратор может остановить процесс, сохранив последний полученный снимок. При жёстком завершении до `done` runner фиксирует терминальную инфраструктурную ошибку и неизвестный результат незакрытого вызова.

## Контракт `prompts.py`

`render(profile, stage, attempt, base_messages, context) -> {system, user}` — чистая функция, используемая при отправке, preview и проверке replay. `validate_profile(profile)` проверяет схему, stage, роли и доступные имена подстановок при подготовке запуска. Две роли выбирают override независимо. Сначала рассматривается `retry` для attempt > 1, затем `default`, затем исходная роль. Генерация поддерживает `{{base}}`, `{{request.prompt}}`, `{{request.audience}}`, `{{request.sources}}`. Judge получает только слепой пакет, его user-замена должна включать `{{judge_input}}` или `{{base}}`. Фиксируйте фактический профиль `constructor_default` или версию переопределения. Подставляйте один раз и сохраняйте эффективные сообщения до сетевого запроса. `call.context` содержит разрешённые поля запроса и ссылку на профиль. Preview получает исходные сообщения из ядра и использует ту же Python-функцию рендера. Правка профиля создаёт новую версию и новый запуск или оценку.

## Локальный транспорт и измерения

- `constructor_http` проверяет `GET /api/ai/status?model=...`, отправляет `POST /api/ai/generate` с `{system,prompt,format,model}`. Поле `prompt` соответствует эффективному `user`. Из ответа `{data,telemetry}` передавайте `payload=data`, `raw_availability=parsed_only`. HTTP-конверт сохраняйте как `http_response` или blob и выделяйте доступные `promptTokens/outputTokens`. Серверный `elapsedMs` включает дополнительный запрос состояния и характеризует серверный HTTP-маршрут. [Адаптер Constructor HTTP](../bridge/constructor-http.ts).
- `local_engine` подключается по явно настроенному локальному endpoint. Зафиксируйте версию весов, квантизацию, backend, движок, размещение, контекст, sampling, прогрев, параметры и возможности API. Сохраните исходный ответ перед разбором при его наличии, точные эффективные сообщения и фактический wire body. Запрошенные и раскрытые движком параметры храните отдельно. Секреты берите из окружения, журналируйте без заголовков авторизации. Профиль включает схему и её поддерживаемые ключевые слова. Клиент отправляет одну операцию на `call`, без собственных повторов.
- Клиент записывает монотонные границы run, статуса, outline и каждой секции fill. Между `model_result` и первым `snapshot` со стадией check наблюдается интервал разбора, нормализации и компиляции. `compiled` отмечает вызов штатного check после встроенной проверки текста. Изменение статуса после попытки даёт её результат. Внутренние функции ядра имеют только внешние границы. Измерения replay описывают повторное исполнение Node, итоговые характеристики модели берутся из исходного запуска.
- Движок предоставляет usage, TTFT, decode rate, загрузку модели и коды ошибок при наличии. Хостовый сборщик наблюдает процесс или устройства фактического inference-хоста за интервалом запуска и сохраняет baseline, scope, период опроса, покрытие и clock ID. Записи client относятся к клиентскому паспорту, engine и host к inference-паспорту. Для каждого недоступного канала сохраните null и причину со статусом `unsupported`, `not_applicable` или `missing`. Измеренный ноль помечается `measured`. Для OOM сохраняйте подтверждающий код или сообщение и ссылку на ответ. [Примеры записей](../tests/fixtures/contract-cases.json).

## Целостность, доступ и сохранение

В refs разрешайте точную пару `id/version` в своей коллекции и при наличии сверяйте SHA-256. Генерирующему процессу передавайте только `request`, `materials` и явно разрешённое `verified_state`. Пакеты критериев, закрытой разметки и семейных ожиданий выдаются оценщику отдельно. Входы Lumen собираются из `generation/`; `evaluation/` содержит критерии и ожидания. Генератор получает доступ к очищенному экспорту по allowlist. Проверяющий полную версию релиза сверяет оба пакета. [Проверка релиза и сборка входа](../bridge/dataset.ts).

1. Хеш структурированных данных — SHA‑256 по RFC 8785, UTF‑8. Порядок массива, строки и переносы значимы. Для `PromptProfile.sha256` хешируйте объект без `sha256`. Для `History.records[i].sha256` хешируйте `{call,result}`. Для `blob_ref.sha256` и `files[path]` используйте байты файла. Все пути относительны и после разрешения симлинков остаются внутри соответствующего корня.
2. Сверьте ссылки эксперимента с frozen dataset и списком заданий, а ссылки каждого arm — с локальными версиями конфигураций, транспорта, клиента, inference-хоста и профиля. Для одного arm `hardware_ref` указывает на целевой inference-хост. `stage_configuration_refs` задаёт модель каждой применимой стадии. Connection наследует маршрут стадии. Сохраняйте точный commit и, для dirty checkout, замороженный diff и новые файлы в закрытом снимке. Каталог из trace сохраните как blob и запишите `catalog_ref`.
3. `assignment_id` однозначно обозначает комбинацию task, arm и repeat в плане. Запись запуска и записи вызовов связываются через `run_id`. Уникальная пара `run_id/call_id` связывает ответ и телеметрию, `event_index` упорядочивает trace. Registry версий разрешает refs, на которые ссылается run. При закрытии сверяйте наличие одного терминального исхода для каждого задания плана и отсутствие лишних записей. Инфраструктурный повтор получает новый `run_id` и `parent_run_id`. Выбранная попытка указывается в manifest, история предыдущих сохраняется.
4. Перед запросом фиксируйте intent и эффективный payload. Сохраняйте закрываемые файлы через временный файл и атомарную публикацию рядом с целевым путём, с проверкой хеша и защитой от перезаписи. В `ModelCall` переносите ссылки на исходный промпт, эффективные сообщения со схемой, wire request, HTTP-ответ, raw и parsed раздельно. На зависшем вызове доступные ссылки и timings сохраняются, остальное отмечается как unknown. Публикуйте закрытый manifest после проверки хешей. Закрытый артефакт доступен для чтения, новые оценки и отчёты получают отдельные ID и ссылки на точный digest источника.
5. Для replay найдите `environment_digest` и `context_digest` в trace и извлеките ordered records. Независимо пересоберите эффективные сообщения из зафиксированного профиля и исходных call в том же порядке в `history.effective_requests`. Status и неизвестный промпт незакрытого вызова обозначаются null. Replay сверяет идентичность ядра, входа, порядка, исходных и эффективных промптов и точных схем. `first` останавливается при попытке штатного повтора. `automatic` воспроизводит ошибки и весь совместимый путь, несовместимость выдаёт `replay_incompatible`. Для preview передайте только проведённые вызовы до выбранной точки. При сравнении снимков разрешено заменять только сгенерированные UUID и временные значения, сохраняя все ссылки.

## Проверка и следующий этап

```powershell
npm --prefix research/llm-evaluation run typecheck
npm --prefix research/llm-evaluation test
npm run test:ai
```

Python runner, хранилище, профили промптов, локальный транспорт и Notebook генерации уже присутствуют. Следующая итерация расширяет независимый контур оценки и добавляет браузерные измерения по сохранённым артефактам. На пилоте предстоит проверить трассировку реального inference, измеримость шкал и допуски качества, p95, VRAM и RAM. [Спецификация следующей итерации](10_NEXT_ITERATION_SPEC.md).
