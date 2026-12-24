import './styles/editor';
import { dialogFrame, el, button as frameworkButton } from './ui';
import { mountControls, disposeControls } from './component-lifecycle';
import { inputField } from './ui-fields';
import { storageDialog } from './storage-dialog';
import { renderDocument } from './framework-adapter';
import { type DocumentController, type AFDocument } from '@alabuga/framework';
import { brandAssets } from '@alabuga/framework/brand';
import { createDocumentFromTemplate, documentTemplates } from './templates';
import { compositionPreview } from './composition-preview';
import { mountEditor } from './main';
import { downloadCopyLabel } from './editor-shell';
import * as storage from './storage';
import { download, projectFilename } from './export';
import { readProjectFile } from './project-file';
import { documentSurface } from './document-surface';
import { readViewState, writeViewState, deviceWidth } from './view-state';
const openAI: typeof import('./ai/panel').openAI = (...args) =>
  import('./ai/panel').then((m) => m.openAI(...args));
import { draftDocument } from '@alabuga/ai/contracts';
import { installRequestedProjects } from './install-projects';
import { recordTutorialPreview } from './tutorial';
import { actionIcon, type ActionIcon } from './action-icons';

const root = document.querySelector<HTMLElement>('#builder')!;
function button(...args: Parameters<typeof frameworkButton>) {
  const control = frameworkButton(...args);
  control.classList.add('project-control');
  return control;
}
const galleryPreferences = new Map<
  boolean,
  { kind: 'all' | AFDocument['kind']; query: string; sort: string }
>();
history.scrollRestoration = 'manual';
let route = '',
  dispose = () => {},
  leave: undefined | (() => Promise<boolean>),
  routing = false;
