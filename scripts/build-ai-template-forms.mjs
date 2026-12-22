// Run with node --import tsx scripts/build-ai-template-forms.mjs [--check].
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { templateRegistry, sectionSlots } from '../apps/editor/src/templates.ts';
import { descriptions, selectionHints } from '../packages/ai/src/template-instructions.ts';
import { documentDescription } from './ai-template-descriptions.mjs';
import { catalog as aiCatalog, template as aiTemplate } from '../packages/ai/src/commands.ts';

const directory = new URL('../docs/ai-template-forms/', import.meta.url);
const forms = [];
const bindings = [];
const textHints = {
  table: ['Какие объекты перечислены в таблице', 'Контекст сравнения объектов'],
  'brand-cover': [
    'Название проекта или главное обещание аудитории',
    'Что предлагает проект и кому он полезен',
  ],
  asymmetric: [
    'Один акцентный тезис, связанный с выбранной иллюстрацией',
    'Конкретная деталь, раскрывающая тезис',
  ],
  header: ['Название организации или сайта', 'Краткое пояснение к названию'],
  footer: ['Название организации или сайта', 'Короткая заключительная фраза об организации'],
  hero: ['Главное предложение для посетителя', 'Польза предложения для целевой аудитории'],
  text: ['Тема поясняющего текста', 'Объяснение темы одним связным абзацем'],
  split: [
    'Название истории или главное свойство объекта',
    'История или характеристика объекта на выбранном изображении',
  ],
  features: [
    'Общая тема трёх преимуществ или самостоятельных пунктов',
    'Краткое пояснение преимуществ',
  ],
  metrics: ['Общий вывод по трём показателям', 'Контекст измерения показателей'],
  steps: ['Результат, к которому ведут три шага', 'Краткое пояснение процесса'],
  gallery: ['Общая тема двух изображений', 'Пояснение к выбранным изображениям'],
  comparison: ['Что объединяет два сравниваемых варианта', 'Общее основание сравнения'],
  cta: ['Назови доступное предложение', 'Кратко объясни пользу действия'],
  divider: ['Название новой главы', 'Контекст главы'],
  thesis: ['Сформулируй основную мысль', 'Подкрепи мысль одной деталью из материалов'],
  final: ['Главный вывод и приглашение продолжить', 'Пояснение к итоговому действию'],
  'ds-cover': ['Название проекта или главная тема материала', 'Пояснение к главной теме'],
  'ds-divider': ['Название новой главы', 'Контекст или номер главы'],
  'ds-photo-kpi': ['Общая тема трёх показателей на фотографии', 'Контекст показателей'],
  'ds-data-table': ['Что сравнивают в таблице', 'Объяснение сравниваемых параметров'],
  'ds-process-checklist': ['Название процедуры', 'Объяснение процедуры'],
  'ds-experiment': [
    'Название или проверяемая гипотеза эксперимента',
    'Условия проведения эксперимента',
  ],
  'ds-object': ['Название объекта или предприятия', 'Особенности объекта из материалов'],
  'ds-photo-pair': ['Название программы', 'Для кого программа и что она предлагает'],
  'ds-goals': ['Общая тема целей программы', 'Назначение программы'],
  'ds-directions': ['Название области деятельности', 'Объяснение области деятельности'],
  'ds-contacts': ['Благодарность или приглашение связаться', 'Контактная информация из материалов'],
};
const roleHints = {
  eyebrow: 'Короткий контекст раздела или номер главы',
  year: 'Год из материалов пользователя',
  subtitle: 'Подзаголовок с расположением или назначением объекта',
  body: 'Особенности объекта из исходного описания',
  intro: 'Для кого программа, что она предлагает и зачем создана',
  'intro-title': 'Название программы или её главное назначение',
  'period-label': 'Название периода эксперимента',
  'period-note': 'Уточнение срока эксперимента из материалов',
  'work-label': 'Название группы видов работ',
  'goal-label': 'Короткая подпись, обозначающая цель',
  'directions-title': 'Заголовок группы направлений деятельности',
  'tasks-title': 'Заголовок группы практических задач',
  'checklist-title': 'Заголовок списка необходимых вещей или документов',
  footnote: 'Проверенные примечания, условия или расшифровки из материалов',
  phone: 'Подтверждённый телефон для связи, сохрани код страны',
  email: 'Подтверждённый адрес электронной почты',
};

