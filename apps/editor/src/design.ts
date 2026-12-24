import { elementDesign } from './element-design';
import { collectionEditor } from './collection-editor';
import { sectionThemeControls } from './section-theme-controls';
import { textTypography } from './text-typography';
import { layoutChooser } from './layout-chooser';
import { sectionVariant } from './layout/placement';
import { motionScenarios } from './scenarios';
import { compositionChooser, requestComposition } from './variants';
import { replaceComposition } from './sections';
import { getSectionTemplate, sectionTemplates, stylePresets } from './templates';
import { settingsGroup, el, button } from './ui';
import {
  inputField,
  textareaField,
  checkboxField,
  selectField as select,
  headingFieldValue,
} from './ui-fields';
import {
  widgetRegistry,
  type AFDocument,
  type Widget,
  type Section,
} from '@alabuga/framework/schema';
import { makeComposition } from '@alabuga/framework/compositions';
import { chooseAsset, cropControl } from './assets';
import { readImage } from './export';
import {
  applyStandardGrid,
  gridFrameFields,
  gridScopeControl,
  gridActionButtons,
} from './grid-settings';
import { applyInheritedGrid } from './document-grid';
import { applyGuideDraft } from './guide-controls';
import { sectionResponsive } from './section-responsive';
import type { ViewState } from './view-state';
type Change = () => void;
const themes = Object.fromEntries(
  stylePresets.flatMap((preset) => ('theme' in preset ? [[preset.theme, preset.title]] : [])),
);
function input(
  host: HTMLElement,
  label: string,
  value: string,
  update: (v: string) => void,
  multi = false,
) {
  return multi ? textareaField(host, label, value, update) : inputField(host, label, value, update);
}
function upload(
  host: HTMLElement,
  label: string,
  update: (src: string) => void,
  error: (s: string) => void,
) {
  host.append(
    button(
      'Выбрать из библиотеки',
      () => void chooseAsset(update),
      'af-btn af-btn--secondary af-btn--sm',
    ),
  );
  const i = inputField(host, label, '', () => {}, 'file');
  i.accept = 'image/png,image/jpeg,image/webp,image/gif';
  i.addEventListener('change', async () => {
    try {
      if (i.files?.[0]) update(await readImage(i.files[0]));
    } catch (e) {
      error((e as Error).message);
    }
  });
}
export function widgetDesign(
  host: HTMLElement,
  w: Widget,
  doc: AFDocument,
  changed: Change,
  error: (s: string) => void,
  refresh: Change = changed,
  editDocument?: (edit: (doc: AFDocument) => void) => boolean,
) {
  const update = (fn: () => void) => {
    fn();
    changed();
  };
  if (w.type === 'text' && doc.kind === 'page')
    textTypography(host, w, changed, refresh, doc, editDocument);
  elementDesign(host, w, doc, changed, refresh, editDocument);
  for (const [key, title] of [
    ['tabletOrder', 'Порядок на планшете'],
    ['mobileOrder', 'Порядок на телефоне'],
  ] as const) {
    const i = input(host, title, String(w[key] ?? 0), (v) =>
      update(() => (w[key] = Number(v))),
    ) as HTMLInputElement;
    (i.closest('label') as HTMLElement).dataset.propertyGroup = 'geometry';
    i.type = 'number';
    i.min = '0';
    i.max = '100';
  }
  const { group: motionDetails, body: motionHost } = settingsGroup(
    'Дополнительно: движение',
    'settings-disclosure section-property-group',
  );
  motionDetails.dataset.propertyGroup = 'behavior';
  motionDetails.dataset.setting = 'widget-motion';
  motionHost.classList.add('af-stack');
  host.append(motionDetails);
  const motion = w.motion ?? { effect: 'none', speed: 'normal', intensity: 'subtle', step: 0 };
  select(
    motionHost,
    'Эффект',
    motion.effect,
    {
      none: 'Без эффекта',
      fade: 'Появление',
      rise: 'Мягкий сдвиг',
      scale: 'Масштаб',
      sequence: 'Последовательность',
    },
    (v) =>
      update(() => {
        motion.effect = v as typeof motion.effect;
        w.motion = motion;
      }),
  );
  select(
    motionHost,
    'Темп',
    motion.speed,
    { fast: 'Быстрый', normal: 'Обычный', slow: 'Спокойный' },
    (v) =>
      update(() => {
        motion.speed = v as typeof motion.speed;
        w.motion = motion;
      }),
  );
  select(
    motionHost,
    'Интенсивность',
    motion.intensity,
    { subtle: 'Сдержанная', expressive: 'Выразительная' },
    (v) =>
      update(() => {
        motion.intensity = v as typeof motion.intensity;
        w.motion = motion;
      }),
  );
  if (doc.kind === 'presentation') {
    const i = input(motionHost, 'Шаг появления', String(motion.step), (v) =>
      update(() => {
        motion.step = Number(v);
        w.motion = motion;
      }),
    ) as HTMLInputElement;
    i.type = 'number';
    i.min = '0';
    i.max = '20';
  }
  if (w.type === 'image') {
    host.append(
      button(
        'Выбрать изображение',
        () =>
          void chooseAsset((src) => {
            w.src = src;
            refresh();
          }),
        'af-btn af-btn--secondary',
      ),
    );
    (host.lastElementChild as HTMLElement).dataset.propertyGroup = 'content';
    const crops = el('div');
    host.append(crops);
    const points = {
      center: { x: 50, y: 50 },
      top: { x: 50, y: 0 },
      bottom: { x: 50, y: 100 },
      left: { x: 0, y: 50 },
      right: { x: 100, y: 50 },
    };
    const drawCrops = () => {
      crops.replaceChildren();
      const image = document.querySelector<HTMLImageElement>(
          `#canvas [data-widget-id="${w.id}"] img,.ai-preview [data-widget-id="${w.id}"] img`,
        ),
        rect = image?.getBoundingClientRect(),
        ratio = rect?.height ? rect.width / rect.height : 4 / 3;
      cropControl(
        crops,
        w.src,
        w.focalPoint ?? points[w.focal ?? 'center'],
        (p) => update(() => (w.focalPoint = p)),
        'Кадр на компьютере',
        { fit: w.fit, aspectRatio: ratio },
      );
      if (doc.kind === 'page')
        cropControl(
          crops,
          w.src,
          w.mobileFocalPoint ?? w.focalPoint ?? points[w.focal ?? 'center'],
          (p) => update(() => (w.mobileFocalPoint = p)),
          'Кадр на телефоне',
          { fit: w.fit, aspectRatio: 4 / 3 },
        );
      else
        crops.append(
          el(
            'p',
            'af-help',
            'У презентации один кадр на всех экранах: слайд масштабируется целиком.',
          ),
        );
    };
    drawCrops();
    select(
      host,
      'Точка кадрирования',
      w.focal ?? 'center',
      { center: 'Центр', top: 'Верх', bottom: 'Низ', left: 'Слева', right: 'Справа' },
      (v) => {
        w.focal = v as typeof w.focal;
        delete w.focalPoint;
        changed();
        drawCrops();
      },
    );
  }
  if (w.type === 'table')
    select(
      host,
      'Оформление таблицы',
      w.variant ?? 'legacy',
      { legacy: 'Исходная', corporate: 'Фирменная', striped: 'Полосы', minimal: 'Минимальная' },
      (v) => update(() => (w.variant = v === 'legacy' ? undefined : (v as typeof w.variant))),
    );
  if (w.type === 'quote') {
    for (const control of [
      input(host, 'Цитата', w.text, (v) => update(() => (w.text = v)), true),
      input(host, 'Автор', w.author, (v) => update(() => (w.author = v))),
    ])
      (control.closest('label') as HTMLElement).dataset.propertyGroup = 'content';
  }
  if (w.type === 'button') {
    const label = input(host, 'Текст кнопки', w.label, (v) => update(() => (w.label = v)));
    (label.closest('label') as HTMLElement).dataset.propertyGroup = 'content';
    select(
      host,
      'Вариант кнопки',
      w.variant,
      { primary: 'Основная', secondary: 'Вторичная' },
      (v) => update(() => (w.variant = v as typeof w.variant)),
    );
    const targets = el('div');
    const draw = () => {
      targets.replaceChildren();
      const a = w.action;
      if (a.type === 'link') {
        input(targets, 'Адрес действия', a.href, (v) => update(() => (a.href = v)));
        select(
          targets,
          'Открывать ссылку',
          a.target ?? '_self',
          { _self: 'В текущей вкладке', _blank: 'В новой вкладке' },
          (v) =>
            update(() => {
              a.target = v as '_self' | '_blank';
            }),
        );
      } else if ('target' in a) {
        const options = Object.fromEntries(
          (a.type === 'modal' ? (doc.modals ?? []) : doc.pages).map((p, i) => [
            p.id,
            p.title || `Секция ${i + 1}`,
          ]),
        );
        select(targets, 'Цель действия', a.target, options, (v) => {
          update(() => (a.target = v));
          draw();
        });
        if (a.type === 'modal' && editDocument) {
          const modal = doc.modals?.find((entry) => entry.id === a.target);
          if (modal) modalFields(targets, modal, editDocument);
        }
      }
    };
    select(
      host,
      'Действие',
      w.action.type,
      {
        link: 'Открыть ссылку',
        [doc.kind === 'page' ? 'section' : 'slide']: doc.kind === 'page' ? 'К секции' : 'К слайду',
        modal: 'Открыть окно',
      },
      (v) => {
        if (v === 'link') w.action = { type: 'link', href: 'https://example.com' };
        else {
          const target = v === 'modal' ? doc.modals?.[0]?.id : doc.pages[0].id;
          if (!target) {
            error('Сначала создайте окно в настройках документа.');
            return;
          }
          w.action = { type: v as 'modal' | 'section' | 'slide', target };
        }
        draw();
        changed();
      },
    );
    (host.lastElementChild as HTMLElement).dataset.propertyGroup = 'content';
    targets.dataset.propertyGroup = 'content';
    host.append(targets);
    draw();
  }
  if (w.type === 'cards' || w.type === 'gallery') {
    collectionEditor(host, w, changed, (group, item) => {
      if ('title' in item) {
        const heading = input(group, 'Заголовок карточки', item.title, (v) =>
          update(() => (item.title = v)),
        );
        const text = input(
          group,
          'Текст карточки',
          item.text,
          (v) => update(() => (item.text = v)),
          true,
        );
        (text as HTMLTextAreaElement).rows = 3;
        text.classList.add('af-textarea--sm');
        for (const [control, title] of [
          [heading, 'Заголовок'],
          [text, 'Описание'],
        ] as const) {
          const label = control.closest<HTMLElement>('label')!;
          label.dataset.explained = 'true';
          label.querySelector<HTMLElement>('.af-label')!.textContent = title;
        }
      } else {
        input(
          group,
          'Адрес изображения галереи',
          item.src.startsWith('data:') ? '' : item.src,
          (v) => update(() => (item.src = v)),
        );
        upload(group, 'Загрузить в галерею', (src) => update(() => (item.src = src)), error);
        input(group, 'Описание изображения галереи', item.alt, (v) => update(() => (item.alt = v)));
        input(group, 'Подпись галереи', item.caption, (v) => update(() => (item.caption = v)));
      }
    });
  }
}

