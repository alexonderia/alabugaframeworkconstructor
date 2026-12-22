import type { AFDocument, Widget } from '@alabuga/framework/schema';
import { fontChoices, fontSelection, isFont } from './font-catalog';
import { setWidgetFont } from './brand-fonts';
import { templateInfo, editTemplateInfo } from './template-metadata';
import { el, iconButton } from './ui';
import { colorField, numberField, selectField } from './ui-fields';
import { typographyValue, type TypographyValue } from './typography-values';

type TextWidget = Extract<Widget, { type: 'text' }>;
type TextStyle = NonNullable<TextWidget['textStyle']>;

export function textTypography(
  host: HTMLElement,
  widget: TextWidget,
  changed: () => void,
  refresh: () => void,
  document: AFDocument,
  editDocument?: (edit: (doc: AFDocument) => void) => boolean,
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
  const resolved = (select: HTMLSelectElement, key: TypographyValue) => {
    select.dataset.typographyValue = key;
    select.dataset.typographyWidget = widget.id;
  };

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
    const input = numberField(cell, label, widget.textStyle?.[key], { min, max, step }, (value) => {
      const raw = value === undefined ? '' : String(value);
      if (![...presets.options].some((option) => option.value === raw))
        presets.add(new Option(raw, raw));
      presets.value = raw;
      set(key, value);
    });
    const shell = input.closest('.settings-input-shell')!;
    if (widget.textStyle?.[key] === undefined) input.step = 'any';
    input.addEventListener(
      'input',
      () => {
        input.step = String(step);
      },
      { capture: true },
    );
    shell.querySelector('.settings-input-reset')?.remove();
    shell.classList.add('typography-number');
    const values =
      key === 'size'
        ? [12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 80, 96, 120, 160]
        : key === 'lineHeight'
          ? [0.8, 1, 1.1, 1.2, 1.4, 1.5, 1.6, 2, 2.5, 3]
          : [-4, -2, -1, 0, 0.5, 1, 2, 4, 8, 12, 20];
    const presets = el('select', 'af-select af-select--sm');
    presets.setAttribute('aria-label', label + ' — выбор значения');
    presets.add(new Option('Авто', ''));
    for (const value of values) presets.add(new Option(String(value), String(value)));
    const manual = widget.textStyle?.[key];
    if (manual !== undefined && !values.includes(manual))
      presets.add(new Option(String(manual), String(manual)));
    presets.value = manual === undefined ? '' : String(manual);
    resolved(presets, key);
    presets.dataset.typographyInput = input.id;
    presets.addEventListener('change', () => {
      const value = presets.value === '' ? undefined : Number(presets.value);
      if (value !== undefined) input.value = String(value);
      set(key, value);
    });
    shell.append(presets);
    const value = typographyValue(widget.id, key);
    if (manual === undefined && value && value !== 'normal') input.value = value;
    input.placeholder = value === 'normal' ? 'normal' : '';
  };
  const selectedFont = fontSelection(
    templateInfo(document)?.fontVariants?.[widget.id] ?? widget.textStyle?.family,
  );
  const font = selectField(
    group,
    'Шрифт',
    selectedFont,
    fontChoices(selectedFont, 'Из композиции'),
    (value) => {
      if (editDocument && (isFont(value) || templateInfo(document)?.fontVariants?.[widget.id])) {
        const inspector = host.closest('.editor-inspector');
        editDocument((doc) => setWidgetFont(doc, widget.id, value));
        queueMicrotask(() =>
          inspector?.querySelector<HTMLElement>('[role="combobox"][aria-label="Шрифт"]')?.focus(),
        );
      } else set('family', (value || undefined) as TextStyle['family']);
    },
  );
  resolved(font, 'font');
  const legacyFont = font.querySelector<HTMLOptionElement>('option[value="legacy"]');
  if (legacyFont) legacyFont.disabled = true;

  const sizeAndFace = el('div', 'settings-pair');
  number(sizeAndFace, 'size', 'Размер, px', 8, 160, 1);
  const colorCell = el('div');
  colorField(colorCell, 'Цвет, HEX', widget.textStyle?.color, '#111827', (value) =>
    set('color', value),
  );
  group.append(sizeAndFace);

  const face = selectField(
    sizeAndFace,
    'Начертание',
    widget.textStyle?.face ?? '',
    { '': 'Из композиции', regular: 'Обычный', bold: 'Полужирный', italic: 'Курсив' },
    (value) => set('face', (value || undefined) as TextStyle['face']),
  );
  face.closest('label')?.classList.add('typography-face');
  resolved(face, 'face');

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
  for (const [value, title, glyph] of [
    ['left', 'Слева', 'align-left'],
    ['center', 'Центр', 'align-center'],
    ['right', 'Справа', 'align-right'],
    ['justify', 'По ширине', 'align-justify'],
  ]) {
    const control = iconButton(
      title,
      () => {
        alignment.value = value;
        alignment.dispatchEvent(new Event('change', { bubbles: true }));
        for (const node of alignmentButtons.querySelectorAll('button'))
          node.setAttribute('aria-pressed', String(node === control));
      },
      glyph as 'align-left' | 'align-center' | 'align-right' | 'align-justify',
      'af-btn af-btn--clear af-btn--sm',
    );
    control.setAttribute('aria-pressed', String(alignment.value === value));
    alignmentButtons.append(control);
  }
  group.append(alignmentButtons, colorCell);
  group.append(
    iconButton(
      'Вернуть типографику по теме секции',
      () => {
        if (templateInfo(document)?.fontVariants?.[widget.id] && editDocument) {
          editDocument((doc) => {
            const target = doc.pages.flatMap((s) => s.widgets).find((w) => w.id === widget.id)!;
            if (target.type === 'text') delete target.textStyle;
            if (target.style) {
              delete target.style.size;
              delete target.style.color;
            }
            delete target.align;
            delete editTemplateInfo(doc).fontVariants![widget.id];
          });
          return;
        }
        delete widget.textStyle;
        if (widget.style) {
          delete widget.style.size;
          delete widget.style.color;
        }
        delete widget.align;
        refresh();
      },
      'reset',
      'af-btn af-btn--clear af-btn--sm content-action',
    ),
  );
}
