import { widgetRegistry, type AFDocument } from '@alabuga/framework/schema';
import { el, button, settingsGroup } from './ui';
import { inputField } from './ui-fields';
import { editTemplateInfo, templateInfo } from './template-metadata';
import { adaptiveGrid } from './adaptive-layout';
import type { ViewState } from './view-state';
import { orderedWidgets, reorderWidget } from './widget-layout';
import { setSectionGrid } from './document-grid';

export function sectionResponsive(
  doc: AFDocument,
  index: number,
  commit: (edit: (doc: AFDocument) => void) => boolean,
  tools: {
    device: ViewState['device'];
    setDevice: (device: ViewState['device']) => void;
    editWidget: (id: string) => void;
  },
  opened: ReadonlyMap<string, boolean>,
) {
  const section = doc.pages[index];
  const switcher = el('div', 'property-segments section-device-switch');
  switcher.setAttribute('role', 'group');
  switcher.setAttribute('aria-label', 'Экран секции');
  for (const [value, title] of [
    ['desktop', 'Компьютер'],
    ['tablet', 'Планшет'],
    ['mobile', 'Телефон'],
  ] as const) {
    const control = button(title, () => tools.setDevice(value), 'af-btn af-btn--clear af-btn--sm');
    control.setAttribute('aria-pressed', String(tools.device === value));
    switcher.append(control);
  }
  const { group, body } = settingsGroup('Адаптивность секции', 'section-property-group');
  group.dataset.setting = 'section-adaptive';
  group.open = opened.get('section-adaptive') ?? true;
  const device = tools.device;
  if (device === 'desktop') {
    body.append(
      el(
        'p',
        'af-help',
        'Выберите планшет или телефон, чтобы настроить их компоновку отдельно от компьютера.',
      ),
    );
    return { switcher, group };
  }
  body.append(
    el(
      'p',
      'af-help',
      `${device === 'tablet' ? 'Планшет' : 'Телефон'}: настройки компоновки сохраняются только для этого экрана. Оформление и содержание общие для всех экранов.`,
    ),
  );
  const number = (
    host: HTMLElement,
    title: string,
    value: number,
    min: number,
    max: number,
    update: (value: number) => void,
  ) => {
    const field = inputField(host, title, value, () => {}, 'number');
    field.min = String(min);
    field.max = String(max);
    field.step = '1';
    field.required = true;
    field.addEventListener('change', () => {
      if (field.reportValidity()) update(field.valueAsNumber);
    });
  };
  const manual = templateInfo(doc)?.adaptiveLayouts?.[section.id]?.[device];
  if (manual) {
    body.append(
      el(
        'p',
        'af-help',
        'Для этого экрана задано ручное расположение. Настройте блоки или верните автоматическую компоновку.',
      ),
    );
    body.append(
      button(
        'Вернуть автокомпоновку секции',
        () =>
          commit((d) => {
            const layouts = editTemplateInfo(d).adaptiveLayouts?.[section.id];
            if (layouts) delete layouts[device];
          }),
        'af-btn af-btn--ghost af-btn--sm',
      ),
    );
  } else {
    const key = device === 'tablet' ? 'tabletColumns' : 'mobileColumns';
    if (section.grid.frame || section.appearance?.layout !== 'flow') {
      number(
        body,
        'Колонки для этого экрана',
        adaptiveGrid(section, device, 0).columns,
        1,
        Math.min(
          24,
          device === 'tablet' ? section.grid.columns : adaptiveGrid(section, 'tablet', 0).columns,
        ),
        (value) =>
          commit((d) => {
            setSectionGrid(d, section.id, true);
            const grid = d.pages[index].grid;
            grid.responsive ??= {
              tabletColumns: Math.min(grid.columns, 12),
              mobileColumns: Math.min(grid.columns, 4),
            };
            grid.responsive[key] = value;
          }),
      );
    }
  }
  const mode = device === 'mobile' ? 'stack' : 'tablet';
  const ordered = orderedWidgets(section, mode);
  section.widgets.forEach((widget) => {
    const { group: block, body: fields } = settingsGroup(
      widget.title || widgetRegistry[widget.type].title,
      'section-property-group',
    );
    block.dataset.responsiveWidget = widget.id;
    block.dataset.setting = 'responsive-' + widget.id;
    block.open = opened.get(block.dataset.setting) ?? false;
    body.append(block);
    if (!manual) {
      const update = (key: 'width' | 'minHeight', value: number) =>
        commit((d) => {
          const target = d.pages[index].widgets.find((w) => w.id === widget.id)!;
          target.responsive ??= {};
          target.responsive[device] = { ...target.responsive[device], [key]: value };
        });
      number(
        fields,
        'Ширина блока, %',
        widget.responsive?.[device]?.width ??
          (device === 'tablet' && widget.position.width <= section.grid.columns / 2 ? 50 : 100),
        1,
        100,
        (v) => update('width', v),
      );
      number(
        fields,
        'Минимальная высота блока, px',
        widget.responsive?.[device]?.minHeight ?? 0,
        0,
        3200,
        (v) => update('minHeight', v),
      );
      number(
        fields,
        'Порядок блока',
        ordered.findIndex(({ id }) => id === widget.id) + 1,
        1,
        section.widgets.length,
        (value) =>
          commit((d) => {
            reorderWidget(d.pages[index], mode, widget.id, value - 1);
          }),
      );
    }
    fields.append(
      button(
        'Настроить блок',
        () => tools.editWidget(widget.id),
        'af-btn af-btn--ghost af-btn--sm',
      ),
    );
  });
  return { switcher, group };
}