function roleHint(role, fallback) {
  if (roleHints[role]) return roleHints[role];
  const match = /^(topic|direction|task|step|checklist)-(\d+)$/.exec(role);
  if (match)
    return `${{ topic: 'Тема', direction: 'Направление деятельности', task: 'Практическая задача', step: 'Действие по порядку', checklist: 'Необходимая вещь или документ' }[match[1]]} ${Number(match[2]) + 1}`;
  return fallback;
}

function fieldsFor(section, composition, prefix, sectionRole, map) {
  return sectionSlots(section).flatMap((slot, widgetIndex) => {
    const widget = section.widgets[widgetIndex];
    const fields = [];
    const add = (suffix, path, hint, maxChars, required = true) => {
      // Keep the keys already introduced in the specification.
      const alias =
        slot.role === 'text-0' && ['thesis', 'cta'].includes(composition)
          ? composition
          : slot.role === 'button-0' && composition === 'cta'
            ? 'cta'
            : slot.role;
      const key = `${prefix}${alias}.${suffix}`;
      fields.push({ key, hint, required, maxChars, ...(!required && { onMissing: 'clear' }) });
      map.push({ key, sectionRole, widgetRole: slot.role, path });
    };
    if (widget.type === 'text') {
      const counts = {};
      widget.content.forEach((block, index) => {
        assert.equal(typeof block.text, 'string', `Unsupported text node in ${composition}`);
        const count = counts[block.type] ?? 0;
        counts[block.type] = count + 1;
        const label = { heading: 'title', paragraph: 'body', link: 'link', list: 'list' }[
          block.type
        ];
        assert.ok(label, `Unsupported text type ${block.type}`);
        const suffix = label + (count ? `-${count + 1}` : '');
        const contact = ['contacts', 'phone', 'email'].includes(slot.role);
        const optional =
          ['eyebrow', 'footnote', 'period-note'].includes(slot.role) &&
          composition !== 'ds-divider';
        let hint = roleHint(
          slot.role,
          textHints[composition]?.[block.type === 'heading' ? 0 : 1] ??
            'Текст из исходных материалов',
        );
        if (slot.role === 'navigation')
          hint = `Название существующего раздела для перехода ${index + 1}. Ссылка уже задаётся редактором`;
        if (contact)
          hint =
            block.type === 'heading' && slot.role === 'contacts'
              ? 'Короткое приглашение связаться'
              : roleHint(
                  slot.role,
                  'Контакты команды из материалов пользователя. Не придумывай адреса и телефоны',
                );
        const maxChars =
          block.type === 'link'
            ? 24
            : slot.role === 'year'
              ? 4
              : ['phone', 'email'].includes(slot.role)
                ? 64
                : slot.role.startsWith('topic-')
                  ? 38
                  : block.type === 'heading'
                    ? composition === 'ds-cover'
                      ? 60
                      : composition === 'cta'
                        ? 55
                        : 65
                    : slot.role === 'footnote'
                      ? 240
                      : /^(step|checklist|direction|task)-/.test(slot.role)
                        ? 90
                        : composition === 'cta'
                          ? 120
                          : composition === 'thesis'
                            ? 140
                            : 180;
        add(suffix, ['content', index, 'text'], hint, maxChars, !optional);
      });
    } else if (widget.type === 'button') {
      add(
        'label',
        ['label'],
        'Кратко назови действие кнопки. Начни с глагола и учитывай цель перехода',
        28,
      );
    } else if (widget.type === 'metric') {
      const subject =
        {
          'main-kpi': 'Размер группы эксперимента',
          period: 'Длительность эксперимента',
          'work-types': 'Число видов работ',
          goal: 'Целевое значение эксперимента',
        }[slot.role] ?? `Показатель ${Number(slot.role.match(/\d+$/)?.[0] ?? 0) + 1}`;
      add('value', ['value'], `${subject}. Возьми точное значение с единицей из материалов`, 24);
      add(
        'note',
        ['note'],
        `${subject}. Объясни, что измеряется, укажи период, если он известен`,
        90,
        slot.role !== 'work-types',
      );
    } else if (widget.type === 'quote') {
      add(
        'text',
        ['text'],
        'Дословная цитата из исходных материалов. Не сочиняй и не перефразируй высказывание',
        220,
      );
      add('author', ['author'], 'Подтверждённый автор или источник цитаты', 80);
    } else if (widget.type === 'cards') {
      widget.items.forEach((item, index) => {
        const subject =
          { steps: 'Шаг', comparison: 'Сравниваемый вариант', 'ds-goals': 'Цель программы' }[
            composition
          ] ?? 'Самостоятельный аргумент';
        add(
          `item-${index + 1}.title`,
          ['items', index, 'title'],
          `${subject} ${index + 1}. Короткое название${composition === 'steps' ? '. Номер не добавляй, шаблон показывает его автоматически' : ''}`,
          45,
        );
        add(
          `item-${index + 1}.text`,
          ['items', index, 'text'],
          `${subject} ${index + 1}. Пояснение из материалов${composition === 'comparison' ? ' по общему для обоих вариантов основанию' : ''}`,
          145,
        );
      });
    } else if (widget.type === 'image') {
      // Logos have no visible text fields. The author controls the asset and its accessibility label.
      if (slot.role !== 'logo')
        add(
          'caption',
          ['caption'],
          'Подпись к выбранному изображению. Заполняй только при известном содержании изображения',
          90,
          false,
        );
    } else if (widget.type === 'gallery') {
      widget.items.forEach((item, index) =>
        add(
          `item-${index + 1}.caption`,
          ['items', index, 'caption'],
          `Подпись к выбранному изображению ${index + 1}. Используй описание пользователя`,
          90,
          false,
        ),
      );
    } else if (widget.type === 'table') {
      widget.columns.forEach((column, index) =>
        add(
          `column-${index + 1}.label`,
          ['columns', index, 'label'],
          `Название столбца ${index + 1}. Согласуй с групповой шапкой таблицы`,
          35,
        ),
      );
      widget.headerRows?.forEach((row, rowIndex) =>
        row.forEach((cell, columnIndex) => {
          add(
            `header-${rowIndex + 1}-${columnIndex + 1}`,
            ['headerRows', rowIndex, columnIndex, 'label'],
            `Текст ячейки ${columnIndex + 1} в уровне ${rowIndex + 1} групповой шапки. Сохрани смысл группы и единицы измерения`,
            55,
          );
        }),
      );
      widget.rows.forEach((row, rowIndex) =>
        widget.columns.forEach((column, columnIndex) => {
          const covered = widget.merges?.some(
            (m) =>
              rowIndex >= m.row &&
              rowIndex < m.row + m.rowSpan &&
              columnIndex >= m.column &&
              columnIndex < m.column + m.colSpan &&
              (rowIndex !== m.row || columnIndex !== m.column),
          );
          if (!covered)
            add(
              `row-${rowIndex + 1}.${column.key}`,
              ['rows', rowIndex, column.key],
              `Объект ${rowIndex + 1}, ${columnIndex === 0 ? 'название' : `характеристика ${columnIndex}`}. Точное значение из материалов в единицах шапки. Если ячейка объединена, значение относится ко всем покрытым строкам`,
              columnIndex === 0 ? 45 : 35,
            );
        }),
      );
    } else {
      throw new Error(`Unsupported widget type ${widget.type}. Supply explicit text fields.`);
    }
    return fields.length
      ? [{ ...(prefix && { sectionRole }), role: slot.role, type: widget.type, fields }]
      : [];
  });
}

