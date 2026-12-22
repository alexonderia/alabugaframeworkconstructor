import type { Widget } from '@alabuga/framework/schema';
import { iconButton, el } from './ui';
import { actionIcon, type ActionIcon } from './action-icons';

export function quickActions(
  bar: HTMLElement,
  widget: Widget,
  commit: (edit: (target: Widget) => void, label: string) => void,
) {
  function add(control: HTMLElement, label: string) {
    control.setAttribute('aria-label', label);
    control.dataset.hint = label;
    control.classList.add('widget-quick');
    bar.append(control);
  }
  function choice<T extends string>(
    label: string,
    current: string,
    options: Partial<Record<T, string>>,
    edit: (target: Widget, value: T) => void,
    icon: ActionIcon = 'text',
  ) {
    const select = el('select', 'af-select af-select--sm');
    if (label === 'Выравнивание') select.dataset.iconOptions = 'alignment';
    for (const key of Object.keys(options) as T[]) select.add(new Option(options[key], key));
    select.value = current;
    select.onchange = () => commit((target) => edit(target, select.value as T), label);
    select.setAttribute('aria-label', label);
    const field = el('span', 'widget-quick-choice');
    field.dataset.hint = `${label} · ${options[current as T] ?? current}`;
    field.append(select, actionIcon(icon));
    bar.append(field);
  }
  function action(
    icon: ActionIcon,
    label: string,
    edit: (target: Widget) => void,
    disabled = false,
  ) {
    const control = iconButton(
      label,
      () => commit(edit, label),
      icon,
      'af-btn af-btn--ghost af-btn--sm',
    );
    control.disabled = disabled;
    add(control, label);
  }
  const align = () =>
    choice(
      'Выравнивание',
      (widget.type === 'text' && widget.textStyle?.align) || widget.align || '',
      {
        '': 'Авто',
        left: 'Слева',
        center: 'По центру',
        right: 'Справа',
        ...(widget.type === 'text' ? { justify: 'По ширине' } : {}),
      },
      (target, value) => {
        if (target.type === 'text') (target.textStyle ??= {}).align = value || undefined;
        if (value !== 'justify') target.align = value || undefined;
      },
      `align-${(widget.type === 'text' && widget.textStyle?.align) || widget.align || 'left'}`,
    );
  const size = () =>
    choice(
      'Размер содержимого',
      widget.style?.size ?? 'normal',
      { compact: 'Мелкий', normal: 'Обычный', large: 'Крупный' },
      (target, value) => {
        (target.style ??= {}).size = value;
      },
    );
  switch (widget.type) {
    case 'text': {
      const input = el('input', 'af-input');
      input.type = 'number';
      input.min = '8';
      input.max = '160';
      input.placeholder = '—';
      input.value = String(widget.textStyle?.size ?? '');
      input.onchange = () => {
        if (!input.checkValidity()) {
          input.reportValidity();
          return;
        }
        commit((target) => {
          if (target.type === 'text')
            (target.textStyle ??= {}).size = input.value ? input.valueAsNumber : undefined;
        }, 'Размер шрифта');
      };
      add(input, 'Размер шрифта, px');
      align();
      const color = el('input', 'af-input');
      color.type = 'color';
      color.value = widget.textStyle?.color ?? '#161616';
      color.onchange = () =>
        commit((target) => {
          if (target.type === 'text') (target.textStyle ??= {}).color = color.value;
        }, 'Цвет текста');
      add(color, 'Цвет текста');
      break;
    }
    case 'table':
      action(
        'row-add',
        'Добавить строку',
        (target) => {
          if (target.type === 'table')
            target.rows.push(Object.fromEntries(target.columns.map((c) => [c.key, ''])));
        },
        widget.rows.length >= 5000,
      );
      action(
        'column-add',
        'Добавить столбец',
        (target) => {
          if (target.type !== 'table') return;
          const key = 'c' + crypto.randomUUID(),
            label = 'Новая колонка';
          target.columns.push({ key, label });
          target.rows.forEach((row) => {
            row[key] = '';
          });
          target.units?.push('');
          target.headerGroups?.push({ label, span: 1 });
          target.headerRows?.[0]?.push({ label, rowSpan: target.headerRows.length });
        },
        widget.columns.length >= 30,
      );
      align();
      break;
    case 'image':
      choice(
        'Заполнение изображения',
        widget.fit,
        { cover: 'Заполнить', contain: 'Вписать' },
        (target, value) => {
          if (target.type === 'image') target.fit = value;
        },
        widget.fit === 'cover' ? 'image' : 'fit',
      );
      action('reset', 'Сбросить кадрирование', (target) => {
        if (target.type !== 'image') return;
        delete target.zoom;
        delete target.focalPoint;
        delete target.mobileFocalPoint;
        delete target.focal;
      });
      break;
    case 'button':
      choice(
        'Стиль кнопки',
        widget.variant,
        { primary: 'Основная', secondary: 'Вторичная' },
        (target, value) => {
          if (target.type === 'button') target.variant = value;
        },
        'button',
      );
      align();
      break;
    case 'cards':
      action(
        'add',
        'Добавить карточку',
        (target) => {
          if (target.type === 'cards')
            target.items.push({ title: 'Заголовок', text: 'Текст карточки' });
        },
        widget.items.length >= 6,
      );
      align();
      break;
    case 'gallery':
      action(
        'swap',
        'Обратить порядок изображений',
        (target) => {
          if (target.type === 'gallery') target.items.reverse();
        },
        widget.items.length < 2,
      );
      align();
      break;
    case 'calendar':
      choice(
        'Режим выбора',
        widget.mode ?? 'single',
        { single: 'Одна дата', range: 'Диапазон' },
        (target, value) => {
          if (target.type === 'calendar') target.mode = value;
        },
        'calendar',
      );
      break;
    case 'quote':
    case 'metric':
      size();
      align();
      break;
  }
}