type SlideTools = {
  device?: ViewState['device'];
  setDevice?: (device: ViewState['device']) => void;
  editWidget: (id: string) => void;
  addTemplate: () => void;
  preview: () => void;
  fit?: () => void;
  fitAll?: () => void;
  saveComposition: () => void;
  unplaced: (host: HTMLElement) => void;
  warning: (message: string) => void;
  notice?: (message: string) => void;
  discardGrid: () => void;
  gridScope?: (edit: (doc: AFDocument) => void, local: boolean) => boolean;
  signal: AbortSignal;
};
export function sectionDesign(
  host: HTMLElement,
  doc: AFDocument,
  index: number,
  commit: (edit: (d: AFDocument) => void) => boolean,
  tools: SlideTools & { sectionExtras: HTMLElement },
) {
  const page = doc.pages[index];
  const opened = new Map<string, boolean>();
  if (host.dataset.designSection === page.id)
    for (const group of host.querySelectorAll<HTMLDetailsElement>('details[data-setting]'))
      opened.set(group.dataset.setting!, group.open);
  host.dataset.designSection = page.id;
  if (doc.kind === 'presentation') {
    slideDesign(host, doc, index, commit, tools, opened);
    return;
  }
  host.replaceChildren();
  const structure = designGroup(host, 'structure', 'Размер и расположение', opened, true),
    style = designGroup(host, 'style', 'Оформление секции', opened, true),
    extras = tools.sectionExtras;
  extras.replaceChildren();
  const appearance = structuredClone(
    page.appearance ?? makeComposition('blank', doc.kind).appearance!,
  );
  const apply = () => commit((d) => (d.pages[index].appearance = structuredClone(appearance)));
  const background = designGroup(host, 'section-background', 'Фон', opened);
  if (appearance.background) {
    cropControl(
      background,
      appearance.background,
      appearance.focalPoint,
      (p) => {
        appearance.focalPoint = p;
        apply();
      },
      'Кадр фона',
    );
    cropControl(
      background,
      appearance.background,
      appearance.mobileFocalPoint,
      (p) => {
        appearance.mobileFocalPoint = p;
        apply();
      },
      'Кадр фона на телефоне',
    );
  }
  select(style, 'Фирменная тема', page.appearance?.theme ?? 'light', themes, (v) => {
    appearance.theme = v as typeof appearance.theme;
    if (appearance.backgroundPlacement)
      appearance.backgroundPlacement = v === 'image' ? 'full' : 'none';
    apply();
  });
  sectionThemeControls(style, doc, index, commit);
  select(
    structure,
    'Высота секции',
    page.appearance?.layout ?? 'fixed',
    { flow: 'По содержимому', fixed: 'Фиксированная сетка' },
    (v) => {
      appearance.layout = v as typeof appearance.layout;
      apply();
    },
  );
  select(
    structure,
    'Расстояния между элементами',
    appearance.spacing,
    { compact: 'Компактно', normal: 'Обычно', generous: 'Просторно' },
    (v) => {
      appearance.spacing = v as typeof appearance.spacing;
      apply();
    },
  );
  select(
    structure,
    'Ширина содержимого',
    appearance.width,
    { wide: 'Широкая', narrow: 'Узкая' },
    (v) => {
      appearance.width = v as typeof appearance.width;
      apply();
    },
  );
  select(
    background,
    'Декор',
    appearance.decoration,
    { none: 'Нет', orbit: 'Окружность', lines: 'Линии' },
    (v) => {
      appearance.decoration = v as typeof appearance.decoration;
      apply();
    },
  );
  const bg = input(
    background,
    'Фоновое изображение',
    appearance.background?.startsWith('data:') ? '' : (appearance.background ?? ''),
    (v) => {
      appearance.background = v || undefined;
    },
  );
  bg.addEventListener('change', apply);
  upload(
    background,
    'Загрузить фон',
    (src) => {
      appearance.background = src;
      delete appearance.backgroundId;
      appearance.backgroundPlacement = 'full';
      appearance.theme = 'image';
      apply();
    },
    (s) => {
      const error = el('p', 'af-error', s);
      background.append(error);
    },
  );
  select(
    background,
    'Кадрирование фона',
    appearance.focal,
    { center: 'Центр', top: 'Верх', bottom: 'Низ', left: 'Слева', right: 'Справа' },
    (v) => {
      appearance.focal = v as typeof appearance.focal;
      apply();
    },
  );
  select(
    background,
    'Затемнение',
    appearance.shade,
    { medium: 'Среднее', strong: 'Сильное' },
    (v) => {
      appearance.shade = v as typeof appearance.shade;
      apply();
    },
  );
  sectionTemplatesControls(structure, page, doc.kind, commit, tools);
  motionScenarios(
    designGroup(extras, 'section-motion', 'Сценарий внимания', opened, true),
    doc,
    index,
    commit,
  );
  const navigation = el('div', 'section-settings-tabs');
  navigation.setAttribute('role', 'tablist');
  navigation.setAttribute('aria-label', 'Настройки секции');
  const structurePanel = el('div', 'section-settings-panel');
  const stylePanel = el('div', 'section-settings-panel');
  const responsive = tools.setDevice
    ? sectionResponsive(
        doc,
        index,
        commit,
        {
          device: tools.device ?? 'desktop',
          setDevice: tools.setDevice,
          editWidget: tools.editWidget,
        },
        opened,
      )
    : undefined;
  if (responsive) structurePanel.append(responsive.group);
  structurePanel.append(structure.parentElement!);
  stylePanel.append(style.parentElement!, background.parentElement!);
  const advanced = host.parentElement?.querySelector<HTMLElement>('.advanced-grid');
  const controls = new Map<string, HTMLButtonElement>();
  const activate = (key: string) => {
    host.dataset.sectionTab = key;
    structurePanel.hidden = key !== 'properties';
    stylePanel.hidden = key !== 'style';
    if (advanced) advanced.hidden = key !== 'properties';
    extras.hidden = key !== 'properties';
    for (const [name, control] of controls) {
      control.setAttribute('aria-selected', String(name === key));
      control.tabIndex = name === key ? 0 : -1;
    }
  };
  for (const [key, title, panel] of [
    ['properties', 'Свойства', structurePanel],
    ['style', 'Стиль', stylePanel],
  ] as const) {
    const control = button(title, () => activate(key), 'af-btn af-btn--clear section-settings-tab');
    control.id = 'section-tab-' + key;
    panel.id = 'section-panel-' + key;
    control.setAttribute('role', 'tab');
    control.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', control.id);
    controls.set(key, control);
    navigation.append(control);
    control.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next =
        event.key === 'Home'
          ? 'properties'
          : event.key === 'End'
            ? 'style'
            : key === 'properties'
              ? 'style'
              : 'properties';
      activate(next);
      controls.get(next)!.focus();
    });
  }
  if (responsive) host.append(responsive.switcher);
  host.append(navigation, structurePanel, stylePanel);
  activate(host.dataset.sectionTab === 'style' ? 'style' : 'properties');
}

