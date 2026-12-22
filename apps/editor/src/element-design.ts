import { el, iconButton } from './ui';
import { cardStyle } from './card-styles';
import { editTemplateInfo, templateInfo } from './template-metadata';
import { settingsInfo } from './control-hints';
import { selectField, checkboxField, colorField, inputField } from './ui-fields';
import type { AFDocument, Widget, SlideTypography } from '@alabuga/framework/schema';
import { slideTypeDefaults } from '@alabuga/framework/element-style';
export function elementDesign(
  host: HTMLElement,
  w: Widget,
  doc: AFDocument,
  changed: () => void,
  refresh: () => void,
  editDocument?: (edit: (doc: AFDocument) => void) => boolean,
) {
  const group = el('fieldset', 'block-editor');
  group.append(el('legend', '', 'Оформление блока'));
  host.append(group);
  const emphasis = el('fieldset', 'block-editor property-emphasis');
  emphasis.append(el('legend', '', 'Выделение объекта'));
  selectField(
    emphasis,
    'Выделение объекта',
    w.style?.emphasis ?? '',
    {
      '': 'По компоненту',
      none: 'Выключено',
      fill: 'Заливка',
      outline: 'Обводка · 2 px',
      'outline-thick': 'Обводка · 3 px',
      shadow: 'Тень',
    },
    (value) => {
      w.style = { ...w.style, locked: true };
      if (value) w.style.emphasis = value as NonNullable<Widget['style']>['emphasis'];
      else delete w.style.emphasis;
      changed();
    },
  );
  host.append(emphasis);
  const fill = el('fieldset', 'block-editor property-fill');
  fill.append(el('legend', '', 'Заливка'));
  checkboxField(fill, 'Свой фон блока', !!w.style?.background, (enabled) => {
    w.style = { ...w.style, locked: true };
    if (enabled) w.style.background = '#ffffffff';
    else delete w.style.background;
    refresh();
  });
  host.append(fill);
  const select = (
    label: string,
    value: string,
    options: Record<string, string>,
    set: (v: string) => void,
  ) =>
    selectField(group, label, value, options, (v) => {
      set(v);
      w.style = { ...w.style, locked: true };
      changed();
    });
  selectField(
    group,
    'Пресет оформления',
    w.type === 'cards' && cardStyle(doc, w.id) === 'numbered-blue'
      ? 'numbered-blue'
      : w.surface === 'card'
        ? 'card'
        : w.style?.color === 'blue'
          ? 'accent'
          : w.style?.color === 'muted'
            ? 'muted'
            : w.surface === 'plain'
              ? 'plain'
              : 'theme',
    {
      theme: 'По теме секции',
      plain: 'Без рамки',
      accent: 'Акцент',
      muted: 'Второстепенное',
      card: 'Карточка',
      ...(w.type === 'cards' ? { 'numbered-blue': 'Синий верх с номером' } : {}),
    },
    (value) => {
      if (w.type === 'cards' && editDocument) {
        editDocument((d) => {
          const target = d.pages.flatMap((s) => s.widgets).find((item) => item.id === w.id)!;
          (editTemplateInfo(d).cardStyles ??= {})[w.id] =
            value === 'numbered-blue' ? 'numbered-blue' : 'default';
          target.surface =
            value === 'card'
              ? 'card'
              : value === 'plain' || value === 'numbered-blue'
                ? 'plain'
                : undefined;
          target.style = {
            ...target.style,
            color: value === 'accent' ? 'blue' : value === 'muted' ? 'muted' : 'inherit',
          };
        });
        return;
      }
      w.surface = value === 'card' ? 'card' : value === 'plain' ? 'plain' : undefined;
      w.style = {
        ...w.style,
        color: value === 'accent' ? 'blue' : value === 'muted' ? 'muted' : 'inherit',
      };
      refresh();
    },
  );
  const colorRow = el('div', 'settings-pair');
  fill.append(colorRow);
  const background = colorField(
    colorRow,
    'Фон блока',
    w.style?.background?.slice(0, 7),
    '#ffffff',
    (value) => {
      if (value) applyBackground(value);
      else {
        if (w.style) delete w.style.background;
        refresh();
      }
    },
  );
  const opacity = inputField(
    colorRow,
    'Непрозрачность фона, %',
    Math.round((parseInt(w.style?.background?.slice(7) || 'ff', 16) / 255) * 100),
    () => applyBackground(),
    'number',
  );
  opacity.min = '0';
  opacity.max = '100';
  for (const control of colorRow.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
    'input,button',
  ))
    control.disabled = !w.style?.background;
  const applyBackground = (color = background.value || '#ffffff') => {
    const value = Number(opacity.value);
    if (!Number.isFinite(value) || value < 0 || value > 100) return;
    w.style = {
      ...w.style,
      background:
        color +
        Math.round((value / 100) * 255)
          .toString(16)
          .padStart(2, '0'),
      locked: true,
    };
    changed();
  };
  const reset = iconButton(
    'Сбросить фон',
    () => {
      if (w.style) delete w.style.background;
      refresh();
    },
    'reset',
    'af-btn af-btn--clear af-btn--sm content-action',
  );
  fill.append(reset);
  if (doc.kind === 'presentation') {
    const roles: Record<keyof SlideTypography, [string, number[]]> = {
      heading: ['Размер заголовка', [64, 80, 96, 112]],
      body: ['Размер основного текста', [32, 36, 40]],
      caption: ['Размер подписи', [24, 28]],
      cardTitle: ['Заголовки карточек', [36, 40, 44]],
      table: ['Текст таблицы', [28, 32]],
      metric: ['Размер показателя', [96, 120, 144]],
    };
    const keys: (keyof SlideTypography)[] =
      w.type === 'text' || w.type === 'quote'
        ? ['heading', 'body', 'caption']
        : w.type === 'cards'
          ? ['cardTitle', 'body']
          : w.type === 'metric'
            ? ['metric', 'caption']
            : w.type === 'table'
              ? ['table']
              : ['caption'];
    for (const key of keys) {
      const [label, values] = roles[key];
      select(
        label,
        String(w.typography?.[key] ?? ''),
        { '': 'Из композиции', ...Object.fromEntries(values.map((v) => [String(v), v + ' px'])) },
        (v) => {
          w.typography = {
            ...slideTypeDefaults,
            ...w.typography,
            [key]: v ? Number(v) : slideTypeDefaults[key],
          };
          if (w.type === 'text' && w.textStyle && (key === 'heading' || key === 'body'))
            w.textStyle.size = v ? Number(v) : slideTypeDefaults[key];
        },
      );
    }
  } else if (w.type !== 'text')
    select(
      'Масштаб текста',
      w.style?.size ?? '',
      { '': 'Из композиции', compact: 'Компактный', normal: 'Обычный', large: 'Крупный' },
      (v) => {
        w.style = { ...w.style, size: v ? (v as 'compact' | 'normal' | 'large') : undefined };
      },
    );
  if (doc.kind !== 'page' || w.type !== 'text')
    select(
      'Цвет текста',
      w.style?.color ?? 'inherit',
      {
        inherit: 'Из темы',
        ink: 'Тёмно-синий',
        blue: 'Фирменный синий',
        white: 'Белый',
        muted: 'Второстепенный',
      },
      (v) => {
        w.style = { ...w.style, color: v as NonNullable<Widget['style']>['color'] };
        if (w.type === 'text' && w.textStyle && v !== 'inherit')
          w.textStyle.color = {
            ink: '#000d3c',
            blue: '#0c6ff1',
            white: '#ffffff',
            muted: '#526375',
          }[v as 'ink' | 'blue' | 'white' | 'muted'];
      },
    );
  select(
    'Внутренние отступы',
    w.style?.padding ?? '',
    {
      '': 'Из композиции',
      none: 'Без отступа',
      compact: 'Компактные',
      normal: 'Обычные',
      spacious: 'Просторные',
    },
    (v) => {
      w.style = {
        ...w.style,
        padding: v ? (v as NonNullable<Widget['style']>['padding']) : undefined,
      };
    },
  );
  const tools = el('div', 'style-tools');
  group.append(tools);
  tools.append(
    settingsInfo(
      'Наследование оформления',
      'Параметры «Из темы» следуют секции. Ручные значения действуют только для этого блока.',
    ),
    iconButton(
      'Вернуть оформление по теме секции',
      () => {
        if ((w.type === 'cards' || templateInfo(doc)?.fontVariants?.[w.id]) && editDocument) {
          editDocument((d) => {
            const target = d.pages.flatMap((s) => s.widgets).find((item) => item.id === w.id)!;
            delete target.style;
            delete target.typography;
            if (target.type === 'text') delete target.textStyle;
            delete target.align;
            delete target.surface;
            const styles = editTemplateInfo(d).cardStyles;
            if (styles) delete styles[w.id];
            const fonts = editTemplateInfo(d).fontVariants;
            if (fonts) delete fonts[w.id];
          });
          return;
        }
        delete w.style;
        delete w.typography;
        if (w.type === 'text') delete w.textStyle;
        delete w.align;
        delete w.surface;
        refresh();
      },
      'reset',
      'af-btn af-btn--clear af-btn--sm content-action',
    ),
  );
}
