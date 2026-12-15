# Пилотный development-набор

Релиз `development_pilot_2026_v2` по схеме `1.0` содержит 24 задания из 12 независимых семейств синтетических материалов на русском языке. Адрес `example.org` используется для проверки ссылки. Результаты проверки каждого задания и перечень изменений приведены в [смысловом аудите](AUDIT.md).

`release.json` — машиночитаемый manifest: версии заданий, состав наборов и SHA-256 точных байтов всех 93 файлов релиза. В `generation/` находятся задания, источники, материалы, семейства и проверенные состояния; в `evaluation/` — критерии и оценочные связи. README и авторский скрипт не являются входом модели и не включены в manifest. Для режима ограниченного доступа передавать генератору только `Dataset.input()`, а не всю директорию релиза.

## Состав файлов

| Путь | Содержание |
| --- | --- |
| `release.json` | manifest и хеши всех перечисленных ниже файлов |
| `generation/websites/`, `generation/presentations/` | 12 + 12 версионированных заданий |
| `generation/sources/` | 15 текстовых источников и запись одного материала |
| `generation/assets/dialogue.svg` | синтетическая иллюстрация для fill |
| `generation/families/` | 12 семейств и их ссылки на варианты |
| `generation/verified_inputs/` | четыре фиксированных состояния fill |
| `evaluation/criteria/` | 24 индивидуальных набора критериев |
| `evaluation/families/` | 12 оценочных записей для связанных сценариев |
| `../history/development_pilot_2026/` | исходный релиз и его manifest для воспроизводимости прежней оценки |
| `../build_development.py`, `../storage_prefix.json` | авторский скрипт исходного релиза и зафиксированный префикс |
| `AUDIT.md` | реестр дефектов, результаты по 24 заданиям и сравнение критериев |
| `../../tests/development.test.ts` | проверки релиза, покрытия, пар и совместимости с ядром |

Полный пофайловый перечень и хеш каждого файла релиза находятся в `release.json`. Пустой префикс нужен для fill с индексом 0; `web_storage_fill` использует индекс 1 и непустую первую секцию, собранную `executeCommands` и проверяемую Framework. План каждого fill заморожен, указывает композицию из действительного каталога и связан с конкретной версией задания. Проверка автора записана в `review`; она не заменяет независимую рецензию перед заморозкой исследования.

## Матрица покрытия

`e2e/document/N` — полный документ из N частей; `e2e/section/1` — отдельная секция или слайд; `outline` — только план; `fill` — только указанная часть зафиксированного плана. Метки типов содержимого показывают требуемое или поддерживаемое наполнение, а не все слоты, которые может выбрать модель.

| Задание | Семейство | Этап / масштаб / count | Цель | Структура | Источник | Сложность | Наполнение |
| --- | --- | --- | --- | --- | --- | --- | --- |
| web_forum_cta | forum | e2e/section/1 | register | partial | complete | low | text, button |
| web_helpdesk_leads | helpdesk_audience | e2e/document/3 | inform | free | complete | low | text |
| web_helpdesk_staff | helpdesk_audience | e2e/document/3 | inform | free | complete | low | text |
| web_inventory_features | inventory_product | e2e/section/1 | showcase | strict | complete | low | text, cards |
| web_move_complete | portal_move | e2e/document/5 | internal_process | partial | complete | high | text, cards |
| web_move_conflict | portal_move | e2e/document/5 | internal_process | partial | conflicting | high | text, cards |
| web_return_free | equipment_return | e2e/document/3 | internal_process | free | complete | low | text |
| web_return_strict | equipment_return | e2e/document/3 | internal_process | strict | complete | low | text |
| web_shift_outline | shift_training | outline/document/3 | instruct | strict | complete | low | text, cards |
| web_storage_fill | storage_options | fill/document/2 | choose | strict | complete | medium | text, table |
| web_visitor_fill | visitor_instruction | fill/section/1 | instruct | strict | complete | low | text, cards |
| web_water_outline | water_analysis | outline/document/4 | inform | partial | complete | low | text, table |
| pres_forum_brief | forum | e2e/document/4 | inform | partial | complete | medium | text, cards |
| pres_inventory_pitch | inventory_product | e2e/document/4 | pitch | free | complete | medium | text |
| pres_monitoring_complete | monitoring_budget | e2e/document/6 | justify | partial | complete | high | text, metric |
| pres_monitoring_gap | monitoring_budget | e2e/document/6 | justify | partial | insufficient | high | text, metric |
| pres_quarter_clean | service_quarter | e2e/document/3 | report | partial | complete | medium | text, metric |
| pres_quarter_noise | service_quarter | e2e/document/3 | report | partial | excessive | medium | text, metric |
| pres_shift_slide | shift_training | e2e/section/1 | train | strict | complete | low | text, cards |
| pres_storage_outline | storage_options | outline/document/3 | justify | partial | complete | low | text, table |
| pres_visitor_outline | visitor_instruction | outline/document/3 | train | strict | complete | low | text, cards |
| pres_water_slide | water_analysis | e2e/section/1 | research_results | partial | complete | medium | text, table |
| pres_welcome_image_fill | welcome_media | fill/section/1 | inform | strict | complete | low | text, image |
| pres_welcome_quote_fill | welcome_media | fill/section/1 | inform | strict | complete | low | quote |