function sectionTemplatesControls(
  host: HTMLElement,
  page: Section,
  kind: AFDocument['kind'],
  commit: (edit: (doc: AFDocument) => void) => boolean,
  tools: SlideTools,
) {
  const initial = page.composition ?? 'blank';
  const options = Object.fromEntries(
    sectionTemplates(kind).map((entry) => [entry.key, entry.title]),
  );
  if (!Object.hasOwn(options, initial)) options[initial] = 'Текущая композиция';
  const apply = (template: ReturnType<typeof getSectionTemplate>, park?: boolean) =>
    commit((doc) => replaceComposition(doc, page.id, template, park));
  const selector = select(
    host,
    kind === 'page' ? 'Шаблон секции' : 'Шаблон слайда',
    initial,
    options,
    (key) => {
      if (key === initial) return;
      requestComposition(
        page,
        getSectionTemplate(kind, key),
        apply,
        tools.warning,
        tools.signal,
        () => {
          selector.value = initial;
          selector.dispatchEvent(new Event('change', { bubbles: true }));
        },
      );
    },
  );
  const templateActions = el('div', 'section-template-actions');
  host.append(templateActions);
  compositionChooser(templateActions, page, kind, apply, tools.warning, tools.signal);
  layoutChooser(
    templateActions,
    page,
    kind,
    (variant) =>
      commit((doc) => {
        const index = doc.pages.findIndex(({ id }) => id === page.id);
        if (index < 0) throw new Error('Раздел уже удалён.');
        doc.pages[index] = sectionVariant(kind, doc.pages[index], variant);
      }),
    tools.signal,
  );
  if (page.widgets.length)
    host.append(
      button('Сохранить как композицию', tools.saveComposition, 'af-btn af-btn--ghost af-btn--sm'),
    );
  tools.unplaced(host);
}

