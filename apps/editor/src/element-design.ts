import { el, button } from './ui';
import { selectField, checkboxField, colorField, inputField } from './ui-fields';
import type { AFDocument, Widget, SlideTypography } from '@alabuga/framework/schema';
import { slideTypeDefaults } from '@alabuga/framework/element-style';
export function elementDesign(
  host: HTMLElement,
  w: Widget,
  doc: AFDocument,
  changed: () => void,
  refresh: () => void,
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
    w.surface === 'card'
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
    },
    (value) => {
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
  const reset = button(
    'Сбросить фон',
    () => {
      if (w.style) delete w.style.background;
      refresh();
    },
    'af-btn af-btn--secondary af-btn--sm',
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
  group.append(
    el(
      'p',
      'af-help',
      'Параметры «Из темы» следуют секции. Ручные значения действуют только для этого блока.',
    ),
    button(
      'Вернуть оформление по теме секции',
      () => {
        delete w.style;
        delete w.typography;
        if (w.type === 'text') delete w.textStyle;
        delete w.align;
        delete w.surface;
        refresh();
      },
      'af-btn af-btn--ghost',
    ),
  );
}
