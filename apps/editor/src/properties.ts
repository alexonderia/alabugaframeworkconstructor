import { mountControls, disposeControls } from './component-lifecycle';
import { frameworkDom as dom } from './framework-adapter';
import { el, button, iconButton, settingsGroup } from './ui';
import type { ActionIcon } from './action-icons';
import {
  inputField as field,
  textareaField as area,
  selectField as select,
  checkboxField as check,
} from './ui-fields';
import { widgetRegistry, type Widget, type TextBlock } from '@alabuga/framework/schema';
import { readImage } from './export';
import { widgetDesign } from './design';
import { mergePropertyDraft } from './property-patch';
import {
  type WidgetLayout,
  layoutNote,
  responsiveSize,
  setResponsiveSize,
  responsiveKey,
} from './widget-layout';
import type { AFDocument } from '@alabuga/framework/schema';
import { gridFrame, positionBounds } from '@alabuga/document-core';
import { positionFromRect } from './snap-geometry';
type Callbacks = {
  positionUnit?: 'px';
  positionContext?: string;
  resetLayout?: () => void;
  apply: (widget: Widget) => boolean;
  current?: () => Widget;
  layout?: () => WidgetLayout;
  remove: () => void;
  duplicate: () => void;
  error: (message: string) => void;
  errorMessage?: () => string;
  pending: () => void;
  settled: (valid: boolean) => void;
  columns: number;
  document: AFDocument;
  editDocument?: (edit: (doc: AFDocument) => void) => boolean;
};
export function properties(host: HTMLElement, original: Widget, actions: Callbacks): () => boolean {
  const draft = structuredClone(original);
  let saved = JSON.stringify(draft),
    tablePage = 0;
  const form = el('form', 'property-form');
  const opened = new Map<string, boolean>();
  if (host.dataset.propertyWidget === original.id)
    for (const group of host.querySelectorAll<HTMLDetailsElement>('details[data-setting]'))
      opened.set(group.dataset.setting!, group.open);
  host.dataset.propertyWidget = original.id;
  let activeTab = host.dataset.propertyTab === 'style' ? 'style' : 'properties';
  disposeControls(host);
  host.replaceChildren(form);
  const feedback = el('p', 'property-feedback');
  feedback.setAttribute('role', 'status');
  feedback.setAttribute('aria-live', 'polite');
  const result = (text: string, error = false) => {
    feedback.textContent = text;
    feedback.classList.toggle('af-error', error);
  };
  let timer: ReturnType<typeof setTimeout>;
  form.noValidate = true;
  const apply = (report = true) => {
    clearTimeout(timer);
    const valid = form.checkValidity();
    if (!valid) {
      const invalid = form.querySelector<HTMLInputElement>(
          'input:invalid,textarea:invalid,select:invalid',
        ),
        text =
          (invalid?.getAttribute('aria-label') ??
            invalid?.closest('label')?.querySelector(dom.label)?.textContent ??
            'Поле') +
          ': ' +
          (invalid?.validationMessage ?? 'Проверьте значение.');
      result(text, true);
      if (invalid) {
        const group = invalid.closest<HTMLElement>('.property-group[data-setting]');
        const tab =
          group?.dataset.setting === 'geometry' || group?.dataset.setting === 'content'
            ? 'properties'
            : 'style';
        if (report) form.querySelector<HTMLInputElement>(`[data-property-tab="${tab}"]`)?.click();
        for (
          let parent = invalid.parentElement;
          parent && parent !== form;
          parent = parent.parentElement
        )
          if (report && parent instanceof HTMLDetailsElement) parent.open = true;
        invalid.setAttribute('aria-invalid', 'true');
        let hint = invalid.parentElement?.querySelector<HTMLElement>('.field-error');
        if (!hint) {
          hint = el('small', 'field-error af-error');
          hint.id = 'error-' + crypto.randomUUID();
          invalid.after(hint);
        }
        hint.textContent = invalid.validationMessage;
        invalid.setAttribute('aria-describedby', hint.id);
      }
      actions.error(text);
      actions.settled(false);
      if (report) form.reportValidity();
      // Invalid input stays in its control; valid changes in other fields can still apply.
      if (report) return false;
    }
    if (JSON.stringify(draft) === saved) {
      if (valid) result('Все изменения уже применены.');
      actions.settled(valid);
      return valid;
    }
    try {
      if (
        !actions.apply(mergePropertyDraft(JSON.parse(saved), draft, actions.current?.() ?? draft))
      ) {
        result(
          actions.errorMessage?.() ||
            'Изменения не применены. Проверьте положение и размеры блока.',
          true,
        );
        actions.settled(false);
        return false;
      }
      saved = JSON.stringify(draft);
      if (valid) result('Изменения применены. Состояние записи — в верхней панели.');
      actions.settled(valid);
      return valid;
    } catch (e) {
      result((e as Error).message, true);
      actions.error((e as Error).message);
      actions.settled(false);
      return false;
    }
  };
  const schedule = () => {
    for (const n of form.querySelectorAll<HTMLInputElement>('[aria-invalid=true]'))
      if (n.validity.valid) {
        n.removeAttribute('aria-invalid');
        n.parentElement?.querySelector('.field-error')?.remove();
        n.removeAttribute('aria-describedby');
      }
    clearTimeout(timer);
    if (JSON.stringify(draft) === saved && form.checkValidity()) {
      if (feedback.classList.contains('af-error')) result('Все изменения уже применены.');
      actions.settled(true);
      return;
    }
    actions.pending();
    timer = setTimeout(() => {
      if (form.isConnected) apply(false);
    }, 220);
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    apply();
  });
  for (const type of ['input', 'change'])
    form.addEventListener(
      type,
      (event) => {
        const control = event.target;
        if (
          !(
            control instanceof HTMLInputElement ||
            control instanceof HTMLTextAreaElement ||
            control instanceof HTMLSelectElement
          ) ||
          control.validity.valid
        )
          return;
        // The field's updater runs at target phase. Keep the last valid model value
        // while allowing unfinished numeric input to remain visible in the control.
        event.stopImmediatePropagation();
        control.setAttribute('aria-invalid', 'true');
        schedule();
      },
      { capture: true },
    );
  form.addEventListener('input', () => {
    const slider = form.querySelector<HTMLInputElement>('[data-horizontal-position]');
    if (slider) {
      slider.max = String(Math.max(1, actions.columns - draft.position.width + 1));
      slider.value = String(draft.position.col);
    }
    schedule();
  });
  form.addEventListener('change', schedule);
  const small = (title: string, action: () => void, icon?: ActionIcon) => {
    const glyph =
      icon ??
      (/^Добавить/.test(title)
        ? 'add'
        : /^Удалить/.test(title)
          ? 'delete'
          : /^(Убрать|Сбросить|Автоматический)/.test(title)
            ? 'reset'
            : undefined);
    return glyph
      ? iconButton(title, action, glyph, 'af-btn af-btn--clear af-btn--sm content-action')
      : button(title, action, 'af-btn af-btn--ghost af-btn--sm');
  };
  const draw = () => {
    if (JSON.stringify(draft) !== saved) schedule();
    for (const group of form.querySelectorAll<HTMLDetailsElement>('details[data-setting]'))
      opened.set(group.dataset.setting!, group.open);
    disposeControls(form);
    form.replaceChildren();
    const context = el('div', 'block-settings-context');
    context.append(
      el('h2', 'af-title inspector-heading block-settings-type', widgetRegistry[draft.type].title),
      iconButton('Дублировать блок', actions.duplicate, 'copy', 'af-btn af-btn--clear af-btn--sm'),
      iconButton('Удалить блок', actions.remove, 'delete', 'af-btn af-btn--clear af-btn--sm'),
    );
    if (actions.positionContext)
      context
        .querySelector('h2')!
        .append(el('span', 'adaptive-format-label', actions.positionContext));
    form.append(context);
    const mode = actions.layout?.() ?? 'grid',
      geometry = el('fieldset', 'geometry');
    geometry.append(
      el('legend', '', mode === 'grid' ? 'Положение и размер' : 'Базовая сетка для компьютера'),
    );
    if (mode === 'auto') {
      const note = el('p', 'af-help', layoutNote(mode));
      note.style.gridColumn = '1 / -1';
      geometry.append(note);
    } else if (mode !== 'grid') {
      const responsive = el('fieldset', 'geometry');
      responsive.dataset.propertyGroup = 'geometry';
      responsive.append(
        el('legend', '', mode === 'tablet' ? 'Размер на планшете' : 'Размер на телефоне'),
      );
      const note = el('p', 'af-help', layoutNote(mode));
      note.style.gridColumn = '1 / -1';
      responsive.append(note);
      const size = responsiveSize(draft, mode, actions.columns);
      for (const [key, label, min, max] of [
        ['width', 'Ширина, %', 1, 100],
        ['minHeight', 'Минимальная высота, px', 0, 3200],
      ] as const) {
        const control = field(
          responsive,
          label,
          size[key],
          (v) => setResponsiveSize(draft, mode, { [key]: Number(v) }),
          'number',
        );
        control.min = String(min);
        control.max = String(max);
        control.step = '1';
        control.required = true;
      }
      const reset = small('Автоматический размер', () => {
        if (draft.responsive) {
          delete draft.responsive[responsiveKey(mode)];
          if (!Object.keys(draft.responsive).length) delete draft.responsive;
        }
        draw();
      });
      reset.style.gridColumn = '1 / -1';
      responsive.append(reset);
      form.append(responsive);
    }
    const precise = actions.positionUnit === 'px' || draft.position.free,
      sectionGrid = actions.document.pages.find((section) =>
        section.widgets.some((widget) => widget.id === draft.id),
      )!.grid,
      frame = gridFrame(sectionGrid),
      contentWidth = frame.width - frame.left - frame.right,
      pixelBounds = positionBounds(sectionGrid, draft.position);
    for (const [key, name] of [
      ['col', 'Колонка'],
      ['row', 'Строка'],
      ['width', 'Ширина'],
      ['height', 'Высота'],
    ] as const) {
      const input = field(
        geometry,
        precise
          ? { col: 'X, px', row: 'Y, px', width: 'Ширина, px', height: 'Высота, px' }[key]
          : name,
        precise
          ? Math.round(pixelBounds[key === 'col' ? 'x' : key === 'row' ? 'y' : key] * 1000) / 1000
          : draft.position[key],
        (v) => {
          if (!precise) draft.position[key] = Number(v);
          else {
            pixelBounds[key === 'col' ? 'x' : key === 'row' ? 'y' : key] = Number(v);
            draft.position = positionFromRect(pixelBounds, sectionGrid, contentWidth);
          }
        },
        'number',
      );
      input.min = precise
        ? String(key === 'col' ? -frame.left : key === 'row' ? -frame.top : 1)
        : String(
            key === 'width'
              ? widgetRegistry[draft.type].minWidth
              : key === 'height'
                ? widgetRegistry[draft.type].minHeight
                : 1,
          );
      input.step = precise ? 'any' : '1';
      input.required = true;
      input.closest('label')!.querySelector('.af-label')!.textContent = {
        col: 'X',
        row: 'Y',
        width: 'W',
        height: 'H',
      }[key];
    }
    form.append(geometry);
    const positionFields = [...geometry.querySelectorAll(':scope > label')];
    const positionGroup = settingsGroup(
      'Положение',
      'property-position-section section-property-group',
    );
    positionGroup.group.dataset.setting = 'position';
    positionGroup.group.open = opened.get('position') ?? true;
    const sizeGroup = settingsGroup('Размер', 'property-position-section section-property-group');
    sizeGroup.group.dataset.setting = 'size';
    sizeGroup.group.open = opened.get('size') ?? true;
    positionGroup.body.classList.add('property-coordinate-row');
    sizeGroup.body.classList.add('property-coordinate-row');
    positionGroup.body.append(...positionFields.slice(0, 2));
    sizeGroup.body.append(...positionFields.slice(2));
    geometry.querySelector('legend')!.textContent = precise
      ? 'Координаты в пикселях'
      : 'Координаты в ячейках сетки';
    geometry.append(positionGroup.group, sizeGroup.group);
    const placement = el('fieldset', 'block-editor');
    placement.append(el('legend', '', 'Размещение по ширине'));
    const maximum = () => Math.max(1, actions.columns - draft.position.width + 1);
    const slider = field(
      placement,
      'Смещение блока по горизонтали',
      draft.position.col,
      (v) => {
        draft.position.col = Number(v);
        const col = form.querySelector<HTMLInputElement>('.geometry input');
        if (col) col.value = v;
      },
      'number',
    );
    slider.dataset.horizontalPosition = '';
    slider.min = '1';
    slider.max = String(maximum());
    slider.step = '1';
    slider.disabled = !!precise;
    placement.hidden = !!precise;
    const presets = el('div', 'af-row');
    for (const label of ['Слева', 'По центру', 'Справа'])
      presets.append(
        small(label, () => {
          draft.position.col =
            label === 'Слева'
              ? 1
              : label === 'Справа'
                ? maximum()
                : Math.floor((maximum() + 1) / 2);
          draw();
        }),
      );
    placement.append(presets);
    form.append(placement);
    if (draft.type !== 'text' || actions.document.kind !== 'page') {
      const alignment = select(
        form,
        'Выравнивание содержимого',
        draft.align ?? '',
        {
          '': 'Из композиции',
          left: 'По левому краю',
          center: 'По центру',
          right: 'По правому краю',
        },
        (v) => {
          if (v) draft.align = v as 'left' | 'center' | 'right';
          else delete draft.align;
        },
      );
      alignment.closest<HTMLElement>('label')!.dataset.propertyGroup = 'style';
    }
    if (draft.type === 'text') {
      draft.content.forEach((block, index) => {
        const box = el('div', 'block-fragment'),
          header = el('div', 'block-fragment-header'),
          title = el(
            'h3',
            'block-fragment-title',
            `${index + 1}. ${{ paragraph: 'Абзац', heading: 'Заголовок', list: 'Список', divider: 'Разделитель', callout: 'Акцент', link: 'Ссылка' }[block.type]}`,
          );
        title.id = 'fragment-' + crypto.randomUUID();
        box.setAttribute('role', 'group');
        box.setAttribute('aria-labelledby', title.id);
        header.append(title);
        box.append(header);
        if ('text' in block) area(box, 'Текст', block.text, (v) => (block.text = v));
        if (block.type === 'heading') {
          block.highlights?.forEach((mark, i) => {
            field(box, `Выделенный фрагмент ${i + 1}`, mark.text, (v) => (mark.text = v));
            const color = field(
              box,
              `Цвет фрагмента ${i + 1}`,
              mark.color,
              (v) => (mark.color = v),
            );
            color.pattern = '#[0-9a-fA-F]{6}';
          });
          box.append(
            small('Добавить цветной фрагмент', () => {
              block.highlights ??= [];
              block.highlights.push({ text: block.text, color: '#0c6ff1' });
              draw();
            }),
          );
          if (block.highlights?.length)
            box.append(
              small('Убрать выделение', () => {
                delete block.highlights;
                draw();
              }),
            );
        }
        if (block.type === 'paragraph') {
          const { group, body } = settingsGroup('Параметры абзаца', 'paragraph-settings');
          const key = 'paragraph-' + index;
          group.dataset.setting = key;
          group.open = opened.get(key) ?? false;
          check(body, 'Буквица', block.dropCap, (v) => (block.dropCap = v));
          box.append(group);
        }
        if (block.type === 'list') {
          area(
            box,
            'Пункты — каждый с новой строки',
            block.items.join('\n'),
            (v) => (block.items = v.split('\n')),
          );
          check(box, 'Нумерованный список', block.ordered, (v) => (block.ordered = v));
        }
        if (block.type === 'divider')
          check(box, 'Декоративный разделитель', block.decorative, (v) => (block.decorative = v));
        if (block.type === 'callout')
          select(
            box,
            'Тип акцента',
            block.tone,
            { info: 'Информация', success: 'Успех', warning: 'Внимание', danger: 'Ошибка' },
            (v) => (block.tone = v as typeof block.tone),
          );
        if (block.type === 'link') {
          field(box, 'Адрес ссылки', block.href, (v) => (block.href = v));
          if (actions.document.kind === 'page')
            select(
              box,
              'Переход к секции',
              block.href.startsWith('#') ? block.href.slice(1) : '',
              {
                '': 'Внешняя ссылка',
                ...Object.fromEntries(
                  actions.document.pages.map((p, i) => [p.id, p.title || `Секция ${i + 1}`]),
                ),
              },
              (v) => {
                if (v) {
                  block.href = '#' + v;
                  draw();
                }
              },
            );
        }
        const controls = el('div', 'block-fragment-actions');
        const up = iconButton(
          'Поднять фрагмент',
          () => {
            [draft.content[index - 1], draft.content[index]] = [block, draft.content[index - 1]];
            draw();
          },
          'up',
          'af-btn af-btn--clear block-fragment-action',
        );
        up.disabled = index === 0;
        up.setAttribute('aria-label', 'Поднять фрагмент');
        const down = iconButton(
          'Опустить фрагмент',
          () => {
            [draft.content[index + 1], draft.content[index]] = [block, draft.content[index + 1]];
            draw();
          },
          'down',
          'af-btn af-btn--clear block-fragment-action',
        );
        down.disabled = index === draft.content.length - 1;
        down.setAttribute('aria-label', 'Опустить фрагмент');
        controls.append(
          up,
          down,
          iconButton(
            'Удалить фрагмент',
            () => {
              draft.content.splice(index, 1);
              draw();
            },
            'delete',
            'af-btn af-btn--clear block-fragment-action',
          ),
        );
        header.append(controls);
        form.append(box);
      });
      let kind = 'paragraph';
      const addFragment = el('div', 'block-fragment-add');
      addFragment.append(el('h3', 'block-settings-subtitle', 'Добавление фрагмента'));
      select(
        addFragment,
        'Новый фрагмент',
        kind,
        {
          paragraph: 'Абзац',
          heading: 'Заголовок',
          list: 'Список',
          divider: 'Разделитель',
          callout: 'Акцент',
          link: 'Ссылка',
        },
        (v) => (kind = v),
      );
      addFragment.append(
        small('Добавить фрагмент', () => {
          const blocks: Record<string, TextBlock> = {
            paragraph: { type: 'paragraph', text: 'Новый абзац', dropCap: false },
            heading: { type: 'heading', text: 'Заголовок' },
            list: { type: 'list', items: ['Первый пункт'], ordered: false },
            divider: { type: 'divider', decorative: false },
            callout: { type: 'callout', text: 'Важная мысль', tone: 'info' },
            link: { type: 'link', text: 'Подробнее', href: 'https://example.com' },
          };
          draft.content.push(blocks[kind]);
          draw();
        }),
      );
      form.append(addFragment);
    }
    if (draft.type === 'metric') {
      field(form, 'Значение', draft.value, (v) => (draft.value = v)).maxLength = 30;
      field(form, 'Подпись', draft.note, (v) => (draft.note = v)).maxLength = 100;
    }
    if (draft.type === 'calendar') {
      select(
        form,
        'Режим выбора',
        draft.mode ?? 'single',
        { single: 'Одна дата', range: 'Диапазон' },
        (v) => {
          draft.mode = v as 'single' | 'range';
          draw();
        },
      );
      if (draft.mode === 'range') {
        for (const [key, label] of [
          ['start', 'Начало диапазона'],
          ['end', 'Конец диапазона'],
        ] as const) {
          const date = field(
            form,
            label,
            draft.range?.[key] ?? '',
            (v) => {
              if (!v) {
                delete draft.range;
                return;
              }
              const initial = draft.date ?? new Date().toLocaleDateString('sv-SE');
              draft.range = {
                start: draft.range?.start ?? initial,
                end: draft.range?.end ?? initial,
                [key]: v,
              };
            },
            'date',
          );
          date.classList.add('af-datepicker');
        }
      } else {
        const date = field(
          form,
          'Выбранная дата',
          draft.date ?? '',
          (v) => {
            if (v) draft.date = v;
            else delete draft.date;
          },
          'date',
        );
        date.classList.add('af-datepicker');
      }
      form.append(
        el('p', 'af-help', 'Без заданного значения календарь выбирает сегодняшнюю дату.'),
      );
    }
    if (draft.type === 'image') {
      if (draft.src.startsWith('data:')) {
        form.append(
          el('p', 'af-help', 'Изображение встроено в проект.'),
          small('Использовать ссылку', () => {
            draft.src = '';
            draw();
          }),
        );
      } else field(form, 'Адрес изображения', draft.src, (v) => (draft.src = v));
      const upload = field(form, 'Загрузить изображение', '', () => {}, 'file');
      upload.accept = 'image/png,image/jpeg,image/webp,image/gif';
      upload.addEventListener('change', async () => {
        try {
          const file = upload.files?.[0];
          if (file) {
            const result = await readImage(file);
            if (!form.isConnected) return;
            draft.src = result;
            if (!draft.alt) draft.alt = file.name;
            draw();
          }
        } catch (e) {
          actions.error((e as Error).message);
        }
      });
      form.append(
        el(
          'p',
          'af-help',
          'PNG, JPEG, WebP или GIF · до 2 МБ. Загруженные файлы сохраняются внутри проекта.',
        ),
      );
      field(form, 'Описание изображения', draft.alt, (v) => (draft.alt = v)).required = true;
      field(form, 'Подпись', draft.caption, (v) => (draft.caption = v));
      const zoom = field(
        form,
        'Масштаб кадрирования',
        String(draft.zoom ?? 1),
        (v) => (draft.zoom = Number(v)),
      );
      zoom.type = 'number';
      zoom.min = '1';
      zoom.max = '5';
      zoom.step = '0.05';
      select(
        form,
        'Размещение',
        draft.fit,
        { cover: 'Заполнить блок', contain: 'Показать целиком' },
        (v) => {
          draft.fit = v as 'cover' | 'contain';
          draw();
        },
      );
    }
    if (draft.type === 'table') {
      check(form, 'Переносить текст в ячейках', draft.wrap ?? false, (v) => (draft.wrap = v));
      draft.headerRows?.forEach((row, ri) =>
        row.forEach((cell, ci) => {
          field(form, `Шапка ${ri + 1}, ячейка ${ci + 1}`, cell.label, (v) => (cell.label = v));
        }),
      );
      draft.headerGroups?.forEach((group, i) => {
        field(form, `Группа столбцов ${i + 1}`, group.label, (v) => (group.label = v));
      });
      const columns = el('fieldset', 'block-editor');
      columns.append(el('legend', '', 'Колонки'));
      draft.columns.forEach((col, i) => {
        field(columns, `Колонка ${i + 1}`, col.label, (v) => (col.label = v));
        if (draft.units)
          field(columns, `Единицы ${i + 1}`, draft.units[i] ?? '', (v) => (draft.units![i] = v));
        const remove = small(`Удалить колонку ${i + 1}`, () => {
          draft.columns.splice(i, 1);
          draft.units?.splice(i, 1);
          delete draft.headerGroups;
          delete draft.headerRows;
          delete draft.merges;
          draft.rows.forEach((r) => delete r[col.key]);
          draw();
        });
        remove.disabled = draft.columns.length === 1;
        columns.append(remove);
      });
      columns.append(
        small('Добавить колонку', () => {
          if (draft.columns.length >= 30) return actions.error('Максимум 30 колонок.');
          const key = 'c' + crypto.randomUUID();
          draft.columns.push({ key, label: 'Новая колонка' });
          draft.units?.push('');
          delete draft.headerGroups;
          delete draft.headerRows;
          delete draft.merges;
          draw();
        }),
      );
      form.append(columns);
      tablePage = Math.max(0, Math.min(tablePage, Math.ceil(draft.rows.length / 10) - 1));
      const rows = el('div', 'table-editor');
      draft.rows.slice(tablePage * 10, tablePage * 10 + 10).forEach((row, j) => {
        const i = tablePage * 10 + j,
          group = el('fieldset', 'block-editor');
        group.append(el('legend', '', `Строка ${i + 1}`));
        draft.columns.forEach((col, ci) => {
          const covering = draft.merges?.find(
            (s) =>
              i >= s.row &&
              i < s.row + s.rowSpan &&
              ci >= s.column &&
              ci < s.column + s.colSpan &&
              (i !== s.row || ci !== s.column),
          );
          if (covering) return;
          const cell = field(
            group,
            col.label,
            String(row[col.key] ?? ''),
            (v) => (row[col.key] = v),
          );
          cell.dataset.settingHelp = `Содержимое ячейки в строке ${i + 1}, столбце «${col.label}». Название столбца редактируется выше, в группе «Колонки».`;
          const current = draft.merges?.find((s) => s.row === i && s.column === ci);
          const spanField = (label: string, key: 'rowSpan' | 'colSpan', maximum: number) => {
            const input = field(group, label, String(current?.[key] ?? 1), (v) => {
              draft.merges ??= [];
              let span = draft.merges.find((s) => s.row === i && s.column === ci);
              if (!span) {
                span = { row: i, column: ci, rowSpan: 1, colSpan: 1 };
                draft.merges.push(span);
              }
              span[key] = Number(v);
              draft.merges = draft.merges.filter((s) => s.rowSpan > 1 || s.colSpan > 1);
            });
            input.type = 'number';
            input.min = '1';
            input.max = String(maximum);
            input.step = '1';
          };
          spanField(`Объединить строк в колонке ${ci + 1}`, 'rowSpan', draft.rows.length - i);
          spanField(`Объединить колонок начиная с ${ci + 1}`, 'colSpan', draft.columns.length - ci);
        });
        group.append(
          small('Удалить строку', () => {
            draft.rows.splice(i, 1);
            delete draft.merges;
            draw();
          }),
        );
        rows.append(group);
      });
      form.append(rows);
      const pager = el('div', 'af-row'),
        prev = small('← Строки', () => {
          tablePage--;
          draw();
        }),
        next = small('Строки →', () => {
          tablePage++;
          draw();
        });
      prev.disabled = tablePage === 0;
      next.disabled = (tablePage + 1) * 10 >= draft.rows.length;
      pager.append(
        prev,
        el(
          'span',
          'af-caption',
          `${tablePage + 1} / ${Math.max(1, Math.ceil(draft.rows.length / 10))}`,
        ),
        next,
      );
      form.append(
        pager,
        small('Добавить строку', () => {
          if (draft.rows.length >= 5000) return actions.error('Максимум 5000 строк.');
          draft.rows.push(Object.fromEntries(draft.columns.map((c) => [c.key, ''])));
          tablePage = Math.floor((draft.rows.length - 1) / 10);
          draw();
        }),
      );
      const size = field(
        form,
        'Записей на странице',
        draft.pageSize,
        (v) => (draft.pageSize = Number(v)),
        'number',
      );
      size.min = '1';
      size.max = '100';
      size.required = true;
    }
    const beforeDesign = new Set(form.children);
    widgetDesign(
      form,
      draft,
      actions.document,
      schedule,
      actions.error,
      draw,
      actions.editDocument ? (edit) => apply() && actions.editDocument!(edit) : undefined,
    );
    for (const disclosure of form.querySelectorAll<HTMLDetailsElement>('details[data-setting]'))
      disclosure.open = opened.get(disclosure.dataset.setting!) ?? disclosure.open;
    for (const node of Array.from(form.children))
      if (!beforeDesign.has(node) && !node.hasAttribute('data-property-group'))
        (node as HTMLElement).dataset.propertyGroup = 'style';
    const groups = new Map<string, ReturnType<typeof settingsGroup>>();
    const labels = {
      content: 'Содержание',
      style: 'Внешний вид',
      behavior: 'Анимация',
      geometry: 'Размер и расположение',
    };
    for (const key of ['content', 'style', 'behavior', 'geometry'] as const) {
      const entry = settingsGroup(labels[key], 'property-group section-property-group');
      entry.group.dataset.setting = key;
      entry.group.open =
        opened.get(key) ?? (key === 'content' || (draft.type !== 'text' && key === 'style'));
      groups.set(key, entry);
    }
    for (const node of Array.from(form.children).filter((node) => node !== context)) {
      const key =
        (node as HTMLElement).dataset.propertyGroup ??
        (node === geometry || node === placement ? 'geometry' : 'content');
      groups.get(key)!.body.append(node);
    }
    const geometryBody = groups.get('geometry')!.body;
    const alignment = settingsGroup(
      'Выравнивание',
      'property-position-section section-property-group',
    );
    alignment.group.dataset.setting = 'placement';
    alignment.group.open = opened.get('placement') ?? false;
    placement.before(alignment.group);
    alignment.body.append(placement);
    const adaptive = settingsGroup(
      'Адаптивность',
      'property-position-section section-property-group',
    );
    adaptive.group.dataset.setting = 'adaptive';
    adaptive.group.open = opened.get('adaptive') ?? false;
    const devices = el('div', 'property-segments');
    devices.setAttribute('role', 'group');
    devices.setAttribute('aria-label', 'Экран для редактирования');
    for (const [value, title] of [
      ['desktop', 'Компьютер'],
      ['tablet', 'Планшет'],
      ['mobile', 'Телефон'],
    ]) {
      const control = button(
        title,
        () => {
          const select = document.getElementById('device') as HTMLSelectElement | null;
          if (select) {
            select.value = value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
          }
        },
        'af-btn af-btn--clear af-btn--sm',
      );
      control.setAttribute(
        'aria-pressed',
        String((document.getElementById('device') as HTMLSelectElement | null)?.value === value),
      );
      devices.append(control);
    }
    adaptive.body.append(devices);
    if (actions.resetLayout)
      adaptive.body.append(
        button(
          'Вернуть автокомпоновку секции',
          actions.resetLayout,
          'af-btn af-btn--ghost af-btn--sm',
        ),
      );
    for (const child of [...geometryBody.children])
      if (child !== geometry && child !== alignment.group) adaptive.body.append(child);
    geometryBody.append(adaptive.group);
    const styleBody = groups.get('style')!.body;
    for (const [index, fieldset] of [
      ...styleBody.querySelectorAll<HTMLFieldSetElement>(':scope > fieldset'),
    ].entries()) {
      const legend = fieldset.querySelector('legend');
      if (!legend) continue;
      const key = 'style-fields-' + index;
      const section = settingsGroup(
        legend.textContent ?? 'Оформление',
        'property-style-section section-property-group',
      );
      section.group.dataset.setting = key;
      section.group.open = opened.get(key) ?? index === 0;
      fieldset.before(section.group);
      legend.hidden = true;
      section.body.append(fieldset);
    }
    const tabs = el('fieldset', 'property-view-switch');
    tabs.setAttribute('role', 'radiogroup');
    tabs.setAttribute('aria-label', 'Настройки блока');
    tabs.append(el('legend', 'af-sr-only', 'Настройки блока'));
    const tabButtons = new Map<string, HTMLInputElement>();
    const selectTab = (key: string) => {
      activeTab = key;
      host.dataset.propertyTab = key;
      for (const [name, control] of tabButtons) {
        control.checked = name === key;
        control.tabIndex = name === key ? 0 : -1;
      }
      for (const [name, entry] of groups)
        entry.group.hidden =
          (name === 'geometry' || name === 'content' ? 'properties' : 'style') !== key;
    };
    for (const [key, title] of [
      ['properties', 'Свойства'],
      ['style', 'Стиль'],
    ]) {
      const option = el('label', 'af-option');
      const control = el('input', 'af-option__input');
      control.type = 'radio';
      control.name = 'property-view-' + original.id;
      control.value = key;
      control.addEventListener('change', () => selectTab(key));
      control.dataset.propertyTab = key;
      control.id = 'property-tab-' + original.id + '-' + key;
      control.setAttribute(
        'aria-controls',
        (key === 'properties' ? ['geometry', 'content'] : ['style', 'behavior'])
          .map((name) => 'property-panel-' + original.id + '-' + name)
          .join(' '),
      );
      control.addEventListener('keydown', (event) => {
        const keys = [...tabButtons.keys()];
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? keys.length - 1
              : (keys.indexOf(key) + (event.key === 'ArrowRight' ? 1 : -1) + keys.length) %
                keys.length;
        selectTab(keys[next]);
        tabButtons.get(keys[next])!.focus();
      });
      tabButtons.set(key, control);
      option.append(control, el('span', 'af-option__label property-tab-label', title));
      tabs.append(option);
    }
    form.prepend(tabs);
    for (const key of ['content', 'geometry', 'style', 'behavior'] as const) {
      const { group, body } = groups.get(key)!;
      group.id = 'property-panel-' + original.id + '-' + key;
      group.setAttribute('role', 'region');
      group.setAttribute(
        'aria-labelledby',
        'property-tab-' +
          original.id +
          '-' +
          (key === 'geometry' || key === 'content' ? 'properties' : 'style'),
      );
      group.open = opened.get(key) ?? key !== 'behavior';
      if (body.children.length) form.append(group);
    }
    selectTab(activeTab);
    const { group: operations, body: operationsBody } = settingsGroup(
      'Дополнительно',
      'block-operations section-property-group',
    );
    operations.setAttribute('aria-label', 'Действия с блоком');
    operations.setAttribute('role', 'region');
    operations.dataset.setting = 'operations';
    operations.open = opened.get('operations') ?? false;
    operationsBody.append(
      small('Сбросить неприменённые изменения', () => {
        clearTimeout(timer);
        for (const key of Object.keys(draft)) Reflect.deleteProperty(draft, key);
        Object.assign(draft, JSON.parse(saved));
        draw();
        actions.settled(true);
      }),
    );
    form.append(operations, feedback);
    mountControls(form);
    for (const control of form.querySelectorAll('input.af-input'))
      control.classList.add('af-input--sm');
  };
  draw();
  return () => apply();
}