function designGroup(
  host: HTMLElement,
  key: string,
  title: string,
  opened: ReadonlyMap<string, boolean>,
  initiallyOpen = false,
) {
  const { group, body } = settingsGroup(title, 'section-property-group');
  group.dataset.setting = key;
  group.open = opened.get(key) ?? initiallyOpen;
  host.append(group);
  return body;
}
function modalFields(
  host: HTMLElement,
  modal: NonNullable<AFDocument['modals']>[number],
  commit: (edit: (d: AFDocument) => void) => boolean,
) {
  const title = input(host, 'Название окна', modal.title, () => {}),
    text = input(host, 'Текст окна', modal.text, () => {}, true);
  const save = () =>
    commit((d) => {
      const m = d.modals!.find((m) => m.id === modal.id)!;
      m.title = title.value;
      m.text = text.value;
    });
  title.addEventListener('change', save);
  text.addEventListener('change', save);
}

export function modalSettings(
  host: HTMLElement,
  doc: AFDocument,
  commit: (edit: (d: AFDocument) => void) => boolean,
) {
  for (const modal of doc.modals ?? []) {
    modalFields(host, modal, commit);
    host.append(
      button(
        'Удалить окно',
        () =>
          commit((d) => {
            d.modals = d.modals?.filter((m) => m.id !== modal.id);
          }),
        'af-btn af-btn--ghost af-btn--sm',
      ),
    );
  }
  host.append(
    button(
      'Добавить окно',
      () =>
        commit((d) => {
          (d.modals ??= []).push({
            id: 'modal-' + crypto.randomUUID(),
            title: 'Новое окно',
            text: 'Добавьте содержание.',
          });
        }),
      'af-btn af-btn--ghost af-btn--sm',
    ),
  );
}