function categoryEntry(template, level) {
  const meta =
    level === 'section'
      ? descriptions[template.key]
      : documentDescription(template.kind, template.key);
  assert.ok(meta, `Missing editorial description for ${template.id}`);
  assert.equal(meta.length, 5);
  assert.ok(
    meta.every((value) => value?.trim()),
    template.id,
  );
  const [description, useWhen, avoidWhen, positive, negative] = meta;
  const location =
    level === 'section'
      ? template.kind === 'page'
        ? 'Используйте как секцию сайта.'
        : 'Используйте как слайд презентации.'
      : '';
  const mapping = [];
  const source = level === 'section' ? { pages: [template.create()] } : template.create();
  const occurrences = {};
  const sectionBindings = [];
  const slots = source.pages.flatMap((section, sectionIndex) => {
    const composition = section.composition ?? 'blank';
    const occurrence = (occurrences[composition] ?? 0) + 1;
    occurrences[composition] = occurrence;
    const role = level === 'section' ? 'self' : `${composition}-${occurrence}`;
    sectionBindings.push({
      role,
      sourceIndex: sectionIndex,
      composition,
      widgets: sectionSlots(section).map((slot, index) => ({
        role: slot.role,
        sourceIndex: index,
        type: slot.type,
      })),
    });
    return fieldsFor(
      section,
      level === 'section' ? template.key : composition,
      level === 'document' ? `${role}.` : '',
      role,
      mapping,
    );
  });
  const formVersion = template.key === 'ds-divider' ? 2 : 1;
  if (level === 'section' && slots.length) assert.ok(selectionHints[template.key], template.id);
  const form = {
    id: template.id,
    version: template.version,
    formVersion,
    kind: template.kind,
    level,
    category: template.category,
    title: template.title,
    description: [description, location].filter(Boolean).join(' '),
    ...(level === 'section' && slots.length && { selectionHint: selectionHints[template.key] }),
    useWhen: [useWhen],
    avoidWhen: [avoidWhen],
    autoFill: slots.length > 0,
    slots,
    selectionExamples: [
      { request: positive, expected: { id: template.id, autoFill: slots.length > 0 } },
      { request: negative, expected: { excludeId: template.id } },
    ],
  };
  const binding = {
    id: template.id,
    version: template.version,
    formVersion,
    sections: sectionBindings,
    fields: mapping,
  };
  verify(form, binding, source);
  forms.push(form);
  bindings.push(binding);
}