| Распределение | Сайты | Презентации |
| --- | ---: | ---: |
| e2e, полный документ | 6 | 6 |
| e2e, секция или слайд | 2 | 2 |
| outline | 2 | 2 |
| fill | 2 | 2 |
| low / medium / high | 9 / 1 / 2 | 5 / 5 / 2 |

Структура: strict 9, partial 11, free 4. Состояние данных: complete 21, insufficient 1, conflicting 1, excessive 1. Есть документ на пределе count каждого типа. Текст, карточки, показатели, таблица, кнопка, изображение и цитата представлены; gallery не представлена. У `medium` сочетаются явно запрошенное сопоставление, ограничения слотов, число частей или объём источника; вычисление признаков сложности и фактическую длину источников повторно проверяет мост. Для интерпретации уровней см. [спецификацию](../../docs/04_DATASET_SPECIFICATION.md).

## Семейства и связанные сценарии

Имена ниже соответствуют ID с префиксом `fam_`; все семейства относятся к development и независимы друг от друга.

| Семейство | Содержание | Связь и назначение |
| --- | --- | --- |
| equipment_return | возврат оборудования | `web_return_strict` / `web_return_free`: причинная пара, изменяется только заданность порядка секций |
| portal_move | перенос портала | `web_move_complete` / `web_move_conflict`: причинная пара, добавлено равноправное сообщение с другой датой |
| helpdesk_audience | заявки в поддержку | `web_helpdesk_staff` / `web_helpdesk_leads`: причинная пара, изменяется аудитория; поле и упоминание в запросе согласованно меняют один фактор |
| monitoring_budget | обоснование пилота мониторинга | `pres_monitoring_complete` / `pres_monitoring_gap`: причинная пара, удалена только строка бюджета |
| service_quarter | квартальный отчёт группы | `pres_quarter_clean` / `pres_quarter_noise`: причинная пара, добавлены нерелевантные заметки другого подразделения |
| forum | мероприятие и регистрация | сайт и презентация по одному источнику; различаются тип, масштаб, цель и аудитория, поэтому это покрытие, не чистая причинная пара |
| inventory_product | представление прототипа | сайт и презентация по одному источнику; многофакторное покрытие |
| shift_training | обучение передаче смены | план сайта и отдельный слайд; многофакторное покрытие |
| water_analysis | анализ показателей | план сайта и отдельный слайд; многофакторное покрытие |
| visitor_instruction | инструкция встречи посетителя | fill сайта и план презентации; многофакторное покрытие |
| storage_options | управленческое решение | fill сайта с префиксом и план презентации; многофакторное покрытие |
| welcome_media | вводное обучение наставников | два fill с разной композицией и содержанием, включая медиаматериал; многофакторное покрытие |

