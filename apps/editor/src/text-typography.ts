import type { Widget } from '@alabuga/framework/schema';
import { el, button } from './ui';
import { colorField, numberField, selectField } from './ui-fields';

type TextWidget = Extract<Widget, { type: 'text' }>;
type TextStyle = NonNullable<TextWidget['textStyle']>;

export function textTypography(
  host: HTMLElement,
  widget: TextWidget,
  changed: () => void,
  refresh: () => void,
) {
  const group = el('fieldset', 'text-typography');
  group.append(el('legend', '', 'Типографика'));
  group.title = 'Авто — оформление секции. Заданные значения применяются к этому блоку.';
  if (widget.style?.size || (widget.style?.color && widget.style.color !== 'inherit'))
    group.append(
      el(
        'p',
        'af-help',
        'Сохранён прежний масштаб или цвет блока. Изменение соответствующего поля заменит его; сброс вернёт настройки секции.',
      ),
    );
  host.append(group);

  const set = <Key extends keyof TextStyle>(key: Key, value: TextStyle[Key]) => {
    if (key === 'size' && widget.style) delete widget.style.size;
    if (key === 'color' && widget.style) delete widget.style.color;
    const style = { ...widget.textStyle };
    if (value === undefined) delete style[key];
    else style[key] = value;
    if (Object.keys(style).length) widget.textStyle = style;
    else delete widget.textStyle;
    changed();
  };
  const number = (
    row: HTMLElement,
    key: 'size' | 'lineHeight' | 'letterSpacing',
    label: string,
    min: number,
    max: number,
    step: number,
  ) => {
    const cell = el('div');
    row.append(cell);
    numberField(cell, label, widget.textStyle?.[key], { min, max, step }, (value) =>
      set(key, value),
    );
  };
  selectField(
    group,
    'Шрифт',
    widget.textStyle?.family ?? '',
    {
      '': 'Из композиции',
      body: 'Alabuga Sans',
      heading: 'Alabuga Heading',
      arial: 'Arial',
      georgia: 'Georgia',
      monospace: 'Моноширинный',
    },
    (value) => set('family', (value || undefined) as TextStyle['family']),
  );

  const sizeAndFace = el('div', 'settings-pair');
  number(sizeAndFace, 'size', 'Размер, px', 8, 160, 1);
  const colorCell = el('div');
  colorField(colorCell, 'Цвет, HEX', widget.textStyle?.color, '#111827', (value) =>
    set('color', value),
  );
  group.append(sizeAndFace);

  selectField(
    sizeAndFace,
    'Начертание',
    widget.textStyle?.face ?? '',
    { '': 'Из композиции', regular: 'Обычный', bold: 'Полужирный', italic: 'Курсив' },
    (value) => set('face', (value || undefined) as TextStyle['face']),
  );

  const spacing = el('div', 'settings-pair');
  number(spacing, 'lineHeight', 'Межстрочный интервал', 0.8, 3, 0.05);
  number(spacing, 'letterSpacing', 'Межбуквенный интервал, px', -4, 20, 0.1);
  group.append(spacing);

  const alignment = selectField(
    group,
    'Выравнивание текста',
    widget.textStyle?.align ?? widget.align ?? '',
    {
      '': 'Из композиции',
      left: 'По левому краю',
      center: 'По центру',
      right: 'По правому краю',
      justify: 'По ширине',
    },
    (value) => {
      delete widget.align;
      set('align', (value || undefined) as TextStyle['align']);
    },
  );
  alignment.closest('label')!.hidden = true;
  const alignmentButtons = el('div', 'property-segments property-alignments');
  alignmentButtons.setAttribute('role', 'group');
  alignmentButtons.setAttribute('aria-label', 'Выравнивание текста');
  for (const [value, title] of [
    ['left', 'Слева'],
    ['center', 'Центр'],
    ['right', 'Справа'],
    ['justify', 'По ширине'],
  ]) {
    const control = button(
      title,
      () => {
        alignment.value = value;
        alignment.dispatchEvent(new Event('change', { bubbles: true }));
        for (const node of alignmentButtons.querySelectorAll('button'))
          node.setAttribute('aria-pressed', String(node === control));
      },
      'af-btn af-btn--clear af-btn--sm',
    );
    control.setAttribute('aria-pressed', String(alignment.value === value));
    alignmentButtons.append(control);
  }
  group.append(alignmentButtons, colorCell);
  group.append(
    button(
      'Вернуть типографику по теме секции',
      () => {
        delete widget.textStyle;
        if (widget.style) {
          delete widget.style.size;
          delete widget.style.color;
        }
        delete widget.align;
        refresh();
      },
      'af-btn af-btn--ghost',
    ),
  );
}
