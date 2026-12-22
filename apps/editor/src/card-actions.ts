import { button, el } from './ui';
import type { quickActions } from './quick-actions';
import { actionIcon } from './action-icons';

export function bindCardActions(
  nodes: NodeListOf<HTMLElement>,
  commit: Parameters<typeof quickActions>[2],
) {
  const cards = Array.from(nodes);
  if (cards.length < 2) return;
  cards.forEach((card, index) => {
    const swap = (to: number) => {
      if (to === index || !cards[to]) return;
      commit((target) => {
        if (target.type !== 'cards' || !target.items[index] || !target.items[to]) return;
        [target.items[index], target.items[to]] = [target.items[to], target.items[index]];
      }, 'Карточки поменялись местами');
    };
    const tools = el('div', 'card-actions');
    const grip = button('', () => {}, 'af-btn af-btn--ghost af-btn--sm af-btn--icon card-grip');
    grip.append(actionIcon('grip'));
    grip.setAttribute('aria-label', 'Переместить карточку ' + (index + 1));
    grip.title = 'Перетащите на другую карточку или используйте стрелки';
    const remove = button(
      '',
      () => {
        commit((target) => {
          if (target.type === 'cards' && target.items.length > 1) target.items.splice(index, 1);
        }, 'Карточка удалена');
      },
      'af-btn af-btn--ghost af-btn--sm af-btn--icon',
    );
    remove.setAttribute('aria-label', 'Удалить карточку ' + (index + 1));
    remove.append(actionIcon('close'));
    remove.title = 'Удалить карточку';
    tools.append(grip, remove);
    card.append(tools);
    tools.ondblclick = (e) => e.stopPropagation();
    tools.onkeydown = (e) => {
      e.stopPropagation();
      if (e.target !== grip) return;
      if (e.key === 'Escape' && pointer !== undefined) {
        grip.releasePointerCapture(pointer);
        reset();
      }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      swap(index + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1));
    };
    let pointer: number | undefined;
    const destination = (e: PointerEvent) =>
      cards.findIndex((item) => item.contains(document.elementFromPoint(e.clientX, e.clientY)));
    function reset() {
      pointer = undefined;
      card.classList.remove('card-dragging');
      cards.forEach((item) => item.classList.remove('card-drop'));
    }
    grip.onpointerdown = (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.stopPropagation();
      grip.focus({ preventScroll: true });
      grip.setPointerCapture(e.pointerId);
      pointer = e.pointerId;
      card.classList.add('card-dragging');
    };
    grip.onpointermove = (e) => {
      if (pointer !== e.pointerId) return;
      const to = destination(e);
      cards.forEach((item, i) => item.classList.toggle('card-drop', i === to && i !== index));
    };
    grip.onlostpointercapture = grip.onpointercancel = reset;
    grip.onpointerup = (e) => {
      if (pointer !== e.pointerId) return;
      const to = destination(e);
      reset();
      swap(to);
    };
  });
}