function valueAt(object, path) {
  return path.reduce((node, property) => node?.[property], object);
}

function verify(form, binding, source) {
  const keys = new Set();
  const targets = new Set();
  // Capture generated IDs once, before reordering. They are instance data, never catalog keys.
  const instances = new Map(
    binding.sections.map((section) => {
      const actual = source.pages[section.sourceIndex];
      const widgets = new Map(
        section.widgets.map((widget) => [widget.role, actual.widgets[widget.sourceIndex].id]),
      );
      assert.equal(widgets.size, section.widgets.length, `${form.id}: duplicate widget role`);
      return [section.role, { id: actual.id, widgets }];
    }),
  );
  const copy = structuredClone(source);
  copy.pages.reverse();
  copy.pages.forEach((section) => section.widgets.reverse());
  const fields = form.slots.flatMap((slot) => slot.fields);
  assert.equal(fields.length, binding.fields.length);
  for (const field of fields) {
    assert.ok(!keys.has(field.key), `${form.id}: duplicate ${field.key}`);
    keys.add(field.key);
    assert.ok(field.hint && Number.isInteger(field.maxChars) && field.maxChars > 0);
    assert.ok(field.required || field.onMissing === 'clear');
    const target = binding.fields.find((item) => item.key === field.key);
    const instance = instances.get(target.sectionRole);
    const widget = copy.pages
      .find((section) => section.id === instance.id)
      .widgets.find((widget) => widget.id === instance.widgets.get(target.widgetRole));
    assert.equal(
      typeof valueAt(widget, target.path),
      'string',
      `${form.id}/${field.key}: binding does not point to text`,
    );
    const identity = JSON.stringify([target.sectionRole, target.widgetRole, target.path]);
    assert.ok(!targets.has(identity), `${form.id}: duplicate target ${identity}`);
    targets.add(identity);
    const parent = valueAt(widget, target.path.slice(0, -1));
    parent[target.path.at(-1)] = field.required ? 'Тест' : '';
  }
  assert.equal(form.autoFill, fields.length > 0);
  // Applying text after reordering must leave every property outside the declared bindings intact.
  for (const section of source.pages)
    for (const widget of section.widgets) {
      const updated = copy.pages
        .find((s) => s.id === section.id)
        .widgets.find((w) => w.id === widget.id);
      const expected = structuredClone(widget);
      for (const target of binding.fields) {
        const instance = instances.get(target.sectionRole);
        if (instance.id === section.id && instance.widgets.get(target.widgetRole) === widget.id) {
          const field = fields.find((f) => f.key === target.key);
          valueAt(expected, target.path.slice(0, -1))[target.path.at(-1)] = field.required
            ? 'Тест'
            : '';
        }
      }
      assert.deepEqual(updated, expected);
    }
}