Связанные варианты не увеличивают число независимых наблюдений. Для пары аудиторий текст запроса отличается только указанием аудитории, поскольку штатный `contentPrompt` удаляет отдельную строку поля `audience` из модельного контекста. В наполнении отдельных частей полного документа исходный текст аудитории также может не передаваться: такую пару следует трактовать как проверку доступного маршрута Constructor, а не как гарантированный прямой контраст промптов каждой операции.

## Оценивание

Файл `evaluation/criteria/crit_<task-id>@2.json` задаёт требования, факты с версией и строкой источника, запреты, зависимости и альтернативы. Флаг `critical: true` блокирует зачёт при нарушении правила. Для действия кнопки задан `widget_href`, для слов цитаты и автора — `literal`. Факты с допустимыми перефразировками проверяются по смыслу. При отсутствии бюджета требуется отметить пробел. При конфликте нужно назвать обе даты, показать расхождение и необходимость уточнения.

| Этап каждого задания | Применимые метрики |
| --- | --- |
| e2e | `V_RAW`, `V_PARSED`, `T_STAGE` по операциям, `T_DOC`, `PLAN`, `REQ`, `FACT`, `CLAIM`, `Q_STRUCT`, `Q_COPY`, `S_FIRST`, `S_NORM`, `S_AUTO` |
| outline | `V_RAW`, `V_PARSED`, `T_STAGE`, `PLAN`, применимые `REQ` и `CLAIM`, `S_FIRST`, `S_NORM`, `S_AUTO`; итоговый документ и его текст не оцениваются |
| fill | `V_RAW`, `V_PARSED`, `T_STAGE`, `REQ`, `FACT`, `CLAIM`, применимая `Q_COPY`, `S_FIRST`, `S_NORM`, `S_AUTO`; оценивается только заполняемая часть, а не унаследованный префикс |

Доступность `V_RAW` зависит от транспорта; для цитаты оценка `Q_COPY` применяется лишь насколько смыслова для дословной цитаты. Время, ресурсы и стабильность (`L_*`, `N_CALL`, `TOK`, `RAM_PEAK`, `VRAM_PEAK`, `STAB` и другие) зависят от измерительного стенда и достаточного числа повторов. Полные определения и правила пропусков — в [паспортах метрик](../../docs/05_EVALUATION_METRICS.md).

## Проверка и воспроизводимость

Из `research/llm-evaluation`:

```powershell
npx tsx --test tests/development.test.ts
npm test
npm run typecheck
```

Тест development вызывает `Dataset.verify()` для активного и исходного релизов. Он проверяет версии и ссылки на строки фактов, хеши, лимиты, семейства, сложность и границу доступа генерации. Отдельные проверки охватывают распределение, контролируемые пары, сходство источников разных семейств и предел вызовов. Четыре состояния проходят `generateDraft` и исследовательский мост с вручную заданными ответами. Секция регистрации проходит построение плана и заполнение с реальной динамической схемой URL.

Смысловая проверка запроса, источников и критериев выполнена для всех 24 заданий. Оставшиеся вопросы о способах оценивания перечислены в [отчёте аудита](AUDIT.md). Перед подтверждающей серией применяется калибровка оценщиков из методологии.

## Стоимость и ограничения

Для e2e верхняя граница одного запуска равна `2 × (1 + count)` вызовов генерации; для изолированного outline или одного fill — 2. По текущему manifest получается **72 вызова на сайты + 80 на презентации = 152** на один проход одной конфигурации. Три повтора дают **456** на конфигурацию; при трёх конфигурациях — **1368**. Это верхняя граница со штатными повторами, без status, прогрева, Judge, E03 и отдельных диагностических экспериментов. Если выбранное исследование использует другое количество конфигураций, результат масштабируется пропорционально; фактическое число часто меньше.

Это development, а не замороженный контроль. Не покрыты gallery, длинные источники около границы окна, полный факторный дизайн, строгая/свободная структура на обоих масштабах, несколько независимых пар на каждый вид дефекта и проверенные полные планы для E06. При такой мощности результаты будут описательными; число независимых семейств равно 12, а не 24. Визуальную пригодность, телеметрию, производительность и пригодность конкретных моделей необходимо проверять отдельно на пилотном стенде.