const go = (path: string) => {
  location.hash = path;
};
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
function notice(text: string, action?: () => void) {
  document.querySelector('.product-toast')?.remove();
  const n = el('div', 'af-alert af-alert--info af-alert--accessible product-toast project-notice');
  n.setAttribute('role', 'status');
  n.append(el('span', 'af-alert__text', text));
  if (action) n.append(button('Отменить', action, 'af-btn af-btn--secondary'));
  n.append(button('Закрыть', () => n.remove(), 'af-btn af-btn--ghost'));
  document.body.append(n);
}
function styleProjectDialog(frame: HTMLDialogElement, subtitle?: string) {
  frame.classList.add('project-dialog-frame');
  frame.querySelectorAll('.af-btn').forEach((control) => control.classList.add('project-control'));
  const heading = frame.querySelector<HTMLElement>('.af-dialog__title');
  if (heading && subtitle) {
    const group = el('div', 'project-dialog-heading');
    heading.replaceWith(group);
    group.append(heading, el('p', 'project-dialog-subtitle', subtitle));
  }
}
function dialog(
  title: string,
  returnFocus?: () => HTMLElement | null | undefined,
  subtitle?: string,
) {
  const result = dialogFrame(title, 'product-dialog project-dialog-frame', returnFocus);
  styleProjectDialog(result.dialog, subtitle);
  return result;
}
function importDialog(returnFocus: HTMLElement) {
  const { dialog: d, body } = dialog(
    'Импорт проекта',
    () => returnFocus,
    'Выберите переносимый файл проекта в формате JSON.',
  );
  const form = el('form', 'project-import-form'),
    drop = el('label', 'project-import-drop'),
    input = el('input', 'af-input project-file-input'),
    error = el('p', 'product-error');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.setAttribute('aria-label', 'Файл проекта');
  drop.append(actionIcon('upload'), el('strong', '', 'Выберите файл проекта'), input);
  error.setAttribute('role', 'alert');
  form.id = `project-import-${crypto.randomUUID()}`;
  form.append(
    drop,
    el(
      'p',
      'project-dialog-note',
      'Переносимый JSON сохраняет документ и материалы. После импорта откроется отдельный редактируемый проект.',
    ),
    error,
  );
  const submit = button('Импортировать', () => {}, 'af-btn project-primary');
  submit.type = 'submit';
  submit.setAttribute('form', form.id);
  const actions = el('div', 'af-dialog__actions library-dialog-actions project-dialog-actions');
  actions.append(
    button('Отмена', () => d.close(), 'af-btn af-btn--ghost project-neutral'),
    submit,
  );
  body.append(form);
  d.append(actions);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!input.files?.length) {
      error.textContent = 'Выберите JSON-файл.';
      input.focus();
      return;
    }
    submit.disabled = true;
    error.textContent = '';
    void (async () => {
      try {
        const doc = await readProjectFile(input);
        if (!doc || !d.open) return;
        const id = crypto.randomUUID();
        await storage.saveProject(id, doc);
        d.close();
        go('/edit/' + id);
      } catch (e) {
        error.textContent = errorText(e);
      } finally {
        submit.disabled = false;
      }
    })();
  });
}
function samplesDialog(returnFocus: HTMLElement) {
  const { dialog: d, body } = dialog(
    'Образцы проектов',
    () => returnFocus,
    'Выберите готовую структуру для нового проекта.',
  );
  d.classList.add('project-dialog-wide');
  const list = el('div', 'project-sample-list');
  const previews: ReturnType<typeof compositionPreview>[] = [];
  for (const kind of ['page', 'presentation'] as const) {
    for (const template of documentTemplates(kind).filter((entry) =>
      ['example', 'showcase'].includes(entry.key),
    )) {
      const doc = createDocumentFromTemplate(kind, template.id);
      const row = el('div', 'project-sample-row'),
        preview = el('div', 'project-sample-preview'),
        info = el('div', 'project-sample-info');
      const section = structuredClone(
        doc.pages.find((page) => !['header', 'footer'].includes(page.role ?? '')) ?? doc.pages[0],
      );
      section.widgets.forEach((widget) => {
        if (widget.type === 'button') widget.action = { type: 'link', href: '#' };
      });
      previews.push(compositionPreview(preview, { ...doc, pages: [section] }));
      info.append(
        el('strong', '', doc.title),
        el(
          'small',
          '',
          `${kind === 'page' ? 'Сайт' : 'Презентация'} · ${doc.pages.length} ${kind === 'page' ? 'секц.' : 'слайд.'}`,
        ),
      );
      const use = button(
        'Использовать',
        protect(async () => {
          use.disabled = true;
          try {
            const id = crypto.randomUUID();
            await storage.saveProject(id, doc);
            d.close();
            go('/edit/' + id);
          } finally {
            use.disabled = false;
          }
        }),
        'af-btn af-btn--secondary',
      );
      row.append(preview, info, use);
      list.append(row);
    }
  }
  d.addEventListener('close', () => previews.forEach((preview) => preview.destroy()), {
    once: true,
  });
  body.append(list);
  const actions = el('div', 'af-dialog__actions library-dialog-actions project-dialog-actions');
  const all = el('a', 'af-btn af-btn--secondary project-control', 'Посмотреть все образцы ↗');
  all.href = '../demo/index.html#examples';
  actions.append(
    button('Отмена', () => d.close(), 'af-btn af-btn--ghost project-neutral'),
    all,
  );
  d.append(actions);
}
function helpDialog(returnFocus: HTMLElement) {
  const { dialog: d, body } = dialog('Помощь', () => returnFocus, 'Работа с каталогом проектов.');
  for (const [title, description] of [
    [
      'Создание',
      'Нажмите «Создать проект» и выберите сайт или презентацию. Начните с нуля, из образца или с помощью ИИ.',
    ],
    ['Поиск и сортировка', 'Выберите вкладку, введите название и нужный порядок.'],
    [
      'Управление проектами',
      'В меню «…» можно переименовать, копировать, скачать JSON или переместить проект в корзину. Миниатюра открывает просмотр, «Редактировать» — холст.',
    ],
    [
      'Локальное хранение',
      'Проекты сохраняются в этом браузере. Для переноса и резервной копии используйте скачивание JSON и импорт.',
    ],
  ]) {
    const item = el('section', 'project-help-item');
    item.append(el('h3', '', title), el('p', '', description));
    body.append(item);
  }
  const actions = el('div', 'af-dialog__actions library-dialog-actions project-dialog-actions');
  const guide = el('a', 'af-btn af-btn--secondary project-control', 'Открыть документацию ↗');
  guide.href = '../docs/ru/projects.html';
  guide.target = '_blank';
  guide.rel = 'noopener';
  actions.append(
    guide,
    button('Понятно', () => d.close(), 'af-btn project-primary'),
  );
  d.append(actions);
}
async function trashDialog(returnFocus: HTMLElement) {
  const { dialog: d, body } = dialog(
    'Корзина',
    () => root.querySelector<HTMLElement>('[aria-label="Корзина"]') ?? returnFocus,
    'Можно восстановить удалённые проекты.',
  );
  d.classList.add('project-dialog-wide');
  const list = el('div', 'project-sample-list'),
    status = el('p', 'product-error');
  status.setAttribute('role', 'status');
  body.append(status, list);
  async function draw() {
    const projects = (await storage.listProjectSummaries()).filter((project) => project.deletedAt);
    if (!d.open) return;
    list.replaceChildren();
    status.textContent = '';
    const caption = d.querySelector('.project-dialog-subtitle');
    if (caption)
      caption.textContent = `${projects.length} в корзине · Можно восстановить удалённые проекты.`;
    for (const project of projects) {
      const row = el('div', 'project-sample-row project-trash-row'),
        info = el('div', 'project-sample-info');
      info.append(
        el('strong', '', project.title),
        el(
          'small',
          '',
          `${project.kind === 'page' ? 'Сайт' : 'Презентация'} · ${project.sectionCount} ${project.kind === 'page' ? 'секц.' : 'слайд.'}`,
        ),
      );
      const restore = button(
        'Восстановить',
        () => {
          restore.disabled = true;
          void storage
            .restoreProject(project.id)
            .then(async () => {
              await refresh();
              await draw();
            })
            .catch((error) => {
              status.textContent = errorText(error);
              restore.disabled = false;
            });
        },
        'af-btn af-btn--secondary',
      );
      const purge = button(
        '',
        () => {
          const { dialog: confirm, body: warning } = dialog(
            'Удалить навсегда?',
            undefined,
            'Восстановление будет невозможно.',
          );
          warning.append(
            el(
              'p',
              '',
              `«${project.title}», история версий и связанный черновик будут удалены без возможности восстановления.`,
            ),
          );
          const actions = el(
            'div',
            'af-dialog__actions library-dialog-actions project-dialog-actions',
          );
          actions.append(
            button('Отмена', () => confirm.close(), 'af-btn af-btn--ghost project-neutral'),
            button(
              'Удалить навсегда',
              protect(async () => {
                await storage.deleteProject(project.id);
                confirm.close();
                await refresh();
                await draw();
              }),
              'af-btn af-btn--secondary project-danger-control',
            ),
          );
          confirm.append(actions);
        },
        'af-btn af-btn--clear project-trash-purge',
        'delete',
      );
      purge.setAttribute('aria-label', 'Удалить навсегда');
      purge.title = 'Удалить навсегда';
      row.append(info, restore, purge);
      list.append(row);
    }
    if (!projects.length) {
      const empty = el('div', 'project-empty');
      empty.append(
        actionIcon('delete'),
        el('h2', '', 'Корзина пуста'),
        el('p', '', 'Удалённые проекты появятся здесь.'),
      );
      list.append(empty);
    }
  }
  const actions = el('div', 'af-dialog__actions library-dialog-actions project-dialog-actions');
  const page = el('a', 'af-btn af-btn--secondary project-control', 'Открыть корзину');
  page.href = '#/trash';
  actions.append(
    page,
    button('Готово', () => d.close(), 'af-btn project-primary'),
  );
  d.append(actions);
  try {
    await draw();
  } catch (error) {
    status.textContent = errorText(error);
  }
}
function projectActions(id: string) {
  return root
    .querySelector(`[data-project-id="${CSS.escape(id)}"]`)
    ?.closest('.project-card')
    ?.querySelector<HTMLElement>('.card-menu>summary');
}
function protect(fn: () => Promise<void>) {
  return () => {
    void fn().catch((e) => notice(errorText(e)));
  };
}
function pendingSurface(pending: boolean) {
  root.inert = pending;
  if (pending) root.setAttribute('aria-busy', 'true');
  else root.removeAttribute('aria-busy');
}
function releaseSurface() {
  const cleanup = dispose;
  dispose = () => {};
  cleanup();
  pendingSurface(false);
}
function shell(title: string, subtitle: string) {
  releaseSurface();
  root.className = 'product-shell';
  root.replaceChildren();
  const header = el('header', 'product-header'),
    brand = el('a', 'product-brand');
  brand.href = '#/projects';
  const logo = el('img');
  logo.src = brandAssets.logo;
  logo.alt = 'Алабуга';
  brand.append(logo, el('span', '', 'Constructor'));
  const actions = el('nav', 'product-actions');
  actions.setAttribute('aria-label', 'Главная навигация');
  const upload = el('input', 'af-input');
  upload.type = 'file';
  upload.accept = '.json,application/json';
  upload.hidden = true;
  upload.addEventListener(
    'change',
    protect(async () => {
      const doc = await readProjectFile(upload);
      if (!doc) return;
      const id = crypto.randomUUID();
      await storage.saveProject(id, doc);
      go('/edit/' + id);
    }),
  );
  const demoLink = el('a', 'af-btn af-btn--clear product-header-action project-control');
  demoLink.append(actionIcon('section'), el('span', 'product-action-label', 'Образцы'));
  demoLink.setAttribute('aria-label', 'Посмотреть образцы');
  demoLink.title = 'Посмотреть образцы';
  demoLink.href = '../demo/index.html#examples';
  demoLink.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    samplesDialog(demoLink);
  });
  const helpLink = el('a', 'af-btn af-btn--clear product-header-action project-control');
  helpLink.append(actionIcon('help'), el('span', 'product-action-label', 'Помощь'));
  helpLink.setAttribute('aria-label', 'Помощь');
  helpLink.title = 'Помощь';
  helpLink.href = '../docs/ru/projects.html';
  helpLink.target = '_blank';
  helpLink.rel = 'noopener';
  helpLink.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    helpDialog(helpLink);
  });
  const headerAction = (label: string, action: () => void, icon: ActionIcon) => {
    const control = button('', action, 'af-btn af-btn--clear product-header-action', icon);
    control.append(el('span', 'product-action-label', label));
    control.setAttribute('aria-label', label);
    control.title = label;
    return control;
  };
  actions.append(
    demoLink,
    headerAction('Хранилище', () => storageDialog(), 'database'),
  );
  const trashControl = headerAction('Корзина', () => void trashDialog(trashControl), 'delete');
  actions.append(trashControl, helpLink, upload);
  const trashCount = el('span', 'project-tab-count project-trash-count');
  trashCount.hidden = true;
  actions.querySelector('[aria-label="Корзина"]')?.append(trashCount);
  header.append(brand, actions);
  const main = el('main', 'project-main'),
    intro = el('div', 'project-intro');
  const importControl = button(
    'Импорт проекта',
    () => importDialog(importControl),
    'af-btn af-btn--secondary project-import',
    'upload',
  );
  intro.append(
    el('span', 'product-eyebrow', 'ALABUGA CONSTRUCTOR'),
    el('h1', '', title),
    el('p', '', subtitle),
    importControl,
  );
  main.append(intro);
  root.append(header, main);
  return main;
}
async function create(initialKind: AFDocument['kind'] = 'page', returnFocus?: HTMLElement) {
  let kind = initialKind;
  const { dialog: d, body } = dialog(
      'Создать проект',
      returnFocus ? () => returnFocus : undefined,
      'Выберите тип проекта и способ создания.',
    ),
    form = el('form', 'project-creation-form'),
    name = inputField(
      form,
      'Название проекта',
      kind === 'page' ? 'Новый сайт' : 'Новая презентация',
      () => {},
    );
  name.required = false;
  name.maxLength = 200;
  name.value = '';
  name.placeholder = 'Например, Обзор проекта';
  name.classList.add('project-form-input');
  name.closest('.af-field')?.querySelector('.af-label')?.classList.add('project-form-caption');
  const types = el('fieldset', 'project-choice-fieldset'),
    typeOptions = el('div', 'project-kind-options'),
    methods = el('fieldset', 'project-choice-fieldset'),
    methodOptions = el('div', 'creation-methods project-method-options'),
    visual = el('div', 'composition-thumbnail');
  types.append(el('legend', '', 'Тип проекта'), typeOptions);
  methods.append(el('legend', '', 'Способ создания'), methodOptions);
  for (const [value, title, detail, icon] of [
    ['page', 'Сайт', 'Страница из секций', 'section'],
    ['presentation', 'Презентация', 'Документ из слайдов', 'presentation'],
  ] as const) {
    const option = el('label', 'project-choice'),
      input = el('input', 'af-radio');
    input.type = 'radio';
    input.name = 'kind';
    input.value = value;
    input.checked = value === kind;
    option.append(input, actionIcon(icon), el('strong', '', title), el('small', '', detail));
    typeOptions.append(option);
  }
  let thumbnail: ReturnType<typeof compositionPreview> | undefined;
  visual.hidden = true;
  for (const [value, title, detail, icon] of [
    ['blank', 'С нуля', 'Пустой проект', 'add'],
    ['example', 'Из образца', 'Готовая структура', 'section'],
    ['ai', 'С ИИ', 'По описанию', 'spark'],
  ] as const) {
    const l = el('label', 'project-choice'),
      radio = el('input', 'af-radio');
    radio.type = 'radio';
    radio.name = 'method';
    radio.value = value;
    radio.checked = value === 'blank';
    if (value === 'ai') radio.setAttribute('aria-label', 'С помощью ИИ');
    l.append(radio, actionIcon(icon), el('strong', '', title), el('small', '', detail));
    methodOptions.append(l);
  }
  function renderThumbnail() {
    thumbnail?.destroy();
    visual.replaceChildren();
    const method = form.querySelector<HTMLInputElement>('[name=method]:checked')?.value ?? 'blank';
    visual.hidden = method === 'blank' || method === 'ai';
    if (visual.hidden) return;
    const doc = createDocumentFromTemplate(kind, `document/${kind}/${method}`);
    const section = doc.pages.find((page) => page.role !== 'header') ?? doc.pages[0];
    section.widgets.forEach((widget) => {
      if (widget.type === 'button') widget.action = { type: 'link', href: '#' };
    });
    thumbnail = compositionPreview(visual, {
      schemaVersion: doc.schemaVersion,
      kind,
      title: doc.title,
      pages: [section],
    });
  }
  methods.addEventListener('change', renderThumbnail);
  types.addEventListener('change', () => {
    kind = typeOptions.querySelector<HTMLInputElement>('input:checked')!
      .value as AFDocument['kind'];
    renderThumbnail();
  });
  d.addEventListener('close', () => thumbnail?.destroy(), { once: true });
  const message = el('p', 'product-error');
  message.setAttribute('role', 'alert');
  const submit = button('Продолжить', () => {}, 'af-btn project-primary');
  submit.type = 'submit';
  form.id = 'create-form-' + crypto.randomUUID();
  submit.setAttribute('form', form.id);
  const actions = el('div', 'af-dialog__actions library-dialog-actions project-dialog-actions');
  actions.append(
    button('Отмена', () => d.close(), 'af-btn af-btn--ghost project-neutral'),
    submit,
  );
  form.append(types, methods, name.closest('.af-field')!, visual, message);
  body.append(form);
  d.append(actions);
  name.select();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void (async () => {
      const title = name.value.trim() || (kind === 'page' ? 'Новый сайт' : 'Новая презентация');
      submit.disabled = true;
      const method = new FormData(form).get('method');
      try {
        if (method === 'ai') {
          d.close();
          await openAI(
            { projectId: 'create-' + kind, anchorId: '', kind, newDocument: true },
            async (draft) => {
              const doc = draftDocument(draft);
              doc.title = title;
              const id = crypto.randomUUID();
              await storage.saveProject(id, doc, draft.id);
              go('/edit/' + id);
            },
          );
          return;
        }
        const doc = createDocumentFromTemplate(kind, `document/${kind}/${method}`);
        doc.title = title;
        const id = crypto.randomUUID();
        await storage.saveProject(id, doc);
        d.close();
        go('/edit/' + id);
      } catch (e) {
        message.textContent = errorText(e);
        notice(errorText(e));
      } finally {
        submit.disabled = false;
      }
    })();
  });
}

