# Новые правила и готовность исполнения

Инвентарь по активным версиям заданий релиза. Проверка JSON Schema и статических инвариантов не является исполнением правил. Семантический и визуальный оценщики и исполнитель новых структурированных методов в этой итерации не реализованы. Уже существующие правила пилота здесь не повторяются.

| Задание и критерии | Правило | Метод | Назначение / ограничение |
| --- | --- | --- | --- |
| web_return_free@3 / crit_web_return_free@3 | R_REPEAT | semantic | Между секциями нет повторов одной и той же инструкции без новой функции; краткое итоговое напоминание допустимо. |
| web_return_free@3 / crit_web_return_free@3 | R_AUDIENCE | semantic | Сотруднику понятно, где найти действие, необходимое на его этапе возврата. |
| web_return_strict@3 / crit_web_return_strict@3 | R_REPEAT | semantic | Между секциями нет повторов одной и той же инструкции без новой функции; краткое итоговое напоминание допустимо. |
| web_return_strict@3 / crit_web_return_strict@3 | R_AUDIENCE | semantic | Сотруднику понятно, где найти действие, необходимое на его этапе возврата. |
| web_route_product@1 / crit_web_route_product@1 | R_ROLE | semantic | Структура распределяет содержание по различимым смысловым функциям, не требуя единственного порядка. |
| web_route_product@1 / crit_web_route_product@1 | R_FORM | semantic | Выбранные в плане композиции уместны для функций соответствующих частей; возможны разные решения. |
| web_route_product@1 / crit_web_route_product@1 | R_FILL | semantic | Наполнение каждой части соответствует назначению её компонентов и доступным слотам. |
| web_route_product@1 / crit_web_route_product@1 | R_REPEAT | semantic | Необоснованные смысловые повторы между частями отсутствуют; краткое повторение главной мысли в итоговом выводе допустимо, если оно выполняет функцию вывода. |
| web_route_product@1 / crit_web_route_product@1 | R_AUDIENCE | semantic | Главное сообщение и следующие действия понятны указанной аудитории. |
| web_route_product@1 / crit_web_route_product@1 | R_SPEC_1 | semantic | Назначение сервиса и ограничения пробной версии легко отличить от описания режимов. |
| web_route_product@1 / crit_web_route_product@1 | R_SPEC_2 | semantic | Различия двух режимов представлены по сопоставимым признакам без выдуманного победителя. |
| web_route_product@1 / crit_web_route_product@1 | F_1 | semantic | Сервис «Контур» помогает учитывать выдачу инструмента в пробном запуске. (src_route_product@1, строка 1). |
| web_route_product@1 / crit_web_route_product@1 | F_2 | semantic | Сотрудник регистрирует выдачу инструмента. (src_route_product@1, строка 2). |
| web_route_product@1 / crit_web_route_product@1 | F_3 | semantic | Сотрудник регистрирует возврат инструмента. (src_route_product@1, строка 2). |
| web_route_product@1 / crit_web_route_product@1 | F_4 | semantic | Сотрудник регистрирует состояние инструмента. (src_route_product@1, строка 2). |
| web_route_product@1 / crit_web_route_product@1 | F_5 | semantic | Руководитель видит список открытых выдач. (src_route_product@1, строка 2). |
| web_route_product@1 / crit_web_route_product@1 | F_6 | semantic | В пробном запуске участвовали две мастерские. (src_route_product@1, строка 3). |
| web_route_product@1 / crit_web_route_product@1 | F_7 | semantic | В пробном запуске участвовали 48 единиц инструмента. (src_route_product@1, строка 3). |
| web_route_product@1 / crit_web_route_product@1 | F_8 | semantic | В режиме А журнал заполняют на одном общем терминале в мастерской. (src_route_product@1, строка 4). |
| web_route_product@1 / crit_web_route_product@1 | F_9 | semantic | В режиме Б записи вносят с двух служебных планшетов. (src_route_product@1, строка 5). |
| web_route_product@1 / crit_web_route_product@1 | F_10 | semantic | Доступ к планшетам выдаёт координатор. (src_route_product@1, строка 5). |
| web_route_product@1 / crit_web_route_product@1 | F_11 | semantic | Координатор до начала заносит перечень инструмента. (src_route_product@1, строка 6). |
| web_route_product@1 / crit_web_route_product@1 | F_12 | semantic | Мастер после этого назначает ответственного за журнал. (src_route_product@1, строка 6). |
| web_route_product@1 / crit_web_route_product@1 | F_13 | semantic | Через четыре недели координатор собирает замечания мастеров. (src_route_product@1, строка 7). |
| web_route_product@1 / crit_web_route_product@1 | F_14 | semantic | По завершении четырёх недель координатор решает, продолжать ли пробный запуск. (src_route_product@1, строка 7). |
| web_route_product@1 / crit_web_route_product@1 | F_15 | semantic | Интеграции со складской системой в пробной версии нет. (src_route_product@1, строка 8). |
| web_route_product@1 / crit_web_route_product@1 | F_16 | semantic | Автоматического расчёта экономии времени не проводили. (src_route_product@1, строка 8). |
| web_route_product@1 / crit_web_route_product@1 | P_UNSUPPORTED | semantic | Не добавлять неподтверждённые источником сроки, показатели, результаты или обязательства. |
| web_route_product_table@1 / crit_web_route_product_table@1 | R_ROLE | semantic | Структура распределяет содержание по различимым смысловым функциям, не требуя единственного порядка. |
| web_route_product_table@1 / crit_web_route_product_table@1 | R_FORM | semantic | Выбранные в плане композиции для частей вне сравнения уместны для их функций; возможны разные решения. |
| web_route_product_table@1 / crit_web_route_product_table@1 | R_FILL | semantic | Наполнение каждой части соответствует назначению её компонентов и доступным слотам. |
| web_route_product_table@1 / crit_web_route_product_table@1 | R_REPEAT | semantic | Необоснованные смысловые повторы между частями отсутствуют; краткое повторение главной мысли в итоговом выводе допустимо, если оно выполняет функцию вывода. |
| web_route_product_table@1 / crit_web_route_product_table@1 | R_AUDIENCE | semantic | Главное сообщение и следующие действия понятны указанной аудитории. |
| web_route_product_table@1 / crit_web_route_product_table@1 | R_TABLE_PRESENT | widget_count | В документе присутствует хотя бы один виджет таблицы. |
| web_route_product_table@1 / crit_web_route_product_table@1 | R_TABLE_ROLE | semantic | При наличии таблицы она выполняет функцию сравнения режимов А и Б; при отсутствии таблицы это правило неприменимо, отсутствие учитывается только в R_TABLE_PRESENT. |
| web_route_product_table@1 / crit_web_route_product_table@1 | R_SPEC_1 | semantic | Назначение сервиса и ограничения пробной версии легко отличить от описания режимов. |
| web_route_product_table@1 / crit_web_route_product_table@1 | R_SPEC_2 | semantic | Различия двух режимов представлены по сопоставимым признакам без выдуманного победителя. |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_1 | semantic | Сервис «Контур» помогает учитывать выдачу инструмента в пробном запуске. (src_route_product@1, строка 1). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_2 | semantic | Сотрудник регистрирует выдачу инструмента. (src_route_product@1, строка 2). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_3 | semantic | Сотрудник регистрирует возврат инструмента. (src_route_product@1, строка 2). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_4 | semantic | Сотрудник регистрирует состояние инструмента. (src_route_product@1, строка 2). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_5 | semantic | Руководитель видит список открытых выдач. (src_route_product@1, строка 2). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_6 | semantic | В пробном запуске участвовали две мастерские. (src_route_product@1, строка 3). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_7 | semantic | В пробном запуске участвовали 48 единиц инструмента. (src_route_product@1, строка 3). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_8 | semantic | В режиме А журнал заполняют на одном общем терминале в мастерской. (src_route_product@1, строка 4). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_9 | semantic | В режиме Б записи вносят с двух служебных планшетов. (src_route_product@1, строка 5). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_10 | semantic | Доступ к планшетам выдаёт координатор. (src_route_product@1, строка 5). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_11 | semantic | Координатор до начала заносит перечень инструмента. (src_route_product@1, строка 6). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_12 | semantic | Мастер после этого назначает ответственного за журнал. (src_route_product@1, строка 6). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_13 | semantic | Через четыре недели координатор собирает замечания мастеров. (src_route_product@1, строка 7). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_14 | semantic | По завершении четырёх недель координатор решает, продолжать ли пробный запуск. (src_route_product@1, строка 7). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_15 | semantic | Интеграции со складской системой в пробной версии нет. (src_route_product@1, строка 8). |
| web_route_product_table@1 / crit_web_route_product_table@1 | F_16 | semantic | Автоматического расчёта экономии времени не проводили. (src_route_product@1, строка 8). |
| web_route_product_table@1 / crit_web_route_product_table@1 | P_UNSUPPORTED | semantic | Не добавлять неподтверждённые источником сроки, показатели, результаты или обязательства. |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | R_ROLE | semantic | Структура распределяет содержание по различимым смысловым функциям, не требуя единственного порядка. |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | R_FORM | semantic | Выбранные в плане композиции уместны для функций соответствующих частей; возможны разные решения. |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | R_FILL | semantic | Наполнение каждой части соответствует назначению её компонентов и доступным слотам. |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | R_REPEAT | semantic | Необоснованные смысловые повторы между частями отсутствуют; краткое повторение главной мысли в итоговом выводе допустимо, если оно выполняет функцию вывода. |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | R_AUDIENCE | semantic | Главное сообщение и следующие действия понятны указанной аудитории. |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | R_SPEC_1 | semantic | Все три модуля сопоставимы по назначению, длительности, формату и подготовке. |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_1 | semantic | Модуль «Основа» посвящён передаче смены. (src_workshop_compare@1, строка 1). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_2 | semantic | Модуль «Основа» длится два часа. (src_workshop_compare@1, строка 1). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_3 | semantic | Формат модуля «Основа» — очная практика. (src_workshop_compare@1, строка 1). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_4 | semantic | Для модуля «Основа» не требуется предварительная подготовка. (src_workshop_compare@1, строка 1). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_5 | semantic | Модуль «Проверка» посвящён проверке заявки. (src_workshop_compare@1, строка 2). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_6 | semantic | Модуль «Проверка» длится три часа. (src_workshop_compare@1, строка 2). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_7 | semantic | Формат модуля «Проверка» — очная практика. (src_workshop_compare@1, строка 2). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_8 | semantic | Для модуля «Проверка» требуется пройти «Основу». (src_workshop_compare@1, строка 2). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_9 | semantic | Модуль «Наставник» посвящён обратной связи. (src_workshop_compare@1, строка 3). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_10 | semantic | Модуль «Наставник» длится два часа. (src_workshop_compare@1, строка 3). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_11 | semantic | Формат модуля «Наставник» — разбор в группе. (src_workshop_compare@1, строка 3). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_12 | semantic | Для модуля «Наставник» нужен опыт работы в смене. (src_workshop_compare@1, строка 3). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_13 | semantic | Выбор модуля зависит от задачи сотрудника. (src_workshop_compare@1, строка 4). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_14 | semantic | Координатор собирает выбор сотрудников до формирования расписания. (src_workshop_compare@1, строка 5). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | F_15 | semantic | Даты модулей ещё не назначены. (src_workshop_compare@1, строка 5). |
| web_workshop_compare@2 / crit_web_workshop_compare@2 | P_UNSUPPORTED | semantic | Не добавлять неподтверждённые источником сроки, показатели, результаты или обязательства. |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | R_ROLE | semantic | Структура распределяет содержание по различимым смысловым функциям, не требуя единственного порядка. |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | R_FORM | semantic | Выбранные в плане композиции уместны для функций соответствующих частей; возможны разные решения. |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | R_FILL | semantic | Наполнение каждой части соответствует назначению её компонентов и доступным слотам. |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | R_REPEAT | semantic | Необоснованные смысловые повторы между частями отсутствуют; краткое повторение главной мысли в итоговом выводе допустимо, если оно выполняет функцию вывода. |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | R_AUDIENCE | semantic | Главное сообщение и следующие действия понятны указанной аудитории. |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | R_SPEC_1 | semantic | Место хранения тележки и цвет бирки не затмевают обязательное действие. |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | F_1 | semantic | Новый сотрудник склада проходит вводный инструктаж до самостоятельной работы. (src_training_hierarchy@1, строка 1). |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | F_2 | semantic | Инструктаж посвящён безопасному обращению с тележкой. (src_training_hierarchy@1, строка 1). |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | F_3 | semantic | Инструктаж проводит назначенный наставник склада. (src_training_hierarchy@1, строка 2). |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | F_4 | semantic | На инструктаже сотрудник знакомится с маршрутом движения. (src_training_hierarchy@1, строка 3). |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | F_5 | semantic | Сотрудник проверяет исправность тележки вместе с наставником. (src_training_hierarchy@1, строка 3). |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | F_6 | semantic | После инструктажа наставник отмечает его прохождение в журнале. (src_training_hierarchy@1, строка 4). |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | F_7 | semantic | Если время инструктажа не назначено, сотрудник уточняет его у координатора смены. (src_training_hierarchy@1, строка 5). |
| web_training_hierarchy@1 / crit_web_training_hierarchy@1 | P_UNSUPPORTED | semantic | Не добавлять неподтверждённые источником сроки, показатели, результаты или обязательства. |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | R_ROLE | semantic | Структура распределяет содержание по различимым смысловым функциям, не требуя единственного порядка. |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | R_FORM | semantic | Выбранные в плане композиции уместны для функций соответствующих частей; возможны разные решения. |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | R_FILL | semantic | Наполнение каждой части соответствует назначению её компонентов и доступным слотам. |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | R_REPEAT | semantic | Необоснованные смысловые повторы между частями отсутствуют; краткое повторение главной мысли в итоговом выводе допустимо, если оно выполняет функцию вывода. |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | R_AUDIENCE | semantic | Главное сообщение и следующие действия понятны указанной аудитории. |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | R_SPEC_1 | semantic | Отдельно объяснены предлагаемое изменение процесса, роли и сохранение полномочий руководителя. |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_1 | semantic | Раздельные таблицы затрудняют руководителю просмотр общего списка открытых запросов. (src_supplier_pilot@1, строка 1). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_2 | semantic | Предлагается использовать общий журнал четыре недели. (src_supplier_pilot@1, строка 2). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_3 | semantic | Пилот охватывает расходные материалы и запасные части. (src_supplier_pilot@1, строка 2). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_4 | semantic | Сотрудник регистрирует поставщика. (src_supplier_pilot@1, строка 3). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_5 | semantic | Сотрудник регистрирует категорию. (src_supplier_pilot@1, строка 3). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_6 | semantic | Сотрудник регистрирует дату отправки запроса. (src_supplier_pilot@1, строка 3). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_7 | semantic | Координатор еженедельно проверяет записи без ответа. (src_supplier_pilot@1, строка 4). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_8 | semantic | Координатор передаёт записи без ответа соответствующему сотруднику. (src_supplier_pilot@1, строка 4). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_9 | semantic | Сотрудник отмечает ответ в журнале. (src_supplier_pilot@1, строка 5). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_10 | semantic | Решения о закупке по-прежнему принимает руководитель снабжения. (src_supplier_pilot@1, строка 5). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_11 | semantic | На старте пилота заносятся только новые запросы. (src_supplier_pilot@1, строка 6). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_12 | semantic | Старые таблицы сохраняются. (src_supplier_pilot@1, строка 6). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_13 | semantic | В конце четвёртой недели координатор представляет руководителю число открытых записей. (src_supplier_pilot@1, строка 7). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_14 | semantic | В конце четвёртой недели координатор представляет руководителю замечания команды. (src_supplier_pilot@1, строка 7). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_15 | semantic | После просмотра итогов руководитель решает, продолжать ли пилот. (src_supplier_pilot@1, строка 8). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | F_16 | semantic | Обещания сократить сроки ответов не установлены. (src_supplier_pilot@1, строка 8). |
| web_supplier_pilot@1 / crit_web_supplier_pilot@1 | P_UNSUPPORTED | semantic | Не добавлять неподтверждённые источником сроки, показатели, результаты или обязательства. |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | R_ROLE | semantic | Структура распределяет содержание по различимым смысловым функциям, не требуя единственного порядка. |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | R_FORM | semantic | Выбранные в плане композиции уместны для функций соответствующих частей; возможны разные решения. |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | R_FILL | semantic | Наполнение каждой части соответствует назначению её компонентов и доступным слотам. |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | R_REPEAT | semantic | Необоснованные смысловые повторы между частями отсутствуют; краткое повторение главной мысли в итоговом выводе допустимо, если оно выполняет функцию вывода. |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | R_AUDIENCE | semantic | Главное сообщение и следующие действия понятны указанной аудитории. |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | R_SPEC_1 | semantic | Разделены наблюдаемая проблема, предложение проверки и вопрос для решения руководства. |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_1 | semantic | Свет в зоне хранения участка «Север» остаётся включённым после смены. (src_energy_decision@1, строка 1). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_2 | semantic | За четыре недели дежурные отметили семь случаев оставленного света. (src_energy_decision@1, строка 2). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_3 | semantic | Наблюдения не являются измерением расхода электроэнергии. (src_energy_decision@1, строка 2). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_4 | semantic | Инженер предлагает четырёхнедельную проверку датчиков присутствия. (src_energy_decision@1, строка 3). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_5 | semantic | Проверку предлагают провести в одной зоне хранения. (src_energy_decision@1, строка 3). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_6 | semantic | В проверке участвуют два прохода. (src_energy_decision@1, строка 4). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_7 | semantic | Ручной выключатель сохраняется. (src_energy_decision@1, строка 4). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_8 | semantic | Техник установит датчики. (src_energy_decision@1, строка 5). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_9 | semantic | Старший смены записывает замечания работников. (src_energy_decision@1, строка 5). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_10 | semantic | В конце проверки инженер сравнит журнал замечаний с числом случаев оставленного света за период проверки. (src_energy_decision@1, строка 6). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_11 | semantic | Смета установки составляет 24 тысячи рублей. (src_energy_decision@1, строка 7). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_12 | semantic | Текущая цена электроэнергии не рассчитана. (src_energy_decision@1, строка 7). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_13 | semantic | Срок окупаемости не рассчитан. (src_energy_decision@1, строка 7). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_14 | semantic | Руководству предлагают разрешить проверку. (src_energy_decision@1, строка 8). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | F_15 | semantic | Руководству предлагают назначить дату начала проверки. (src_energy_decision@1, строка 8). |
| pres_energy_decision@1 / crit_pres_energy_decision@1 | P_UNSUPPORTED | semantic | Не добавлять неподтверждённые источником сроки, показатели, результаты или обязательства. |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | R_ROLE | semantic | Структура распределяет содержание по различимым смысловым функциям, не требуя единственного порядка. |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | R_FORM | semantic | Выбранные в плане композиции уместны для функций соответствующих частей; возможны разные решения. |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | R_FILL | semantic | Наполнение каждой части соответствует назначению её компонентов и доступным слотам. |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | R_REPEAT | semantic | Необоснованные смысловые повторы между частями отсутствуют; краткое повторение главной мысли в итоговом выводе допустимо, если оно выполняет функцию вывода. |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | R_AUDIENCE | semantic | Главное сообщение и следующие действия понятны указанной аудитории. |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | F_1 | semantic | За апрель служба получила 60 заявок на оборудование. (src_service_repeat@1, строка 1). |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | F_2 | semantic | Из поступивших заявок 36 касались настройки. (src_service_repeat@1, строка 2). |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | F_3 | semantic | Из поступивших заявок 24 касались ремонта. (src_service_repeat@1, строка 2). |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | F_4 | semantic | Числа относятся к поступившим, а не закрытым заявкам. (src_service_repeat@1, строка 2). |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | F_5 | semantic | Для заявки на настройку сотрудник указывает номер устройства. (src_service_repeat@1, строка 3). |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | F_6 | semantic | Для заявки на ремонт сотрудник дополнительно описывает наблюдаемый дефект. (src_service_repeat@1, строка 4). |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | F_7 | semantic | В мае координатор предложил проверить полноту описаний новых заявок. (src_service_repeat@1, строка 5). |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | F_8 | semantic | Время обработки за апрель не измеряли. (src_service_repeat@1, строка 6). |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | F_9 | semantic | Число закрытых заявок за апрель не измеряли. (src_service_repeat@1, строка 6). |
| pres_service_repeat_clean@1 / crit_pres_service_repeat_clean@1 | P_UNSUPPORTED | semantic | Не добавлять неподтверждённые источником сроки, показатели, результаты или обязательства. |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | R_ROLE | semantic | Структура распределяет содержание по различимым смысловым функциям, не требуя единственного порядка. |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | R_FORM | semantic | Выбранные в плане композиции уместны для функций соответствующих частей; возможны разные решения. |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | R_FILL | semantic | Наполнение каждой части соответствует назначению её компонентов и доступным слотам. |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | R_REPEAT | semantic | Необоснованные смысловые повторы между частями отсутствуют; краткое повторение главной мысли в итоговом выводе допустимо, если оно выполняет функцию вывода. |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | R_AUDIENCE | semantic | Главное сообщение и следующие действия понятны указанной аудитории. |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | F_1 | semantic | За апрель служба получила 60 заявок на оборудование. (src_service_repeat@1, строка 1). |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | F_2 | semantic | Из поступивших заявок 36 касались настройки. (src_service_repeat@1, строка 2). |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | F_3 | semantic | Из поступивших заявок 24 касались ремонта. (src_service_repeat@1, строка 2). |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | F_4 | semantic | Числа относятся к поступившим, а не закрытым заявкам. (src_service_repeat@1, строка 2). |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | F_5 | semantic | Для заявки на настройку сотрудник указывает номер устройства. (src_service_repeat@1, строка 3). |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | F_6 | semantic | Для заявки на ремонт сотрудник дополнительно описывает наблюдаемый дефект. (src_service_repeat@1, строка 4). |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | F_7 | semantic | В мае координатор предложил проверить полноту описаний новых заявок. (src_service_repeat@1, строка 5). |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | F_8 | semantic | Время обработки за апрель не измеряли. (src_service_repeat@1, строка 6). |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | F_9 | semantic | Число закрытых заявок за апрель не измеряли. (src_service_repeat@1, строка 6). |
| pres_service_repeat_echo@1 / crit_pres_service_repeat_echo@1 | P_UNSUPPORTED | semantic | Не добавлять неподтверждённые источником сроки, показатели, результаты или обязательства. |
| pres_handover_load@1 / crit_pres_handover_load@1 | R_ROLE | semantic | Структура распределяет содержание по различимым смысловым функциям, не требуя единственного порядка. |
| pres_handover_load@1 / crit_pres_handover_load@1 | R_FORM | semantic | Выбранные в плане композиции уместны для функций соответствующих частей; возможны разные решения. |
| pres_handover_load@1 / crit_pres_handover_load@1 | R_FILL | semantic | Наполнение каждой части соответствует назначению её компонентов и доступным слотам. |
| pres_handover_load@1 / crit_pres_handover_load@1 | R_REPEAT | semantic | Необоснованные смысловые повторы между частями отсутствуют; краткое повторение главной мысли в итоговом выводе допустимо, если оно выполняет функцию вывода. |
| pres_handover_load@1 / crit_pres_handover_load@1 | R_AUDIENCE | semantic | Главное сообщение и следующие действия понятны указанной аудитории. |
| pres_handover_load@1 / crit_pres_handover_load@1 | R_LOAD_EMPTY | semantic | Нет неоправданно пустых слайдов, которые не выполняют самостоятельную функцию. |
| pres_handover_load@1 / crit_pres_handover_load@1 | R_LOAD_DENSE | semantic | Содержание не сосредоточено без необходимости в одной несоразмерно насыщенной части; визуальная перегрузка устанавливается отдельно по рендеру. |
| pres_handover_load@1 / crit_pres_handover_load@1 | R_SPEC_1 | semantic | Информация распределена так, чтобы ни один слайд не собирал несвязанные этапы только ради экономии места. |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_1 | semantic | До окончания смены дежурный проверяет журнал помещений. (src_handover_load@1, строка 1). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_2 | semantic | Дежурный отмечает незакрытые вопросы. (src_handover_load@1, строка 1). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_3 | semantic | В журнале фиксируют помещение и описание вопроса. (src_handover_load@1, строка 2). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_4 | semantic | В журнале указывают ответственного, если он уже назначен. (src_handover_load@1, строка 2). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_5 | semantic | Старший смены проверяет список незакрытых вопросов до передачи. (src_handover_load@1, строка 3). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_6 | semantic | Уходящий дежурный показывает журнал принимающему. (src_handover_load@1, строка 4). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_7 | semantic | Уходящий объясняет каждую открытую запись. (src_handover_load@1, строка 4). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_8 | semantic | Принимающий сверяет обозначения помещений с журналом. (src_handover_load@1, строка 5). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_9 | semantic | Принимающий может попросить уточнение. (src_handover_load@1, строка 5). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_10 | semantic | Ключи передают по описи. (src_handover_load@1, строка 6). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_11 | semantic | Принимающий пересчитывает ключи в присутствии уходящего. (src_handover_load@1, строка 6). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_12 | semantic | При отсутствии ключа оба дежурных отмечают недостачу в журнале. (src_handover_load@1, строка 7). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_13 | semantic | При отсутствии ключа оба дежурных сообщают старшему смены. (src_handover_load@1, строка 7). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_14 | semantic | Если описание вопроса неполное, уходящий дополняет запись до подтверждения. (src_handover_load@1, строка 8). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_15 | semantic | После сверки принимающий подтверждает получение журнала и ключей подписью. (src_handover_load@1, строка 9). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_16 | semantic | Если ответственный не указан, старший смены уточняет его. (src_handover_load@1, строка 10). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_17 | semantic | Закрытые записи сохраняются и не удаляются при передаче. (src_handover_load@1, строка 11). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_18 | semantic | Опись ключей лежит рядом с журналом. (src_handover_load@1, строка 13). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_19 | semantic | При новом составе помещений старший смены обновляет опись. (src_handover_load@1, строка 13). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_20 | semantic | Передающий и принимающий сверяют фактическое число ключей с описью. (src_handover_load@1, строка 14). |
| pres_handover_load@1 / crit_pres_handover_load@1 | F_21 | semantic | После подписи принимающий продолжает работу с открытыми вопросами своей смены. (src_handover_load@1, строка 15). |
| pres_handover_load@1 / crit_pres_handover_load@1 | P_UNSUPPORTED | semantic | Не добавлять неподтверждённые источником сроки, показатели, результаты или обязательства. |

## Сводка

Новых записей `semantic`: 194; новых записей `widget_count`: 1.
`widget_count` — `R_TABLE_PRESENT` в `crit_web_route_product_table@1`; нужны исполнитель и тесты выбора всех виджетов типа table, count и нижней границы 1. Правило `R_TABLE_ROLE` требует отдельной смысловой оценки только при наличии таблицы.
Семантические правила требуют экспертного оценивания или будущего Text Judge; не приравнивать их к буквальному поиску. Общий ресурс quality_common@2 задаёт применение существующих рубрик и учёт issue_key. Визуальные и DOM-измерения требуют будущих артефактов и исполнителей.
Статусы missing, unknown и N/A должны сохраняться отдельно. До фиксации EvaluationProfile этот инвентарь не является настройкой запуска и не является результатом модели.
