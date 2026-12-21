import { actionIcon } from './action-icons';
import { el, button } from './ui';

export type SectionAction = 'rename' | 'copy' | 'up' | 'down' | 'delete';

/** Section commands live beside their section in the same layer tree. */
export function layerSectionMenu(
  index: number,
  total: number,
  title: string,
  kind: 'page' | 'presentation',
  action: (action: SectionAction, index: number) => void,
) {
  const menu = el('details', 'outline-menu');
  const summary = el('summary', 'af-btn af-btn--clear af-btn--sm');
  summary.append(actionIcon('more'));
  summary.setAttribute(
    'aria-label',
    `Действия: ${kind === 'page' ? 'секция' : 'слайд'} «${title}»`,
  );
  const controls = el('div', 'outline-actions section-action-popover');
  controls.popover = 'auto';
  controls.setAttribute('aria-label', 'Быстрые действия');
  summary.setAttribute('aria-haspopup', 'true');
  summary.setAttribute('aria-expanded', 'false');
  const position = () => {
    const bounds = summary.getBoundingClientRect();
    const width = controls.offsetWidth;
    const height = controls.offsetHeight;
    controls.style.left = Math.max(8, Math.min(bounds.right, innerWidth - width - 8)) + 'px';
    controls.style.top = Math.max(8, Math.min(bounds.bottom + 4, innerHeight - height - 8)) + 'px';
  };
  menu.addEventListener('toggle', () => {
    summary.setAttribute('aria-expanded', String(menu.open));
    if (menu.open && menu.isConnected) {
      if (!controls.matches(':popover-open')) controls.showPopover();
      position();
    } else if (controls.matches(':popover-open')) controls.hidePopover();
  });
  controls.addEventListener('toggle', () => {
    if (!controls.matches(':popover-open')) menu.open = false;
  });
  menu.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && !menu.contains(event.relatedTarget)) {
      menu.open = false;
      if (controls.matches(':popover-open')) controls.hidePopover();
    }
  });
  for (const [id, label, icon] of [
    ['rename', 'Переименовать', 'rename'],
    ['copy', 'Дублировать', 'copy'],
    ['up', 'Выше', 'up'],
    ['down', 'Ниже', 'down'],
    ['delete', 'Удалить', 'delete'],
  ] as const) {
    const control = button(label, () => action(id, index), 'af-btn af-btn--clear af-btn--sm', icon);
    control.dataset.action = id;
    control.disabled =
      id === 'up'
        ? index === 0
        : id === 'down'
          ? index === total - 1
          : id === 'delete'
            ? total === 1
            : false;
    const full = {
      rename: 'Название в структуре',
      copy: 'Дублировать',
      up: 'Переместить выше',
      down: 'Переместить ниже',
      delete: 'Удалить',
    }[id];
    control.setAttribute(
      'aria-label',
      `${full}: ${kind === 'page' ? 'секцию' : 'слайд'} «${title}»`,
    );
    controls.append(control);
  }
  controls.addEventListener(
    'click',
    () => {
      menu.open = false;
      controls.hidePopover();
    },
    { capture: true },
  );
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      menu.open = false;
      summary.focus();
    } else if (event.target === summary && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      menu.open = true;
      if (!controls.matches(':popover-open')) controls.showPopover();
      position();
      const buttons = controls.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
      (event.key === 'ArrowDown' ? buttons[0] : buttons[buttons.length - 1])?.focus();
    }
  });
  menu.append(summary, controls);
  return menu;
}