function slideHeadingSettings(
  host: HTMLElement,
  page: Section,
  index: number,
  commit: (edit: (d: AFDocument) => void) => boolean,
) {
  const value = headingFieldValue(page.title),
    title = input(host, 'Заголовок слайда', value, () => {});
  title.maxLength = 200;
  title.addEventListener('change', () => {
    if (title.value !== value) commit((d) => (d.pages[index].title = title.value));
  });
}

function slideDesign(
  host: HTMLElement,
  doc: AFDocument,
  index: number,
  commit: (edit: (d: AFDocument) => void) => boolean,
  tools: SlideTools,
  opened: ReadonlyMap<string, boolean>,
) {
  const page = doc.pages[index];
  const active = host.dataset.slideTab ?? 'structure';
  host.replaceChildren();

  const nav = el('div', 'slide-settings-tabs');
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', 'Настройки слайда');
  host.append(nav);
  const tabs = new Map<string, HTMLButtonElement>(),
    panels = new Map<string, HTMLElement>();
  const activate = (id: string) => {
    host.dataset.slideTab = id;
    tabs.forEach((b, key) => {
      b.setAttribute('aria-selected', String(key === id));
      b.classList.toggle('af-btn--ghost', key !== id);
      b.tabIndex = key === id ? 0 : -1;
    });
    panels.forEach((p, key) => (p.hidden = key !== id));
  };
  for (const [id, title] of [
    ['structure', 'Структура'],
    ['background', 'Оформление'],
    ['behavior', 'Поведение'],
  ]) {
    const tab = button(
      title,
      () => activate(id),
      'af-btn af-btn--clear af-btn--sm slide-settings-tab',
    );
    tab.id = 'slide-tab-' + id;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', 'slide-panel-' + id);
    nav.append(tab);
    tabs.set(id, tab);
    const panel = el('div', 'slide-settings-panel');
    panel.id = 'slide-panel-' + id;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    host.append(panel);
    panels.set(id, panel);
    tab.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const keys = [...tabs.keys()],
        current = keys.indexOf(id),
        next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? keys.length - 1
              : (current + (e.key === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length;
      activate(keys[next]);
      tabs.get(keys[next])!.focus();
    });
  }
  activate(active);
  const structure = panels.get('structure')!,
    background = panels.get('background')!,
    behavior = designGroup(
      panels.get('behavior')!,
      'slide-behavior',
      'Поведение слайда',
      opened,
      true,
    );
  const main = designGroup(structure, 'slide-structure', 'Основные настройки', opened, true);
  slideHeadingSettings(main, page, index, commit);
  sectionTemplatesControls(main, page, doc.kind, commit, tools);
  main.append(
    button('Добавить слайд по шаблону', tools.addTemplate, 'af-btn af-btn--secondary af-btn--sm'),
  );
  const { group: grid, body: gridBody } = settingsGroup(
    'Сетка и размеры',
    'slide-grid section-property-group',
  );
  grid.dataset.setting = 'slide-grid';
  grid.open = opened.get('slide-grid') ?? false;

  const form = el('form', 'af-stack settings-grid-body');
  form.dataset.gridDraft = 'true';
  let gridTimer: ReturnType<typeof setTimeout>;
  const feedback = el('p', 'af-help');
  feedback.setAttribute('role', 'status');
  feedback.setAttribute('aria-live', 'polite');
  form.addEventListener('input', (event) => {
    if ((event.target as HTMLElement).closest('[data-guide-settings]')) return;
    form.dataset.dirty = 'true';
    feedback.classList.remove('af-error');
    feedback.textContent = '';
    clearTimeout(gridTimer);
    gridTimer = setTimeout(() => {
      if (form.isConnected && form.checkValidity()) form.requestSubmit();
    }, 220);
  });
  form.addEventListener(
    'invalid',
    (event) => {
      const field = event.target as HTMLInputElement;
      feedback.classList.add('af-error');
      feedback.textContent =
        (field.closest('label')?.textContent ?? 'Поле') + ': ' + field.validationMessage;
    },
    true,
  );
  const draft = structuredClone(page.grid);
  const basics = el('div', 'settings-grid');
  form.append(basics);
  gridScopeControl(form, doc, index, tools.gridScope ?? commit);
  for (const [key, label, min, max] of [
    ['columns', 'Колонки', 1, 24],
    ['rowHeight', 'Строка, px', 32, 160],
    ['gap', 'Отступ, px', 0, 48],
  ] as const) {
    const field = input(
      basics,
      label,
      String(draft[key]),
      (v) => (draft[key] = Number(v)),
    ) as HTMLInputElement;
    field.type = 'number';
    field.min = String(min);
    field.max = String(max);
    field.required = true;
  }
  gridFrameFields(form, draft, doc.kind);
  const gridActions = el('div', 'settings-actions');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(gridTimer);
    let issue = '';
    const applied = commit((d) => {
      try {
        applyInheritedGrid(d, index, draft);
        applyGuideDraft(d, index, form);
      } catch (error) {
        issue = (error as Error).message;
        throw error;
      }
    });
    form.dataset.applied = String(applied);
    if (!applied) {
      feedback.classList.add('af-error');
      feedback.textContent =
        issue || 'Сетка не применена. Проверьте параметры и повторите действие.';
    }
  });
  gridActions.append(
    ...gridActionButtons(
      () => {
        clearTimeout(gridTimer);
        tools.discardGrid();
      },
      () => {
        clearTimeout(gridTimer);
        commit((d) => applyStandardGrid(d, index));
      },
    ),
  );
  form.append(gridActions, feedback);
  gridBody.append(form);
  structure.append(grid);
  const elements = designGroup(structure, 'slide-elements', 'Элементы слайда', opened, true);
  if (!page.widgets.length)
    elements.append(el('p', 'af-help', 'Слайд пока пуст. Выберите шаблон или добавьте блок.'));
  page.widgets.forEach((w, i) => {
    const row = el('div', 'slide-element');
    const size = el(
      'span',
      'af-help',
      `${w.position.width}×${w.position.height} · колонка ${w.position.col}, строка ${w.position.row}`,
    );
    row.append(
      button(
        `${i + 1}. ${w.title || widgetRegistry[w.type].title}`,
        () => tools.editWidget(w.id),
        'af-btn af-btn--ghost af-btn--sm',
      ),
      size,
    );
    elements.append(row);
  });
  const appearance = structuredClone(
    page.appearance ?? makeComposition('blank', 'presentation').appearance!,
  );
  appearance.layout = 'fixed';
  const apply = () => commit((d) => (d.pages[index].appearance = structuredClone(appearance)));
  const chrome = structuredClone(page.chrome ?? {}),
    applyChrome = () => commit((d) => (d.pages[index].chrome = structuredClone(chrome)));
  for (const [scope, label, action] of [
    ['Этот слайд', 'Подобрать фон и размещение', tools.fit],
    ['Все слайды', 'Подобрать оформление всей презентации', tools.fitAll],
  ] as const) {
    if (!action) continue;
    const group = el('fieldset', 'block-editor');
    group.append(el('legend', '', scope), button(label, action));
    background.append(group);
  }
  const current = designGroup(background, 'slide-appearance', 'Оформление слайда', opened, true);
  const slideBackground = designGroup(background, 'slide-background', 'Фон', opened);
  const { group: chromeGroup, body: chromeSettings } = settingsGroup(
    'Подпись и номер слайда',
    'section-property-group',
  );
  chromeGroup.dataset.setting = 'slide-chrome';
  chromeGroup.open = opened.get('slide-chrome') ?? false;
  const header = el('fieldset', 'block-editor');
  header.append(el('legend', '', 'Подпись презентации'));
  chromeSettings.append(header);
  checkboxField(header, 'Показывать подпись презентации', chrome.header?.visible !== false, (v) => {
    chrome.header = { ...chrome.header, visible: v };
    applyChrome();
  });
  const headerText = input(header, 'Текст подписи', chrome.header?.text ?? '', () => {});
  headerText.maxLength = 240;
  headerText.placeholder = 'АЛАБУГА / ' + doc.title;
  headerText.addEventListener('change', () => {
    chrome.header = { ...chrome.header, text: headerText.value.trim() || undefined };
    applyChrome();
  });
  const numbering = el('fieldset', 'block-editor');
  numbering.append(el('legend', '', 'Нумерация страниц'));
  chromeSettings.append(numbering);
  checkboxField(numbering, 'Показывать номер страницы', chrome.number?.visible !== false, (v) => {
    chrome.number = { ...chrome.number, visible: v };
    applyChrome();
  });
  const pageNumber = input(numbering, 'Номер страницы', chrome.number?.value ?? '', () => {});
  pageNumber.maxLength = 20;
  pageNumber.placeholder = String(index + 1).padStart(2, '0');
  pageNumber.addEventListener('change', () => {
    chrome.number = { ...chrome.number, value: pageNumber.value.trim() || undefined };
    applyChrome();
  });
  select(
    numbering,
    'Формат номера',
    chrome.number?.format ?? 'padded',
    { padded: '01, 02, 03', plain: '1, 2, 3', total: '1 / всего слайдов' },
    (v) => {
      chrome.number = {
        ...chrome.number,
        format: v as NonNullable<typeof chrome.number>['format'],
      };
      applyChrome();
    },
  );
  select(
    numbering,
    'Положение номера',
    chrome.number?.position ?? 'right',
    { left: 'Слева внизу', center: 'По центру внизу', right: 'Справа внизу' },
    (v) => {
      chrome.number = {
        ...chrome.number,
        position: v as NonNullable<typeof chrome.number>['position'],
      };
      applyChrome();
    },
  );
  select(
    numbering,
    'Фон номера страницы',
    chrome.number?.background ?? 'transparent',
    {
      transparent: 'Без фона',
      white: 'Белый',
      ink: 'Тёмно-синий',
      blue: 'Фирменный синий',
      light: 'Светло-голубой',
    },
    (v) => {
      chrome.number = {
        ...chrome.number,
        background: v as NonNullable<typeof chrome.number>['background'],
      };
      applyChrome();
    },
  );
  select(
    numbering,
    'Цвет текста номера страницы',
    chrome.number?.color ?? 'inherit',
    {
      inherit: 'Из темы',
      ink: 'Тёмно-синий',
      blue: 'Фирменный синий',
      white: 'Белый',
      muted: 'Второстепенный',
    },
    (v) => {
      chrome.number = { ...chrome.number, color: v as NonNullable<typeof chrome.number>['color'] };
      applyChrome();
    },
  );
  if (appearance.background)
    cropControl(
      slideBackground,
      appearance.background,
      appearance.focalPoint,
      (p) => {
        appearance.focalPoint = p;
        apply();
      },
      'Кадр фона',
    );
  select(
    current,
    'Фон слайда',
    appearance.theme,
    {
      light: 'Светлый',
      contrast: 'Тёмный фирменный',
      accent: 'Синий фирменный',
      image: 'Изображение',
    },
    (v) => {
      appearance.theme = v as typeof appearance.theme;
      if (appearance.backgroundPlacement)
        appearance.backgroundPlacement = v === 'image' ? 'full' : 'none';
      apply();
    },
  );
  sectionThemeControls(current, doc, index, commit);
  select(
    slideBackground,
    'Декор',
    appearance.decoration,
    { none: 'Нет', orbit: 'Окружность', lines: 'Линии' },
    (v) => {
      appearance.decoration = v as typeof appearance.decoration;
      apply();
    },
  );
  const bg = input(
    slideBackground,
    'Фоновое изображение',
    appearance.background?.startsWith('data:') ? '' : (appearance.background ?? ''),
    () => {},
  );
  bg.addEventListener('change', () => {
    appearance.background = bg.value || undefined;
    delete appearance.backgroundId;
    appearance.backgroundPlacement = bg.value ? 'full' : 'none';
    if (bg.value) appearance.theme = 'image';
    apply();
  });
  upload(
    slideBackground,
    'Загрузить фон',
    (src) => {
      appearance.background = src;
      delete appearance.backgroundId;
      appearance.backgroundPlacement = 'full';
      appearance.theme = 'image';
      apply();
    },
    (s) => slideBackground.append(el('p', 'af-error', s)),
  );
  if (appearance.background) {
    slideBackground.append(
      el(
        'p',
        'af-help',
        appearance.background.startsWith('data:')
          ? 'Изображение встроено в проект.'
          : 'Изображение задано ссылкой.',
      ),
      button(
        'Убрать изображение',
        () => {
          delete appearance.background;
          delete appearance.backgroundId;
          appearance.backgroundPlacement = 'none';
          appearance.theme = 'light';
          apply();
        },
        'af-btn af-btn--ghost af-btn--sm',
      ),
    );
  }
  select(
    slideBackground,
    'Кадрирование фона',
    appearance.focal,
    { center: 'Центр', top: 'Верх', bottom: 'Низ', left: 'Слева', right: 'Справа' },
    (v) => {
      appearance.focal = v as typeof appearance.focal;
      apply();
    },
  );
  select(
    slideBackground,
    'Затемнение',
    appearance.shade,
    { medium: 'Среднее', strong: 'Сильное' },
    (v) => {
      appearance.shade = v as typeof appearance.shade;
      apply();
    },
  );
  background.append(chromeGroup);
  motionScenarios(behavior, doc, index, commit);
  select(
    behavior,
    'Переход слайда',
    page.transition ?? 'none',
    { none: 'Без эффекта', fade: 'Растворение', slide: 'Сдвиг' },
    (v) => commit((d) => (d.pages[index].transition = v as Section['transition'])),
  );
  select(
    behavior,
    'Показ элементов',
    page.widgets.some((w) => w.motion?.step) ? 'steps' : 'all',
    { all: 'Все сразу', steps: 'По шагам' },
    (v) =>
      commit((d) =>
        d.pages[index].widgets.forEach((w, i) => {
          w.motion = {
            effect: w.motion?.effect ?? 'fade',
            speed: w.motion?.speed ?? 'normal',
            intensity: w.motion?.intensity ?? 'subtle',
            step: v === 'all' ? 0 : i,
          };
        }),
      ),
  );
  behavior.append(
    el(
      'p',
      'af-help',
      '«Далее» раскрывает следующий шаг, затем переключает слайд. «Назад» возвращает предыдущий шаг. Автоматического перелистывания нет.',
    ),
  );
  const { group: advanced, body: advancedBody } = settingsGroup(
    'Дополнительно: шаги и эффекты',
    'settings-disclosure section-property-group',
  );
  advanced.dataset.setting = 'slide-motion';
  advanced.open = opened.get('slide-motion') ?? false;
  behavior.append(advanced);
  page.widgets.forEach((w, i) => {
    const group = el('fieldset', 'block-editor');
    group.append(el('legend', '', `${i + 1}. ${w.title || widgetRegistry[w.type].title}`));
    const motion = w.motion ?? {
      effect: 'none' as const,
      speed: 'normal' as const,
      intensity: 'subtle' as const,
      step: 0,
    };
    const step = input(
      group,
      'Шаг: ' + (w.title || widgetRegistry[w.type].title),
      String(motion.step),
      () => {},
    ) as HTMLInputElement;
    step.type = 'number';
    step.min = '0';
    step.max = '20';
    step.required = true;
    step.addEventListener('change', () => {
      if (step.reportValidity())
        commit((d) => {
          d.pages[index].widgets[i].motion = { ...motion, step: Number(step.value) };
        });
    });
    select(
      group,
      'Эффект: ' + (w.title || widgetRegistry[w.type].title),
      motion.effect,
      {
        none: 'Нет',
        fade: 'Появление',
        rise: 'Сдвиг',
        scale: 'Масштаб',
        sequence: 'Последовательность',
      },
      (v) =>
        commit((d) => {
          d.pages[index].widgets[i].motion = {
            ...motion,
            effect: v as NonNullable<Widget['motion']>['effect'],
          };
        }),
    );
    advancedBody.append(group);
  });
  behavior.append(button('Посмотреть этот слайд', tools.preview, 'af-btn'));
}
