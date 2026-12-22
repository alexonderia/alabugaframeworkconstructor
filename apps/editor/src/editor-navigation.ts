import { el, button, libraryDialog, showDialog } from './ui';
import { actionIcon, type ActionIcon } from './action-icons';
import type { Widget } from '@alabuga/framework/schema';

/** Navigation owns placement; canonical commands keep their handlers and session lifetime. */
export function editorNavigation(
  root: HTMLElement,
  actions: {
    signal: AbortSignal;
    flush: () => boolean;
    openLibrary: (mode: 'widget' | 'section' | 'materials') => void;
    insertComponent: (type: Widget['type']) => void;
  },
) {
  const { signal } = actions;
  const file = root.querySelector<HTMLDetailsElement>('.project-menu')!;
  const menu = file.querySelector<HTMLElement>('.command-menu')!;
  const header = root.querySelector<HTMLElement>('.editor-header')!;
  header.querySelector('.document-name')!.before(file);
  const row = (node: HTMLElement, icon: ActionIcon) => {
    node.classList.remove('af-btn--secondary', 'af-btn--ghost');
    node.classList.add('af-btn', 'af-btn--clear', 'af-btn--sm', 'command-row');
    node.prepend(actionIcon(icon));
    return node;
  };
  const documentSettings = row(
    menu.querySelector<HTMLElement>('.document-settings-open')!,
    'settings',
  );
  const open = menu.querySelector<HTMLElement>('.file-open')!;
  const input = open.querySelector('input')!;
  open.replaceChildren(el('span', '', 'Открыть JSON…'), input);
  row(open, 'upload');

  const creation = libraryDialog('Создать проект', 'product-dialog new-project-dialog');
  const formats = el('div', 'new-project-formats'),
    examples = el('div', 'new-project-formats');
  for (const id of ['new-page', 'new-deck']) formats.append(menu.querySelector('#' + id)!);
  for (const id of ['demo-page', 'demo-deck']) examples.append(menu.querySelector('#' + id)!);
  creation.body.append(
    el('p', 'af-help', 'Выберите формат нового проекта.'),
    formats,
    el('h3', '', 'Начать с образца'),
    examples,
  );
  root.append(creation.dialog);
  creation.body.addEventListener(
    'click',
    (event) => {
      if (
        (event.target as Element).closest('#new-page,#new-deck,#demo-page,#demo-deck') &&
        actions.flush()
      )
        creation.dialog.close();
    },
    { signal, capture: true },
  );
  const create = row(
    button('Создать проект…', () => {
      if (!actions.flush()) return;
      file.open = false;
      showDialog(creation.dialog, () => file.querySelector('summary'));
    }),
    'add',
  );
  const separator = el('hr', 'command-divider');

  const history = menu.querySelector<HTMLElement>('.history-open')!;
  history.className = 'af-btn af-btn--ghost af-btn--icon history-open';
  history.setAttribute('aria-label', 'История версий');
  history.title = 'История версий';
  history.replaceChildren(actionIcon('pending'));
  root.querySelector('.editor-history')!.append(history);
  const quality = root.querySelector<HTMLElement>('.quality-open')!;
  quality.className = 'af-btn af-btn--ghost af-btn--icon quality-open';
  quality.setAttribute('aria-label', 'Проверка качества');
  quality.title = 'Проверить проект перед экспортом';
  quality.replaceChildren(
    actionIcon('checklist'),
    el('span', 'quality-label', 'Проверка качества'),
  );
  root.querySelector('.editor-file-actions')!.prepend(quality);

  const shortcuts = row(menu.querySelector<HTMLElement>('.help-shortcuts')!, 'info');
  const tutorial = row(menu.querySelector<HTMLElement>('.help-tutorial')!, 'chevron');
  const storage = row(menu.querySelector<HTMLElement>('.storage-open')!, 'settings');
  menu.replaceChildren(create, open, separator, documentSettings);
  quality.querySelector('svg')?.remove();
  menu.append(row(root.querySelector<HTMLElement>('#save')!, 'upload'), row(quality, 'checklist'));
  const exportButton = root.querySelector<HTMLButtonElement>('#export')!;
  exportButton.textContent = 'Экспорт HTML';
  exportButton.title = 'Скачать проект в формате HTML';

  const help = el('details', 'editor-help');
  const helpTrigger = el('summary', 'af-btn af-btn--ghost af-btn--icon af-btn--round');
  helpTrigger.setAttribute('aria-label', 'Помощь');
  helpTrigger.title = 'Помощь';
  const helpGlyph = el('span', 'af-btn__icon help-glyph', '?');
  helpGlyph.setAttribute('aria-hidden', 'true');
  helpTrigger.append(helpGlyph);
  const helpMenu = el('div', 'command-menu');
  helpMenu.append(shortcuts, tutorial);
  const introduction = root.querySelector<HTMLElement>('.tutorial-launch');
  if (introduction) helpMenu.append(row(introduction, 'info'));
  help.append(helpTrigger, helpMenu);
  root.append(help);

  const dock = el('nav', 'component-dock');
  dock.setAttribute('aria-label', 'Компоненты и библиотека');
  const tool = (label: string, icon: ActionIcon, run: () => void) => {
    const control = button('', run, 'af-btn af-btn--clear af-btn--icon component-tool');
    control.append(actionIcon(icon));
    control.title = label;
    control.setAttribute('aria-label', label);
    return control;
  };
  const select = tool('Выбрать объект', 'cursor', () => {
    root.querySelector<HTMLElement>('#canvas')?.focus({ preventScroll: true });
  });
  select.classList.add('component-tool-active');
  dock.append(select, el('span', 'component-dock-divider'));
  const popups: HTMLElement[] = [];
  for (const [label, icon, entries] of [
    ['Текст', 'text', [['text', 'Текст и заголовок']]],
    [
      'Изображения',
      'image',
      [
        ['image', 'Изображение'],
        ['gallery', 'Галерея'],
      ],
    ],
    [
      'Данные',
      'table',
      [
        ['table', 'Таблица'],
        ['metric', 'Метрика'],
        ['calendar', 'Календарь'],
      ],
    ],
    [
      'Компоненты',
      'components',
      [
        ['cards', 'Карточки'],
        ['button', 'Кнопка'],
        ['quote', 'Цитата'],
      ],
    ],
  ] as const) {
    const popup = el('div', 'component-dock-popup');
    popup.popover = 'auto';
    popup.setAttribute('aria-label', label);
    popup.append(el('strong', 'component-dock-popup-title', label));
    const trigger = tool(label, icon, () => {
      if (popup.matches(':popover-open')) {
        popup.hidePopover();
        return;
      }
      popup.showPopover();
      const bounds = trigger.getBoundingClientRect();
      popup.style.left =
        Math.max(8, Math.min(bounds.left, innerWidth - popup.offsetWidth - 8)) + 'px';
      popup.style.top = Math.max(8, bounds.top - popup.offsetHeight - 12) + 'px';
    });
    trigger.setAttribute('aria-haspopup', 'true');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.classList.add('component-tool-menu');
    popup.addEventListener('toggle', () => {
      trigger.setAttribute('aria-expanded', String(popup.matches(':popover-open')));
    });
    for (const [type, title] of entries) {
      popup.append(
        button(
          title,
          () => {
            popup.hidePopover();
            actions.insertComponent(type);
          },
          'af-btn af-btn--clear component-menu-item',
        ),
      );
    }
    dock.append(trigger, popup);
    popups.push(popup);
  }
  dock.append(
    el('span', 'component-dock-divider'),
    tool('Шаблоны и композиции', 'section', () => actions.openLibrary('section')),
    tool('Библиотека материалов', 'library', () => actions.openLibrary('materials')),
    tool('Все компоненты', 'add', () => actions.openLibrary('widget')),
  );
  root.append(dock);
  const materialsPane = root.querySelector('#catalog-materials-pane')!;
  materialsPane.before(storage);
  storage.hidden = true;
  const syncStorage = () => {
    storage.hidden = materialsPane.hasAttribute('hidden');
  };
  const observer = new MutationObserver(syncStorage);
  observer.observe(materialsPane, { attributes: true, attributeFilter: ['hidden'] });
  const menus = [file, help];
  for (const details of menus) {
    const trigger = details.querySelector<HTMLElement>('summary')!;
    trigger.setAttribute('aria-haspopup', 'true');
    const items = () =>
      [
        ...details.querySelectorAll<HTMLElement>(
          '.command-menu button,.command-menu input[type=file]',
        ),
      ].filter((node) => !node.matches(':disabled') && !!node.getClientRects().length);
    details.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' && details.open) {
          event.preventDefault();
          event.stopImmediatePropagation();
          details.open = false;
          trigger.focus();
        } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          details.open = true;
          const controls = items(),
            index = controls.indexOf(document.activeElement as HTMLElement);
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? controls.length - 1
                : (index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) %
                  controls.length;
          controls[next]?.focus();
        }
      },
      { signal },
    );
    details.addEventListener(
      'click',
      (event) => {
        if ((event.target as Element).closest('.command-menu button')) details.open = false;
      },
      { signal },
    );
    details.addEventListener(
      'toggle',
      () => {
        trigger.setAttribute('aria-expanded', String(details.open));
        if (details.open) for (const other of menus) if (other !== details) other.open = false;
      },
      { signal },
    );
    details.addEventListener(
      'focusout',
      (event) => {
        if (event.relatedTarget instanceof Node && !details.contains(event.relatedTarget))
          details.open = false;
      },
      { signal },
    );
  }
  document.addEventListener(
    'pointerdown',
    (event) => {
      for (const details of menus)
        if (!details.contains(event.target as Node)) details.open = false;
    },
    { signal },
  );
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      for (const popup of popups) if (popup.matches(':popover-open')) popup.hidePopover();
      dock.remove();
      creation.dialog.close();
      creation.dialog.remove();
      help.remove();
    },
    { once: true },
  );
}
