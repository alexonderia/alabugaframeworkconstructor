import { el, button, iconButton } from './ui';
import type { AFDocument } from '@alabuga/framework/schema';
import { controlHints, settingsInfo } from './control-hints';
import { compactEditorQuery } from './editor-commands';

/** Sidebar shell and lifetime. The layer tree owns the single document list. */
export function createOutline(root: HTMLElement, add: () => void) {
  const host = el('div', 'editor-outline');
  host.setAttribute('role', 'complementary');
  host.setAttribute('aria-label', 'Структура документа');
  const header = el('div', 'outline-header'),
    row = el('div', 'outline-heading-row');
  const heading = el('h2'),
    count = el('span', 'outline-count');
  const actions = el('div', 'settings-header-actions');
  const lifecycle = new AbortController();
  const hints = controlHints(host, lifecycle.signal);
  const plus = button('+', add, 'af-btn af-btn--secondary af-btn--icon af-btn--sm outline-add');
  actions.append(
    settingsInfo(
      'О структуре документа',
      'Слайды или секции и их элементы находятся в одном дереве. Нажмите на элемент для выбора на холсте. F2, двойное нажатие или значок переименования меняют название в структуре. Стрелка раскрывает вложенность, меню раздела позволяет дублировать, переместить или удалить его. Alt + стрелки вверх/вниз меняют порядок разделов.',
    ),
    plus,
    iconButton(
      'Закрыть структуру',
      () => root.classList.remove('outline-open'),
      'close',
      'af-btn af-btn--clear af-btn--lg outline-close',
    ),
  );
  row.append(heading, count, actions);
  header.append(row);
  host.append(header);
  root.append(host);
  const compact = matchMedia(compactEditorQuery),
    key = 'alabuga:outline-collapsed';
  let collapsed = false,
    kind: AFDocument['kind'] = 'page',
    frame = 0,
    focusAfterLayout = false;
  try {
    collapsed = localStorage.getItem(key) === 'true';
  } catch {}
  const sync = () => {
    const active = collapsed && !compact.matches;
    const restoreFocus = active && host.contains(document.activeElement);
    root.classList.toggle('outline-collapsed', active);
    collapse.setAttribute('aria-expanded', String(!active));
    const label = `${active ? 'Развернуть' : 'Свернуть'} ${kind === 'page' ? 'секции' : 'слайды'}`;
    collapse.setAttribute('aria-label', label);
    collapse.title = label;
    for (const body of host.querySelectorAll<HTMLElement>('.outline-body')) body.hidden = active;
    if (restoreFocus) focusAfterLayout = true;
  };
  const collapse = iconButton(
    'Свернуть секции',
    () => {
      collapsed = !collapsed;
      try {
        localStorage.setItem(key, String(collapsed));
      } catch {}
      hints.hide();
      for (const menu of host.querySelectorAll<HTMLDetailsElement>('.outline-menu[open]'))
        menu.open = false;
      sync();
      collapse.focus({ preventScroll: true });
      schedule();
    },
    'chevron',
    'af-btn af-btn--secondary outline-collapse',
  );
  root.append(collapse);
  collapse.setAttribute('aria-controls', 'project-layers');
  const layout = () => {
    frame = 0;
    if (!host.getClientRects().length) {
      collapse.hidden = true;
      return;
    }
    const bounds = host.getBoundingClientRect();
    const height = Math.max(160, innerHeight - Math.max(12, bounds.top) - 12);
    host.style.setProperty('--constructor-outline-height', height + 'px');
    collapse.hidden = compact.matches;
    if (focusAfterLayout && !collapse.hidden) {
      collapse.focus({ preventScroll: true });
      focusAfterLayout = false;
    }
    collapse.style.left = (root.classList.contains('outline-collapsed') ? 24 : bounds.right) + 'px';
    collapse.style.top =
      Math.max(24, Math.min(innerHeight - 24, bounds.top + Math.min(bounds.height, height) / 2)) +
      'px';
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(layout);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(root, { attributes: true, attributeFilter: ['class'] });
  const size = new ResizeObserver(schedule);
  size.observe(header);
  window.addEventListener('resize', schedule, { signal: lifecycle.signal });
  window.addEventListener('scroll', schedule, {
    signal: lifecycle.signal,
    capture: true,
    passive: true,
  });
  compact.addEventListener(
    'change',
    () => {
      sync();
      schedule();
    },
    { signal: lifecycle.signal },
  );
  const update = (doc: AFDocument, _active: number) => {
    kind = doc.kind;
    heading.textContent = 'Слои';
    heading.title = kind === 'presentation' ? 'Слайды и слои' : 'Секции и слои';
    count.textContent = String(doc.pages.length);
    plus.setAttribute('aria-label', kind === 'presentation' ? 'Добавить слайд' : 'Добавить секцию');
    sync();
    schedule();
  };
  return Object.assign(update, {
    destroy() {
      lifecycle.abort();
      observer.disconnect();
      size.disconnect();
      cancelAnimationFrame(frame);
      root.classList.remove('outline-collapsed');
      collapse.remove();
      host.remove();
    },
  });
}
