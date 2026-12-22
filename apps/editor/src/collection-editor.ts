import type { Widget } from '@alabuga/framework/schema';
import { el, iconButton } from './ui';

type Collection = Extract<Widget, { type: 'cards' | 'gallery' }>;
type Item = Collection['items'][number];

/** Show item summaries first and keep actions beside the item they affect. */
export function collectionEditor(
  host: HTMLElement,
  widget: Collection,
  changed: () => void,
  fields: (host: HTMLElement, item: Item) => void,
) {
  const list = el('div', 'collection-editor');
  list.dataset.propertyGroup = 'content';
  host.append(list);
  const draw = (active?: number, focus = false) => {
    const opened = new Set(
      Array.from(list.querySelectorAll<HTMLDetailsElement>('.collection-item[open]')).map((node) =>
        Number(node.dataset.index),
      ),
    );
    const first = !list.childElementCount;
    list.replaceChildren();
    const toolbar = el('div', 'collection-toolbar');
    toolbar.append(
      el(
        'span',
        'af-help',
        `${widget.type === 'cards' ? 'Карточки' : 'Изображения'} · ${widget.items.length}/6`,
      ),
    );
    const add = iconButton(
      'Добавить элемент',
      () => {
        if (widget.type === 'cards') widget.items.push({ title: 'Новая карточка', text: '' });
        else
          widget.items.push({
            src: '../assets/brand-landscape.svg',
            alt: 'Изображение',
            caption: '',
          });
        draw(widget.items.length - 1, true);
        changed();
      },
      'add',
      'af-btn af-btn--clear af-btn--sm content-action',
    );
    add.disabled = widget.items.length >= 6;
    toolbar.append(add);
    list.append(toolbar);
    widget.items.forEach((item, index) => {
      const details = el('details', 'collection-item');
      details.dataset.index = String(index);
      details.dataset.setting = 'collection-item-' + index;
      details.open =
        active !== undefined ? index === active : opened.has(index) || (first && index === 0);
      const summary = el('summary', 'af-btn af-btn--clear af-btn--sm collection-item-summary');
      const title = 'title' in item ? item.title : item.caption || item.alt;
      const name = el('span', 'collection-item-name', `${index + 1}. ${title || 'Без названия'}`);
      name.title = title;
      const actions = el('span', 'collection-item-actions');
      const action = (
        label: string,
        icon: 'up' | 'down' | 'copy' | 'delete',
        work: () => void,
        disabled: boolean,
      ) => {
        const control = iconButton(
          label,
          work,
          icon,
          'af-btn af-btn--clear af-btn--sm content-action',
        );
        control.disabled = disabled;
        control.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
        });
        actions.append(control);
      };
      for (const [delta, icon, title] of [
        [-1, 'up', 'Поднять элемент'],
        [1, 'down', 'Опустить элемент'],
      ] as const)
        action(
          title,
          icon,
          () => {
            const other = index + delta;
            [widget.items[index], widget.items[other]] = [widget.items[other], widget.items[index]];
            draw(other);
            changed();
          },
          index + delta < 0 || index + delta >= widget.items.length,
        );
      action(
        'Дублировать элемент',
        'copy',
        () => {
          (widget.items as Item[]).splice(index + 1, 0, structuredClone(item));
          draw(index + 1, true);
          changed();
        },
        widget.items.length >= 6,
      );
      action(
        'Удалить элемент',
        'delete',
        () => {
          widget.items.splice(index, 1);
          draw(Math.min(index, widget.items.length - 1));
          changed();
          list
            .querySelector<HTMLDetailsElement>('.collection-item[open]')
            ?.querySelector<HTMLElement>('summary')
            ?.focus();
        },
        widget.items.length === 1,
      );
      summary.append(name, actions);
      const body = el('div', 'collection-item-fields');
      fields(body, item);
      body.addEventListener('input', () => {
        const title = 'title' in item ? item.title : item.caption || item.alt;
        name.textContent = `${index + 1}. ${title || 'Без названия'}`;
        name.title = title;
      });
      details.append(summary, body);
      list.append(details);
      if (focus && active === index) body.querySelector<HTMLElement>('input,textarea')?.focus();
    });
  };
  draw();
}
