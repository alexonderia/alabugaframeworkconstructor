import type { AFDocument } from '@alabuga/framework/schema';
import { el, button } from './ui';
import { colorField, numberField, selectField } from './ui-fields';
import { editTemplateInfo, templateInfo } from './template-metadata';
import type { SectionStyle } from './section-theme';
import { fonts, fontChoices, fontSelection, isFont } from './font-catalog';

export function sectionThemeControls(
  host: HTMLElement,
  doc: AFDocument,
  index: number,
  commit: (edit: (d: AFDocument) => void) => boolean,
) {
  const id = doc.pages[index].id;
  const style = structuredClone(templateInfo(doc)?.sectionStyles?.[id] ?? {});
  const set = <K extends keyof SectionStyle>(key: K, value: SectionStyle[K]) => {
    const next = { ...style };
    if (value === undefined) delete next[key];
    else next[key] = value;
    commit((d) => {
      (editTemplateInfo(d).sectionStyles ??= {})[id] = next;
    });
  };
  const group = (title: string) => {
    const fieldset = el('fieldset', 'text-typography section-theme-group');
    fieldset.append(el('legend', '', title));
    host.append(fieldset);
    return fieldset;
  };
  const palette = group('Цвета');
  const colors = el('div', 'settings-pair');
  palette.append(colors);
  const theme = doc.pages[index].appearance?.theme ?? 'light';
  const defaults = {
    background: theme === 'light' ? '#ffffff' : theme === 'accent' ? '#0c6ff1' : '#000d3c',
    color: theme === 'light' ? '#161616' : '#ffffff',
    muted: theme === 'light' ? '#526375' : theme === 'contrast' ? '#d9e4f0' : '#ffffff',
    accent: '#0c6ff1',
  };
  for (const [key, label] of [
    ['background', 'Цвет фона'],
    ['color', 'Основной текст'],
    ['muted', 'Второстепенный текст'],
    ['accent', 'Акцентный цвет'],
  ] as const) {
    const cell = el('div');
    colors.append(cell);
    const field = colorField(cell, label, style[key], defaults[key], (value) => set(key, value));
    const caption = field.closest('.af-field')?.querySelector('.af-label');
    if (caption)
      caption.textContent = {
        background: 'Фон',
        color: 'Текст',
        muted: 'Второстепенный',
        accent: 'Акцент',
      }[key];
  }
  const typography = group('Типографика');
  typography.title = 'Авто — оформление из основы темы. Ручные настройки блоков сохраняются.';
  const selectedFont = fontSelection(style.fontVariant ?? style.family);
  const font = selectField(
    typography,
    'Шрифт секции',
    selectedFont,
    fontChoices(selectedFont, 'Из основы темы'),
    (value) => {
      const next = { ...style };
      delete next.fontVariant;
      if (isFont(value)) {
        next.fontVariant = value;
        next.family = fonts[value].family;
        delete next.face;
      } else if (value) next.family = value as SectionStyle['family'];
      else delete next.family;
      commit((d) => {
        (editTemplateInfo(d).sectionStyles ??= {})[id] = next;
      });
    },
  );
  const legacyFont = font.querySelector<HTMLOptionElement>('option[value="legacy"]');
  if (legacyFont) legacyFont.disabled = true;
  const sizes = el('div', 'settings-pair');
  typography.append(sizes);
  const spacing = el('div', 'settings-pair');
  for (const [key, label, min, max, step] of [
    ['heading', 'Заголовки, px', 8, 160, 1],
    ['body', 'Основной текст, px', 8, 160, 1],
    ['caption', 'Подписи, px', 8, 160, 1],
    ['lineHeight', 'Межстрочный интервал', 0.8, 3, 0.05],
    ['letterSpacing', 'Межбуквенный интервал, px', -4, 20, 0.1],
  ] as const) {
    const cell = el('div');
    (key === 'lineHeight' || key === 'letterSpacing' ? spacing : sizes).append(cell);
    numberField(cell, label, style[key], { min, max, step }, (value) => set(key, value));
  }
  selectField(
    typography,
    'Начертание',
    style.face ?? '',
    { '': 'Из основы темы', regular: 'Обычное', bold: 'Полужирное', italic: 'Курсив' },
    (value) => set('face', (value || undefined) as SectionStyle['face']),
  );
  typography.append(spacing);
  const blocks = group('Оформление блоков');
  selectField(
    blocks,
    'Поверхность блоков',
    style.surface ?? '',
    { '': 'Из композиции', plain: 'Без рамки', card: 'Карточка' },
    (v) => set('surface', (v || undefined) as SectionStyle['surface']),
  );
  selectField(
    blocks,
    'Отступы внутри блоков',
    style.padding ?? '',
    {
      '': 'Из композиции',
      none: 'Без отступа',
      compact: 'Компактные',
      normal: 'Обычные',
      spacious: 'Просторные',
    },
    (v) => set('padding', (v || undefined) as SectionStyle['padding']),
  );
  selectField(
    blocks,
    'Выравнивание блоков',
    style.align ?? '',
    { '': 'Из композиции', left: 'По левому краю', center: 'По центру', right: 'По правому краю' },
    (v) => set('align', (v || undefined) as SectionStyle['align']),
  );
  host.append(
    button(
      'Восстановить основу темы секции',
      () =>
        commit((d) => {
          delete editTemplateInfo(d).sectionStyles?.[id];
        }),
      'af-btn af-btn--secondary',
    ),
  );
}