for (const template of templateRegistry.sections) categoryEntry(template, 'section');
for (const template of templateRegistry.documents) categoryEntry(template, 'document');
assert.equal(new Set(forms.map((form) => form.id)).size, forms.length);

// The AI command catalog also exposes a two-column table with a variable row count.
// Expand that recipe into fixed forms. These IDs belong to this specification, not templateRegistry.
const aiForms = [];
const aiBindings = [];
for (const kind of ['page', 'presentation']) {
  const extras = aiCatalog(kind).filter(
    (entry) =>
      !templateRegistry.sections.some(
        (template) => template.kind === kind && template.key === entry.id,
      ),
  );
  assert.deepEqual(
    extras.map((entry) => entry.id),
    ['table'],
    'Describe new AI-only templates explicitly',
  );
  for (let rowCount = 1; rowCount <= 4; rowCount++) {
    const create = () => {
      const section = aiTemplate('table', kind);
      const table = section.widgets.find((widget) => widget.type === 'table');
      assert.equal(table.columns.length, 2);
      assert.equal(table.rows.length, 0);
      table.rows = Array.from({ length: rowCount }, () =>
        Object.fromEntries(table.columns.map((column) => [column.key, ''])),
      );
      return section;
    };
    categoryEntry(
      {
        id: `ai/${kind}/table/rows-${rowCount}`,
        key: 'table',
        kind,
        version: 1,
        title: `Таблица на ${rowCount} ${rowCount === 1 ? 'строку' : 'строки'}`,
        category: 'content',
        create,
      },
      'section',
    );
    const form = forms.pop();
    const binding = bindings.pop();
    const source = { registry: 'ai', composition: 'table', rowCount, sourceVersion: null };
    form.source = source;
    form.useWhen = [];
    form.useWhen.push(
      `В материалах ровно ${rowCount} ${rowCount === 1 ? 'объект' : 'объекта'} с названием и описанием или одной характеристикой.`,
    );
    form.selectionExamples[0].request = `Покажи в таблице «Название» и «Описание» ровно ${rowCount} ${rowCount === 1 ? 'объект' : 'объекта'} из моих материалов.`;
    binding.initialize = {
      type: 'table-rows',
      widgetRole: 'table-0',
      rowCount,
      columnKeys: ['a', 'b'],
    };
    aiForms.push(form);
    aiBindings.push(binding);
  }
}