async function gallery(trash = false) {
  const main = shell(
      trash ? 'Корзина' : 'Ваши проекты',
      trash
        ? 'Восстанавливайте проекты или удаляйте их окончательно.'
        : 'Проекты сохраняются в этом браузере.',
    ),
    status = el('p', 'af-empty library-state', 'Загружаем проекты…');
  status.setAttribute('role', 'status');
  main.classList.add('project-gallery');
  const lifetime = new AbortController();
  document.addEventListener(
    'click',
    (event) => {
      for (const menu of main.querySelectorAll<HTMLDetailsElement>('.card-menu[open]')) {
        if (event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
      }
    },
    { signal: lifetime.signal },
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return;
      for (const menu of main.querySelectorAll<HTMLDetailsElement>('.card-menu[open]')) {
        menu.open = false;
        menu.querySelector<HTMLElement>('summary')?.focus();
      }
    },
    { signal: lifetime.signal },
  );
  if (!trash) {
    const intro = main.querySelector<HTMLElement>('.project-intro')!;
    const hero = el('div', 'project-hero');
    const actions = el('div', 'project-hero-actions');
    const trigger = button(
      'Создать проект',
      () => {
        const kind = galleryPreferences.get(false)?.kind;
        void create(kind === 'presentation' ? 'presentation' : 'page', trigger);
      },
      'af-btn project-create-trigger project-primary',
      'add',
    );
    trigger.append(actionIcon('chevron'));
    actions.append(root.querySelector('.project-import')!, trigger);
    intro.replaceWith(hero);
    hero.append(intro, actions);
  }
  main.append(status);
  let stopped = false,
    epoch = 0;
  const controllers = new Map<string, DocumentController>(),
    pending = new Set<string>(),
    visible = new Set<string>(),
    hosts = new Map<string, HTMLElement>();
  let observer: IntersectionObserver | undefined;
  dispose = () => {
    stopped = true;
    lifetime.abort();
    observer?.disconnect();
    disposeControls(main);
    controllers.forEach((c) => c.destroy());
    controllers.clear();
  };
  const allSummaries = await storage.listProjectSummaries();
  const summaries = allSummaries.filter((p) => !!p.deletedAt === trash);
  if (stopped) return;
  status.remove();
  const deletedCount = trash ? summaries.length : allSummaries.filter((p) => p.deletedAt).length;
  const trashBadge = root.querySelector<HTMLElement>('.project-trash-count');
  if (trashBadge) {
    trashBadge.hidden = deletedCount === 0;
    trashBadge.textContent = String(deletedCount);
  }
  const tools = el('div', 'library-tools'),
    search = el('input', 'af-input'),
    sort = el('select', 'af-select');
  search.type = 'search';
  search.placeholder = 'Найти проект';
  search.setAttribute('aria-label', 'Поиск проектов');
  sort.setAttribute('aria-label', 'Сортировка проектов');
  for (const [value, title] of [
    ['updated', 'Сначала новые изменения'],
    ['oldest', 'Сначала старые изменения'],
    ['title', 'По названию А–Я'],
    ['title-desc', 'По названию Я–А'],
  ]) {
    const o = el('option', '', title);
    o.value = value;
    sort.append(o);
  }
  const searchField = el('label', 'project-search');
  searchField.append(actionIcon('search'), search);
  tools.append(searchField, sort);
  const toolbar = el('div', 'project-toolbar'),
    tabs = el('div', 'project-filters'),
    results = el('div', 'project-results'),
    resultCount = el('span'),
    resultOrder = el('span');
  const preferences = galleryPreferences.get(trash);
  let activeKind: 'all' | AFDocument['kind'] = preferences?.kind ?? 'all';
  search.value = preferences?.query ?? '';
  sort.value = preferences?.sort ?? 'updated';
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Тип проекта');
  const tabButtons: HTMLButtonElement[] = [];
  for (const [kind, label] of [
    ['all', 'Все проекты'],
    ['page', 'Сайты'],
    ['presentation', 'Презентации'],
  ] as const) {
    const tab = button(
      '',
      () => {
        activeKind = kind;
        draw();
      },
      'af-btn project-filter-tab',
    );
    tab.id = `project-tab-${kind}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', 'project-panel');
    tab.dataset.kind = kind;
    tab.append(
      el('span', '', label),
      el(
        'span',
        'project-tab-count',
        String(summaries.filter((p) => kind === 'all' || p.kind === kind).length),
      ),
    );
    tabButtons.push(tab);
    tabs.append(tab);
  }
  tabs.addEventListener('keydown', (event) => {
    const current = tabButtons.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? 2
          : event.key === 'ArrowRight'
            ? (current + 1) % 3
            : event.key === 'ArrowLeft'
              ? (current + 2) % 3
              : -1;
    if (next < 0) return;
    event.preventDefault();
    tabButtons[next].click();
    tabButtons[next].focus();
  });
  results.setAttribute('role', 'status');
  results.append(resultCount, resultOrder);
  toolbar.append(tabs, tools);
  main.append(toolbar, results);
  if (trash) main.append(button('← Все проекты', () => go('/projects'), 'af-btn af-btn--ghost'));
  const sections = el('div', 'project-collection');
  sections.id = 'project-panel';
  sections.setAttribute('role', 'tabpanel');
  sections.tabIndex = 0;
  main.append(sections);
  const localNote = el('p', 'project-local-note');
  localNote.append(
    actionIcon('shield'),
    el('span', '', 'Данные хранятся локально на этом устройстве.'),
  );
  main.append(localNote);
  const pump = () => {
    if (stopped) return;
    for (const id of visible) {
      if (controllers.size + pending.size >= 8) break;
      if (controllers.has(id) || pending.has(id) || hosts.get(id)?.dataset.live === 'false')
        continue;
      pending.add(id);
      const generation = epoch;
      void storage
        .getProject(id)
        .then(async (p) => {
          const doc = await storage.hydrate(p.document);
          if (stopped || generation !== epoch || !visible.has(id)) return;
          const host = hosts.get(id);
          if (!host) return;
          const page =
            doc.kind === 'presentation'
              ? doc.pages[0]
              : doc.pages.find(
                  (p) =>
                    !['header', 'footer'].includes(p.role ?? p.composition ?? '') &&
                    p.widgets.length,
                ) || doc.pages[0];
          const blank = host
            .closest('.project-thumbnail-frame')
            ?.querySelector<HTMLElement>('.project-blank');
          if (!page || !page.widgets.length) {
            if (blank) blank.hidden = false;
            host.dataset.live = 'false';
            host.parentElement!.dataset.ready = 'true';
            return;
          }
          if (blank) blank.hidden = true;
          const isolated = structuredClone(page);
          const previewWidth = isolated.grid.frame?.width ?? 1600;
          host.style.setProperty('--constructor-thumbnail-width', `${previewWidth}px`);
          host.style.setProperty('--constructor-thumbnail-height', `${(previewWidth * 9) / 16}px`);
          isolated.widgets.forEach((w) => {
            if (w.type === 'button' && w.action.type !== 'link' && 'target' in w.action)
              w.action = { type: 'link', href: '#' };
          });
          host.replaceChildren();
          const controller = renderDocument(host, { ...doc, pages: [isolated] }, { editing: true });
          controllers.set(id, controller);
          host.dataset.live = 'true';
          host.parentElement!.dataset.ready = 'true';
          void Promise.race([
            Promise.all([
              document.fonts.ready,
              ...Array.from(host.querySelectorAll('img'), (img) => img.decode().catch(() => {})),
            ]),
            new Promise((resolve) => setTimeout(resolve, 2000)),
          ]).then(() => {
            if (stopped || generation !== epoch || controllers.get(id) !== controller) return;
            const snapshot = Array.from(host.childNodes, (n) => n.cloneNode(true));
            controller.destroy();
            host.append(...snapshot);
            host.dataset.live = 'false';
            controllers.delete(id);
            pump();
          });
        })
        .catch(() => {
          if (generation !== epoch) return;
          visible.delete(id);
          const host = hosts.get(id);
          if (host) host.textContent = 'Миниатюра недоступна';
        })
        .finally(() => {
          if (generation === epoch) {
            pending.delete(id);
            pump();
          }
        });
    }
  };
  observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const id = (e.target as HTMLElement).dataset.projectId!;
        if (e.isIntersecting) visible.add(id);
        else {
          visible.delete(id);
          controllers.get(id)?.destroy();
          controllers.delete(id);
          const host = hosts.get(id);
          if (host) {
            host.replaceChildren();
            delete host.dataset.live;
          }
        }
      }
      pump();
    },
    { rootMargin: '80px' },
  );
  function draw() {
    galleryPreferences.set(trash, { kind: activeKind, query: search.value, sort: sort.value });
    epoch++;
    pending.clear();
    observer!.disconnect();
    controllers.forEach((c) => c.destroy());
    controllers.clear();
    visible.clear();
    hosts.clear();
    sections.replaceChildren();
    for (const tab of tabButtons) {
      const selected = tab.dataset.kind === activeKind;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected) sections.setAttribute('aria-labelledby', tab.id);
    }
    const query = search.value.trim().toLocaleLowerCase('ru');
    const items = summaries
      .filter(
        (p) =>
          (activeKind === 'all' || p.kind === activeKind) &&
          p.title.toLocaleLowerCase('ru').includes(query),
      )
      .sort((a, b) =>
        sort.value === 'title'
          ? a.title.localeCompare(b.title, 'ru')
          : sort.value === 'title-desc'
            ? b.title.localeCompare(a.title, 'ru')
            : sort.value === 'oldest'
              ? a.updated - b.updated
              : b.updated - a.updated,
      );
    const amount = items.length;
    const last = amount % 10,
      lastTwo = amount % 100;
    const word =
      last === 1 && lastTwo !== 11
        ? 'проект'
        : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)
          ? 'проекта'
          : 'проектов';
    resultCount.replaceChildren(
      el('strong', '', `${amount} ${word}`),
      document.createTextNode(query ? ` по запросу «${search.value.trim()}»` : ''),
    );
    resultOrder.textContent =
      sort.value === 'updated'
        ? 'Сначала новые'
        : sort.value === 'oldest'
          ? 'Сначала старые'
          : sort.value === 'title'
            ? 'По названию А–Я'
            : 'По названию Я–А';
    const grid = el('div', 'project-grid');
    sections.append(grid);
    for (const p of items) {
      const kind = p.kind;
      const card = el('article', 'af-card af-card--inner project-card'),
        thumb = button('', () => go('/view/' + p.id), 'af-btn af-btn--clear project-thumbnail');
      thumb.dataset.projectId = p.id;
      thumb.setAttribute('aria-label', 'Просмотреть ' + p.title);
      const inner = el('div', 'project-thumbnail-inner');
      inner.inert = true;
      inner.setAttribute('aria-hidden', 'true');
      thumb.append(inner);
      const thumbnail = el('div', 'project-thumbnail-frame'),
        type = el('span', 'project-type'),
        blank = el('span', 'project-blank');
      blank.hidden = true;
      blank.append(
        actionIcon(kind === 'page' ? 'section' : 'presentation'),
        el('span', '', 'Пустой проект'),
      );
      type.append(
        actionIcon(kind === 'page' ? 'section' : 'presentation'),
        el('span', '', kind === 'page' ? 'Сайт' : 'Презентация'),
      );
      thumbnail.append(thumb, blank, type);
      hosts.set(p.id, inner);
      const info = el('div', 'project-card-info'),
        title = el('h2', 'project-card-title', p.title),
        meta = el(
          'p',
          'project-meta',
          `${new Date(p.updated).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })} · ${p.sectionCount} ${kind === 'page' ? 'секц.' : 'слайд.'}`,
        ),
        actions = el('div', 'project-card-actions');
      title.title = p.title;
      if (trash) {
        actions.append(
          button(
            'Восстановить',
            protect(async () => {
              await storage.restoreProject(p.id);
              await refresh();
            }),
            'af-btn af-btn--secondary',
          ),
          button(
            'Удалить навсегда',
            () => {
              const { dialog: d, body } = dialog('Удалить проект?');
              const warning = el('p', 'af-alert af-alert--danger af-alert--accessible'),
                actions = el('div', 'af-dialog__actions library-dialog-actions');
              warning.append(
                el(
                  'span',
                  'af-alert__text',
                  `«${p.title}», история версий и связанный черновик будут удалены без возможности восстановления.`,
                ),
              );
              actions.append(
                button('Отмена', () => d.close(), 'af-btn'),
                button(
                  'Удалить навсегда',
                  protect(async () => {
                    await storage.deleteProject(p.id);
                    d.close();
                    await refresh();
                  }),
                  'af-btn af-btn--secondary',
                ),
              );
              body.append(warning);
              d.append(actions);
            },
            'af-btn af-btn--ghost',
          ),
        );
      } else {
        const menu = el('details', 'card-menu'),
          summary = el('summary', 'af-btn af-btn--ghost af-btn--icon');
        summary.append(actionIcon('more'));
        summary.setAttribute('aria-label', 'Действия: ' + p.title);
        const items = el('div', 'af-card af-card--inner project-card-menu-items');
        items.id = `project-actions-${p.id}`;
        summary.setAttribute('aria-controls', items.id);
        menu.addEventListener('toggle', () => {
          summary.setAttribute('aria-expanded', String(menu.open));
          if (menu.open) {
            for (const other of main.querySelectorAll<HTMLDetailsElement>('.card-menu[open]'))
              if (other !== menu) other.open = false;
            items.querySelector<HTMLButtonElement>('button')?.focus();
          }
        });
        items.addEventListener('keydown', (event) => {
          const controls = [...items.querySelectorAll<HTMLButtonElement>('button')];
          const index = controls.indexOf(document.activeElement as HTMLButtonElement);
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? controls.length - 1
                : event.key === 'ArrowDown'
                  ? (index + 1) % controls.length
                  : event.key === 'ArrowUp'
                    ? (index + controls.length - 1) % controls.length
                    : -1;
          if (next >= 0) {
            event.preventDefault();
            controls[next].focus();
          }
        });
        items.append(
          button(
            'Переименовать',
            () => {
              menu.open = false;
              const { dialog: d, body } = dialog(
                  'Переименовать проект',
                  () => projectActions(p.id),
                  'Введите новое название.',
                ),
                f = el('form'),
                n = el('input', 'af-input project-form-input'),
                b = button('Сохранить', () => {}, 'af-btn project-primary'),
                err = el('p', 'product-error');
              n.value = p.title;
              n.required = true;
              n.maxLength = 200;
              n.setAttribute('aria-label', 'Название проекта');
              b.type = 'submit';
              f.id = 'rename-form-' + crypto.randomUUID();
              b.setAttribute('form', f.id);
              err.setAttribute('role', 'alert');
              const actions = el(
                'div',
                'af-dialog__actions library-dialog-actions project-dialog-actions',
              );
              actions.append(
                button('Отмена', () => d.close(), 'af-btn af-btn--ghost project-neutral'),
                b,
              );
              const label = el('label', 'project-form-field', 'Название');
              label.append(n);
              f.append(label, err);
              body.append(f);
              d.append(actions);
              n.select();
              f.addEventListener('submit', (e) => {
                e.preventDefault();
                void (async () => {
                  b.disabled = true;
                  err.textContent = '';
                  try {
                    await storage.renameProject(p.id, n.value, p.version ?? 0);
                    await refresh();
                    d.close();
                  } catch (e) {
                    err.textContent = errorText(e);
                  } finally {
                    b.disabled = false;
                  }
                })();
              });
            },
            'af-btn af-btn--clear',
            'rename',
          ),
          button(
            'Создать копию',
            protect(async () => {
              const project = await storage.getProject(p.id);
              const copy = structuredClone(project.document);
              copy.title = `${p.title} — копия`;
              await storage.saveProject(crypto.randomUUID(), copy);
              menu.open = false;
              await refresh();
            }),
            'af-btn af-btn--clear',
            'copy',
          ),
          button(
            downloadCopyLabel,
            protect(async () => {
              const project = await storage.getProject(p.id);
              download(
                projectFilename(p.title, 'json'),
                JSON.stringify(await storage.portableProject(project.document)),
                'application/json',
              );
              menu.open = false;
            }),
            'af-btn af-btn--clear',
            'download',
          ),
          button(
            'В корзину',
            protect(async () => {
              await storage.trashProject(p.id);
              await refresh();
              notice(
                '«' + p.title + '» перемещён в корзину',
                protect(async () => {
                  await storage.restoreProject(p.id);
                  document.querySelector('.product-toast')?.remove();
                  await refresh();
                }),
              );
            }),
            'af-btn af-btn--clear project-menu-danger',
            'delete',
          ),
        );
        menu.append(summary, items);
        actions.append(
          button('Редактировать', () => go('/edit/' + p.id), 'af-btn af-btn--secondary', 'rename'),
          menu,
        );
      }
      info.append(title, meta, actions);
      card.append(thumbnail, info);
      grid.append(card);
      observer!.observe(thumb);
    }
    if (!items.length) {
      const empty = el('div', 'project-empty');
      empty.append(
        actionIcon(query ? 'search' : trash ? 'delete' : 'section'),
        el('h2', '', query ? 'Ничего не найдено' : trash ? 'Корзина пуста' : 'Пока нет проектов'),
        el(
          'p',
          '',
          query
            ? 'Попробуйте изменить поисковый запрос.'
            : trash
              ? 'Удалённые проекты появятся здесь.'
              : 'Создайте проект с нуля, из образца или с ИИ.',
        ),
      );
      if (query)
        empty.append(
          button(
            'Сбросить поиск',
            () => {
              search.value = '';
              draw();
              search.focus();
            },
            'af-btn af-btn--secondary',
          ),
        );
      else if (!trash)
        empty.append(
          button(
            'Создать проект',
            () => void create(activeKind === 'presentation' ? 'presentation' : 'page'),
            'af-btn af-btn--secondary project-empty-create',
          ),
        );
      grid.append(empty);
    }
  }
  search.addEventListener('input', draw);
  sort.addEventListener('change', draw);
  draw();
  mountControls(tools);
  tools.querySelector('.af-select__control')?.classList.add('project-sort-control');
}

async function view(id: string, fromEditor: boolean) {
  const p = await storage.getProject(id);
  if (p.deletedAt) throw new Error('Проект в корзине. Восстановите его перед просмотром.');
  const doc = await storage.hydrate(p.document),
    savedView = readViewState(id),
    state = {
      section: fromEditor ? (savedView?.section ?? 0) : 0,
      device: savedView?.device ?? 'desktop',
      scroll: fromEditor ? (savedView?.scroll ?? 0) : 0,
    };
  const main = shell(p.title, 'Предпросмотр проекта'),
    projectBar = el('section', 'preview-project-bar'),
    identity = el('div', 'preview-project-identity'),
    label = el('div', 'preview-project-label'),
    actions = el('div', 'preview-project-actions'),
    workspace = el('section', 'preview-workspace'),
    toolbar = el('div', 'preview-toolbar'),
    toolsInfo = el('div', 'preview-tools-info'),
    scroll = el('div', 'preview-scroll'),
    host = el('div', 'project-preview'),
    status = el('p', 'preview-status');
  main.classList.add('preview-main');
  root.classList.add('preview-shell');
  const surface = documentSurface(host, doc, {
    width: deviceWidth(state.device),
    slide: state.section,
    preserveDesktopFrame: true,
  });
  const back = button(
    'Проекты',
    () => go(p.deletedAt ? '/trash' : '/projects'),
    'af-btn af-btn--secondary preview-back',
    'left',
  );
  label.append(
    el('p', '', `Просмотр проекта · ${doc.kind === 'page' ? 'Сайт' : 'Презентация'}`),
    el('h1', '', p.title),
  );
  identity.append(back, el('span', 'preview-divider'), label);
  projectBar.append(identity, actions);
  if (!p.deletedAt)
    actions.append(
      button(
        'Редактировать',
        () => {
          const current = surface.controller?.getDocument(),
            active = surface.root?.querySelector<HTMLElement>('.af-slide--active');
          const section = current?.pages.findIndex((page) => page.id === active?.dataset.sectionId);
          writeViewState(id, {
            ...state,
            section: section !== undefined && section >= 0 ? section : state.section,
          });
          go('/edit/' + id);
        },
        'af-btn project-primary preview-edit',
        'rename',
      ),
    );

  toolsInfo.append(
    actionIcon('section'),
    el('strong', '', doc.kind === 'page' ? 'Предпросмотр сайта' : 'Предпросмотр презентации'),
  );
  toolbar.append(toolsInfo);
  const widthLabel = el('div', 'preview-width-info');
  widthLabel.append(el('span', '', 'Ширина'), el('strong', '', ''));
  const updateWidth = () => {
    widthLabel.querySelector('strong')!.textContent = `${surface.frame.clientWidth} px`;
  };
  const widthObserver = new ResizeObserver(updateWidth);
  widthObserver.observe(surface.frame);
  if (doc.kind === 'page') {
    const deviceControl = el('div', 'preview-device-control');
    deviceControl.setAttribute('role', 'group');
    deviceControl.setAttribute('aria-label', 'Размер предпросмотра');
    for (const [device, text, icon] of [
      ['desktop', 'Компьютер', 'desktop'],
      ['tablet', 'Планшет', 'tablet'],
      ['mobile', 'Телефон', 'mobile'],
    ] as const) {
      const control = button(
        text,
        () => {
          state.device = device;
          writeViewState(id, state);
          void surface
            .setWidth(deviceWidth(device))
            .then(updateWidth)
            .catch((e) => {
              status.textContent = String(e);
              main.append(status);
            });
          deviceControl.querySelectorAll('[aria-pressed]').forEach((item) => {
            item.setAttribute('aria-pressed', String(item === control));
          });
        },
        'af-btn af-btn--secondary preview-device',
        icon,
      );
      control.setAttribute('aria-pressed', String(state.device === device));
      deviceControl.append(control);
    }
    toolbar.append(deviceControl, widthLabel);
  } else {
    const slideTools = el('div', 'preview-slide-tools'),
      previous = button(
        'Предыдущий слайд',
        () => moveSlide(-1),
        'af-btn af-btn--secondary preview-slide-button',
        'left',
      ),
      position = el('span', 'preview-slide-position', `${state.section + 1} / ${doc.pages.length}`),
      next = button(
        'Следующий слайд',
        () => moveSlide(1),
        'af-btn af-btn--secondary preview-slide-button',
        'right',
      );
    function moveSlide(delta: number) {
      state.section = Math.max(0, Math.min(doc.pages.length - 1, state.section + delta));
      surface.controller?.goToSlide(state.section);
      position.textContent = `${state.section + 1} / ${doc.pages.length}`;
      previous.disabled = state.section === 0;
      next.disabled = state.section === doc.pages.length - 1;
      writeViewState(id, state);
    }
    previous.disabled = state.section === 0;
    next.disabled = state.section === doc.pages.length - 1;
    slideTools.append(previous, position, next);
    toolbar.append(slideTools);
    actions.append(
      button(
        'Показать сначала',
        () => {
          state.section = 0;
          surface.controller?.goToSlide(0);
          position.textContent = `1 / ${doc.pages.length}`;
          previous.disabled = true;
          next.disabled = doc.pages.length < 2;
          writeViewState(id, state);
        },
        'af-btn af-btn--secondary preview-start',
        'left',
      ),
    );
  }

  const lifetime = new AbortController();
  let stopped = false;
  storage.subscribeProjectChanges((change) => {
    if (change.id !== id || !change.deleted || stopped) return;
    stopped = true;
    lifetime.abort();
    surface.destroy();
    host.remove();
    projectBar.remove();
    workspace.remove();
    status.textContent = 'Проект в корзине. Восстановите его перед просмотром.';
    main.append(status);
  }, lifetime.signal);
  dispose = () => {
    stopped = true;
    lifetime.abort();
    widthObserver.disconnect();
    disposeControls(toolbar);
    surface.destroy();
  };
  status.setAttribute('role', 'status');
  status.textContent = 'Загружаем предпросмотр…';
  scroll.append(host);
  workspace.append(toolbar, scroll);
  main.append(projectBar, workspace, status);
  void surface.ready
    .then(async () => {
      if (!stopped) {
        // The iframe only has its final height after the surface is ready.
        // Never persist an intermediate frame of smooth scrolling on return.
        scroll.scrollTo({ top: state.scroll, behavior: 'instant' });
        let previous = scroll.scrollTop;
        scroll.addEventListener(
          'scroll',
          () => {
            if (stopped || scroll.scrollTop === previous) return;
            previous = state.scroll = scroll.scrollTop;
            writeViewState(id, state);
          },
          { passive: true },
        );
        await recordTutorialPreview(id).catch(() => {
          notice('Не удалось сохранить прогресс знакомства. Повторите предпросмотр.');
        });
        if (stopped) return;
        status.remove();
      }
    })
    .catch((e) => {
      if (!stopped) status.textContent = 'Не удалось открыть предпросмотр: ' + String(e);
    });
}
async function refresh() {
  leave = undefined;
  pendingSurface(true);
  try {
    await show(route);
  } finally {
    pendingSurface(false);
  }
}
async function show(path: string, previousRoute = '') {
  try {
    if (path.startsWith('/edit/')) {
      const id = decodeURIComponent(path.slice(6)),
        p = await storage.getProject(id);
      if (p.deletedAt) throw new Error('Проект в корзине. Восстановите его перед редактированием.');
      await storage.activateProject(id);
      const editor = await mountEditor(
        root,
        id,
        await storage.hydrate(p.document),
        go,
        (id) => {
          if (!routing && location.hash.slice(1) === route && route !== '/edit/' + id) {
            route = '/edit/' + id;
            history.replaceState(null, '', '#' + route);
          }
        },
        p.version ?? 0,
        releaseSurface,
        previousRoute === '/view/' + id ? readViewState(id) : undefined,
      );
      leave = editor.beforeLeave;
      dispose = editor.destroy;
    } else if (path.startsWith('/view/')) {
      const id = decodeURIComponent(path.slice(6));
      await view(id, previousRoute === '/edit/' + id);
    } else await gallery(path === '/trash');
  } catch (e) {
    const main = shell('Не удалось открыть проекты', errorText(e)),
      actions = el('div', 'project-error-actions');
    actions.append(
      button('Повторить', protect(refresh), 'af-btn'),
      button('В проекты', () => go('/projects'), 'af-btn af-btn--secondary'),
    );
    main.append(actions);
  }
}
async function changeRoute() {
  if (routing) return;
  routing = true;
  const next = location.hash.slice(1) || '/projects';
  try {
    if (leave && !(await leave())) {
      history.replaceState(null, '', '#' + route);
      return;
    }
    pendingSurface(true);
    if (route && route !== next) document.querySelector('.product-toast')?.remove();
    leave = undefined;
    document.querySelectorAll<HTMLDialogElement>('dialog').forEach((d) => {
      d.close();
      d.remove();
    });
    const previousRoute = route;
    route = next;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    await show(next, previousRoute);
    // Mounting and focus cleanup can move the viewport after the first reset.
    // Only an explicit preview round trip restores a project's working position.
    const sameProject = next.slice(6) === previousRoute.slice(6);
    const previewRoundTrip =
      sameProject &&
      ((next.startsWith('/edit/') && previousRoute.startsWith('/view/')) ||
        (next.startsWith('/view/') && previousRoute.startsWith('/edit/')));
    if (!previewRoundTrip) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  } finally {
    pendingSurface(false);
    routing = false;
    if ((location.hash.slice(1) || '/projects') !== route) void changeRoute();
  }
}
window.addEventListener('hashchange', () => void changeRoute());
void storage
  .migrateLegacy()
  .then(() => installRequestedProjects())
  .catch((e) => notice('Не удалось загрузить сохранённые проекты: ' + errorText(e)))
  .finally(() => changeRoute());
