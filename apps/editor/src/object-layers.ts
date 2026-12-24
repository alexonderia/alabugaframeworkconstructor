import type { AFDocument } from '@alabuga/framework/schema';
import { frameworkDom as dom } from './framework-adapter';
import { el, button } from './ui';
import { actionIcon, type ActionIcon } from './action-icons';
import { documentLayers, filterLayers, type LayerNode } from './layer-tree';
import { layerSectionMenu, type SectionAction } from './layer-section-menu';
import { renameLayer } from './layer-labels';
import { canReorderLayers } from './layer-order';

export function objectLayers(
  host: HTMLElement,
  canvas: HTMLElement,
  actions: {
    select: (id: string) => boolean;
    section: (index: number) => boolean;
    background: (index: number) => boolean;
    name: (id: string) => string | undefined;
    rename: (node: LayerNode, name: string) => boolean;
    currentName: (node: LayerNode) => string;
    document: (trigger: HTMLElement) => boolean;
    sectionAction: (action: Exclude<SectionAction, 'rename'>, index: number) => void;
    reorder: (from: LayerNode, to: LayerNode, after: boolean) => string | undefined;
    signal: AbortSignal;
  },
) {
  host.classList.add('has-layer-tree');
  const panel = el('div', 'object-layers');
  panel.id = 'project-layers';
  const searchBox = el('div', 'layer-search');
  const search = el('input', 'af-input af-input--sm');
  search.type = 'search';
  search.placeholder = 'Поиск по слоям';
  search.setAttribute('aria-label', 'Поиск по слоям');
  searchBox.append(actionIcon('search'), search);
  const list = el('ul', 'layer-tree outline-body');
  list.tabIndex = 0;
  list.setAttribute('role', 'tree');
  list.setAttribute('aria-label', 'Слои документа');
  const empty = el('p', 'af-help layer-search-empty', 'Слои не найдены');
  empty.setAttribute('role', 'status');
  empty.hidden = true;
  panel.append(searchBox, list, empty);
  host.querySelector('.outline-header')!.after(panel);
  const expanded = new Map<string, boolean>([['document', true]]);
  const elements = new Map<string, HTMLElement>();
  let dragging: LayerNode | undefined;
  const clearDrop = () =>
    list
      .querySelectorAll('[data-layer-drop]')
      .forEach((row) => row.removeAttribute('data-layer-drop'));
  actions.signal.addEventListener(
    'abort',
    () => {
      dragging = undefined;
      clearDrop();
    },
    { once: true },
  );
  let renameFirstClick: (() => void) | undefined;
  let model: LayerNode | undefined,
    selectedWidget = '',
    selectedNode = '',
    signature = '';
  let activeSection = '',
    initialized = false;
  let activeIndex = 0,
    sectionCount = 0,
    kind: AFDocument['kind'] = 'page';
  const visible = () =>
    [...list.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter(
      (node) => !node.closest('[hidden]'),
    );
  const focusRow = (row?: HTMLElement) => {
    if (!row) return;
    for (const item of elements.values()) item.tabIndex = item === row ? 0 : -1;
    row.focus({ preventScroll: true });
    row.querySelector('.layer-tree-row')?.scrollIntoView({ block: 'nearest' });
  };
  const syncSelection = () => {
    for (const [id, row] of elements) {
      const selected = id === selectedNode;
      row.setAttribute('aria-selected', String(selected));
      row.classList.toggle(
        'is-current',
        selected || row.dataset.sectionIndex === String(activeIndex),
      );
      if (row.dataset.layerId) row.setAttribute('aria-current', String(selected));
      const sectionSelect = row.querySelector<HTMLElement>(
        ':scope > .layer-tree-row > .outline-select',
      );
      if (sectionSelect)
        sectionSelect.setAttribute(
          'aria-current',
          String(row.dataset.sectionIndex === String(activeIndex)),
        );
      const menu = row.querySelector<HTMLElement>(':scope > .outline-menu');
      if (menu) menu.hidden = row.dataset.sectionIndex !== String(activeIndex);
    }
  };
  const syncExpansion = () => {
    for (const [id, item] of elements) {
      const children = item.querySelector<HTMLElement>(':scope > .layer-tree-group');
      if (!children) continue;
      const open = !!search.value.trim() || (expanded.get(id) ?? false);
      item.setAttribute('aria-expanded', String(open));
      children.hidden = !open;
    }
  };
  const findPath = (node: LayerNode, id: string): LayerNode[] | undefined => {
    if (node.id === id) return [node];
    for (const child of node.children) {
      const branch = findPath(child, id);
      if (branch) return [node, ...branch];
    }
  };
  const activate = (node: LayerNode, edit = false) => {
    const accepted =
      node.type === 'document'
        ? actions.document(elements.get(node.id)!)
        : node.type === 'background'
          ? actions.background(node.section)
          : node.widget
            ? actions.select(node.widget)
            : actions.section(node.section);
    if (!accepted) return;
    if (node.widget && !node.selector)
      canvas.dispatchEvent(
        new CustomEvent('table-cell-settings', { detail: { id: node.widget, cell: '' } }),
      );
    if (node.widget && node.selector) {
      const cell = canvas
        .querySelector(dom.widgetById(node.widget))
        ?.querySelector(node.selector)
        ?.closest<HTMLElement>('[data-table-cell]');
      if (cell)
        canvas.dispatchEvent(
          new CustomEvent('table-cell-settings', {
            detail: { id: node.widget, cell: cell.dataset.tableCell },
          }),
        );
    }
    selectedNode = node.id;
    syncSelection();
    canvas
      .querySelectorAll('[data-layer-selected]')
      .forEach((target) => target.removeAttribute('data-layer-selected'));
    if (edit && node.widget) {
      const focusEditor = () => {
        if (!canvas.isConnected || selectedNode !== node.id) return;
        const box = canvas.querySelector<HTMLElement>(dom.widgetById(node.widget!));
        const target = node.selector ? box?.querySelector<HTMLElement>(node.selector) : box;
        if (!target) return;
        if (document.activeElement === target) {
          target.setAttribute('data-layer-selected', '');
          return;
        }
        target.scrollIntoView({ block: 'nearest' });
        if (target.closest('[data-table-cell]')) {
          target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
          target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'F2' }));
        } else {
          if (!target.matches('[contenteditable]') && !target.hasAttribute('tabindex'))
            target.tabIndex = -1;
          target.focus({ preventScroll: true });
        }
        target.setAttribute('data-layer-selected', '');
      };
      focusEditor();
    } else focusRow(elements.get(node.id));
  };
  const icons: Record<LayerNode['type'], ActionIcon> = {
    document: 'page',
    section: 'section',
    background: 'image',
    image: 'image',
    text: 'text',
    container: 'container',
    table: 'table',
    button: 'button',
  };
  const render = () => {
    if (!model) return;
    const focused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement.closest<HTMLElement>('[data-layer-node]')?.dataset.layerNode
        : undefined;
    const scroll = list.scrollTop;
    const filtered = filterLayers([model], search.value);
    list.replaceChildren();
    renameFirstClick = undefined;
    elements.clear();
    const append = (node: LayerNode, parent: HTMLElement, depth: number) => {
      const item = el('li', 'layer-tree-item');
      item.setAttribute('role', 'treeitem');
      item.setAttribute('aria-label', node.label);
      item.setAttribute('aria-level', String(depth + 1));
      item.dataset.layerNode = node.id;
      item.style.setProperty('--layer-depth', String(depth));
      if (node.id.startsWith('widget:')) item.dataset.layerId = node.widget;
      if (node.type === 'section') {
        item.classList.add('outline-row');
        item.dataset.sectionIndex = String(node.section);
      }
      item.tabIndex = -1;
      const row = el('div', 'layer-tree-row');
      row.style.setProperty('--layer-depth', String(depth));
      if (node.order) {
        row.draggable = true;
        row.addEventListener('dragstart', (event) => {
          if ((event.target as Element).closest('input,textarea,.layer-rename,.layer-disclosure')) {
            event.preventDefault();
            return;
          }
          dragging = node;
          renameFirstClick = undefined;
          row.classList.add('is-dragging');
          event.dataTransfer!.effectAllowed = 'move';
          event.dataTransfer!.setData('application/x-constructor-layer', node.id);
        });
        row.addEventListener('dragover', (event) => {
          if (!dragging || !canReorderLayers(dragging, node)) return;
          event.preventDefault();
          event.dataTransfer!.dropEffect = 'move';
          clearDrop();
          const bounds = row.getBoundingClientRect();
          row.dataset.layerDrop =
            event.clientY > bounds.top + bounds.height / 2 ? 'after' : 'before';
        });
        row.addEventListener('dragleave', (event) => {
          if (!(event.relatedTarget instanceof Node) || !row.contains(event.relatedTarget))
            row.removeAttribute('data-layer-drop');
        });
        row.addEventListener('drop', (event) => {
          if (!dragging || !canReorderLayers(dragging, node)) return;
          event.preventDefault();
          event.stopPropagation();
          const from = dragging;
          const after = row.dataset.layerDrop === 'after';
          dragging = undefined;
          clearDrop();
          const id = actions.reorder(from, node, after);
          if (id) {
            selectedNode = id;
            syncSelection();
            focusRow(elements.get(id));
          }
        });
        row.addEventListener('dragend', () => {
          dragging = undefined;
          row.classList.remove('is-dragging');
          clearDrop();
        });
      }
      const children = el('ul', 'layer-tree-group');
      children.setAttribute('role', 'group');
      const toggle = (open: boolean) => {
        expanded.set(node.id, open);
        item.setAttribute('aria-expanded', String(open));
        children.hidden = !open;
      };
      if (node.children.length) {
        const arrow = button(
          '',
          () => {
            toggle(children.hidden);
            focusRow(item);
          },
          'af-btn af-btn--clear af-btn--sm layer-disclosure',
        );
        arrow.tabIndex = -1;
        arrow.setAttribute('aria-label', `Раскрыть или свернуть: ${node.label}`);
        arrow.append(actionIcon('chevron'));
        row.append(arrow);
        const open = !!search.value.trim() || (expanded.get(node.id) ?? false);
        item.setAttribute('aria-expanded', String(open));
        children.hidden = !open;
      } else row.append(el('span', 'layer-disclosure-spacer'));
      const icon = actionIcon(icons[node.type]);
      icon.classList.add('layer-type-icon');
      const label =
        node.type === 'section'
          ? button(
              node.label,
              () => {},
              'af-btn af-btn--clear af-btn--sm layer-tree-label outline-select',
            )
          : el('span', 'layer-tree-label', node.label);
      if (node.type === 'section') {
        label.dataset.outlineIndex = String(node.section);
        label.setAttribute('aria-label', `${node.section + 1}. ${node.description || node.label}`);
        label.tabIndex = -1;
      }
      label.title = node.description || node.label;
      const beginRename = () => {
        renameLayer(
          label,
          actions.currentName(node),
          (name) => actions.rename(node, name),
          () => focusRow(elements.get(node.id)),
        );
      };
      row.append(icon, label);
      if (node.type !== 'section' && node.type !== 'document') {
        const rename = button('', beginRename, 'af-btn af-btn--clear af-btn--sm layer-rename');
        rename.setAttribute('aria-label', `Переименовать слой: ${node.label}`);
        rename.append(actionIcon('rename'));
        row.append(rename);
      }
      row.addEventListener('click', (event) => {
        event.stopPropagation();
        if (
          !(event.target as Element).closest('.layer-disclosure,.layer-rename,.layer-name-input')
        ) {
          // Activating a section can scroll a different row under the pointer.
          if (event.detail < 2) {
            renameFirstClick = beginRename;
            activate(node, true);
          }
        } else renameFirstClick = undefined;
      });
      row.addEventListener('dblclick', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!(event.target as Element).closest('.layer-disclosure,.layer-rename,.layer-name-input'))
          (renameFirstClick ?? beginRename)();
        renameFirstClick = undefined;
      });
      item.addEventListener('keydown', (event) => {
        if (
          node.order &&
          event.target === item &&
          event.altKey &&
          ['ArrowUp', 'ArrowDown'].includes(event.key)
        ) {
          event.preventDefault();
          event.stopPropagation();
          const branch = model && findPath(model, node.id);
          const siblings = branch?.at(-2)?.children.filter((sibling) => sibling.order);
          const index = siblings?.findIndex((sibling) => sibling.id === node.id) ?? -1;
          const next = siblings?.[index + (event.key === 'ArrowUp' ? -1 : 1)];
          const id = next && actions.reorder(node, next, event.key === 'ArrowDown');
          if (id) {
            selectedNode = id;
            syncSelection();
            focusRow(elements.get(id));
          }
          return;
        }
        if (event.target !== item || event.ctrlKey || event.metaKey || event.altKey) return;
        const rows = visible(),
          index = rows.indexOf(item);
        if (
          [
            'ArrowDown',
            'ArrowUp',
            'Home',
            'End',
            'ArrowRight',
            'ArrowLeft',
            'Enter',
            ' ',
            'F2',
          ].includes(event.key)
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'ArrowDown') focusRow(rows[index + 1]);
          else if (event.key === 'ArrowUp') focusRow(rows[index - 1]);
          else if (event.key === 'Home') focusRow(rows[0]);
          else if (event.key === 'End') focusRow(rows.at(-1));
          else if (event.key === 'ArrowRight' && node.children.length) {
            if (children.hidden) toggle(true);
            else focusRow(children.querySelector<HTMLElement>('[role="treeitem"]') ?? undefined);
          } else if (event.key === 'ArrowLeft') {
            if (node.children.length && !children.hidden) toggle(false);
            else
              focusRow(item.parentElement?.closest<HTMLElement>('[role="treeitem"]') ?? undefined);
          } else if (event.key === 'F2') beginRename();
          else if (event.key === 'Enter') activate(node, true);
          else if (event.key === ' ') activate(node, true);
        }
      });
      item.append(row);
      if (node.type === 'section')
        item.append(
          layerSectionMenu(
            node.section,
            sectionCount,
            node.description || node.label,
            kind,
            (action, index) =>
              action === 'rename' ? beginRename() : actions.sectionAction(action, index),
          ),
        );
      elements.set(node.id, item);
      for (const child of node.children) append(child, children, depth + 1);
      if (node.children.length) item.append(children);
      parent.append(item);
    };
    filtered.forEach((node) => append(node, list, 0));
    empty.hidden = filtered.length > 0;
    syncSelection();
    const focus = (focused && elements.get(focused)) || elements.get(selectedNode) || visible()[0];
    if (focus && !focus.closest('[hidden]')) focus.tabIndex = 0;
    else if (visible()[0]) visible()[0].tabIndex = 0;
    list.scrollTop = scroll;
    if (focused) focusRow(focus);
  };
  search.addEventListener('input', render);
  document.addEventListener(
    'pointerdown',
    (event) => {
      for (const menu of list.querySelectorAll<HTMLDetailsElement>('.outline-menu[open]'))
        if (event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    },
    { signal: actions.signal },
  );
  canvas.addEventListener(
    'pointerdown',
    () => {
      canvas
        .querySelectorAll('[data-layer-selected]')
        .forEach((target) => target.removeAttribute('data-layer-selected'));
    },
    { signal: actions.signal, capture: true },
  );
  search.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusRow(visible()[0]);
    }
    if (event.key === 'Escape' && search.value) {
      event.preventDefault();
      event.stopPropagation();
      search.value = '';
      render();
    }
  });
  canvas.addEventListener('focusin', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches('.inline-editable') || !model) return;
    const widget = target.closest<HTMLElement>('[data-widget-id]')?.dataset.widgetId;
    const visit = (node: LayerNode): LayerNode | undefined => {
      for (const child of node.children) {
        const found = visit(child);
        if (found) return found;
      }
      return node.widget === widget && node.selector && target.matches(node.selector)
        ? node
        : undefined;
    };
    const found = visit(model);
    if (found) {
      selectedNode = found.id;
      let changed = false;
      for (const parent of (findPath(model, found.id) ?? []).slice(0, -1))
        if (!expanded.get(parent.id)) {
          expanded.set(parent.id, true);
          changed = true;
        }
      if (changed) syncExpansion();
      syncSelection();
    }
  });
  return (doc: AFDocument, section: number, selected: string, _preview: boolean) => {
    activeIndex = section;
    sectionCount = doc.pages.length;
    kind = doc.kind;
    const sectionId = doc.pages[section].id;
    if (selectedWidget !== selected || activeSection !== sectionId || !selectedNode)
      selectedNode = selected ? `widget:${selected}` : `section:${sectionId}`;
    let expansionChanged = activeSection !== sectionId;
    if (expansionChanged) expanded.set(`section:${sectionId}`, true);
    activeSection = sectionId;
    selectedWidget = selected;
    model = documentLayers(doc, actions.name);
    const branch = findPath(model, selectedNode);
    if (!branch) selectedNode = selected ? `widget:${selected}` : `section:${sectionId}`;
    for (const parent of (branch ?? []).slice(0, -1))
      if (!expanded.get(parent.id)) {
        expanded.set(parent.id, true);
        expansionChanged = true;
      }
    if (!initialized) {
      expanded.set(`section:${sectionId}`, true);
      initialized = true;
    }
    const next = JSON.stringify(model);
    if (signature !== next) {
      signature = next;
      render();
    } else {
      if (expansionChanged) syncExpansion();
      syncSelection();
    }
  };
}