const common = {
  schemaVersion: 1,
  language: 'ru',
  limitsStatus: 'provisional',
  policy: {
    selection:
      'Сначала отфильтруй kind и level. Проверь useWhen, avoidWhen, число элементов и наличие необходимых фактов. Не выбирай autoFill=false для текстового заполнения.',
    facts:
      'Не выдумывай числа, даты, имена, цитаты, контакты и сведения о фотографиях. При отсутствии обязательных данных верни needs_input с missing и question. Если подходящего шаблона нет, верни no_match с reason.',
    output:
      'При успехе верни status=ok, id, version, formVersion и values. В values разрешены только известные key и строки обычного текста. Все required поля обязательны и непусты. Для пропущенных необязательных полей применяется onMissing=clear.',
    length:
      'maxChars измеряется в кодовых точках Unicode с пробелами и переносами строк. Сокращай формулировку с сохранением фактов. Если это невозможно, запроси другой шаблон. Не обрезай текст механически.',
    assets:
      'Ссылки, изображения, альтернативные описания изображений, число блоков и оформление задаются редактором. Поля подписей заполняй только по известному содержанию выбранного изображения.',
  },
};

const outputs = {
  'catalog.json': JSON.stringify({ ...common, templates: forms }, null, 2) + '\n',
  'editor-bindings.json': JSON.stringify({ schemaVersion: 1, templates: bindings }, null, 2) + '\n',
  'ai-tables.json': JSON.stringify({ ...common, templates: aiForms }, null, 2) + '\n',
  'ai-table-bindings.json':
    JSON.stringify({ schemaVersion: 1, templates: aiBindings }, null, 2) + '\n',
  'inventory.md': [
    '# Описания всех встроенных шаблонов',
    '',
    'Список построен из реестра редактора. Полные поля, условия выбора и проверочные запросы находятся в [catalog.json](catalog.json).',
    'Дополнительно таблица из каталога помощника ИИ описана в [ai-tables.json](ai-tables.json) восемью формами для двух форматов и четырёх размеров.',
    '',
    ...['page', 'presentation'].flatMap((kind) =>
      ['section', 'document'].flatMap((level) => [
        `## ${kind === 'page' ? 'Сайты' : 'Презентации'}. ${level === 'section' ? 'Секции' : 'Документы'}`,
        '',
        '| ID | Название | Полей | Назначение | Когда использовать |',
        '| --- | --- | --- | --- | --- |',
        ...forms
          .filter((form) => form.kind === kind && form.level === level)
          .map(
            (form) =>
              `| \`${form.id}\` | ${form.title} | ${form.slots.reduce((n, slot) => n + slot.fields.length, 0)} | ${form.description} | ${form.useWhen.join(' ')} |`,
          ),
        '',
      ]),
    ),
  ].join('\n'),
};
for (const [name, content] of Object.entries(outputs)) {
  if (process.argv.includes('--check'))
    assert.equal(await readFile(new URL(name, directory), 'utf8'), content, `Regenerate ${name}`);
  else {
    await mkdir(directory, { recursive: true });
    await writeFile(new URL(name, directory), content);
  }
}
console.log(
  JSON.stringify({
    templates: forms.length,
    aiTableForms: aiForms.length,
    aiTableFields: aiForms.reduce(
      (n, form) => n + form.slots.reduce((n, slot) => n + slot.fields.length, 0),
      0,
    ),
    sections: templateRegistry.sections.length,
    documents: templateRegistry.documents.length,
    fields: forms.reduce(
      (n, form) => n + form.slots.reduce((n, slot) => n + slot.fields.length, 0),
      0,
    ),
    empty: forms.filter((form) => !form.autoFill).map((form) => form.id),
    checked: process.argv.includes('--check'),
  }),
);
