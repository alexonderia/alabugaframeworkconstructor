import type { Widget } from '@alabuga/framework/schema';
import { readTableClipboard, writeTableClipboard } from './table-clipboard';

type Table = Extract<Widget, { type: 'table' }>;
type Write = (widget: Widget, text: string) => void;
interface Cell {
  element: HTMLElement;
  field: HTMLElement;
  row: number;
  column: number;
  header: boolean;
  write: Write;
}
interface Actions {
  bind: (cell: HTMLElement, label: string, write: Write) => HTMLElement;
  change: (write: (widget: Widget) => void) => boolean;
  select: () => void;
}

/** Editor tables keep renderer order: sort and pagination controls are disabled by the canvas. */
export function bindTableEditing(box: HTMLElement, table: Table, actions: Actions) {
  const cells: Cell[] = [];
  const register = (
    element: HTMLElement,
    row: number,
    column: number,
    header: boolean,
    write: Write,
  ) => {
    const label = `${header ? 'Заголовок' : 'Ячейка'} ${row + 1}, ${column + 1}`;
    const field = actions.bind(element, label, write);
    field.contentEditable = 'false';
    field.setAttribute('role', 'gridcell');
    element.dataset.tableCell = `${header ? 'header' : 'body'}:${row}:${column}`;
    cells.push({ element, field, row, column, header, write });
  };
  box.querySelectorAll<HTMLElement>('thead tr').forEach((row, i) => {
    row.querySelectorAll<HTMLElement>('th').forEach((cell, j) => {
      // Remove sort buttons so their preview behavior cannot reorder editable data.
      cell.textContent = cell.textContent;
      register(cell, i, j, true, (widget, text) => {
        if (widget.type !== 'table') return;
        if (widget.headerRows) widget.headerRows[i][j].label = text;
        else if (widget.headerGroups && i === 0) widget.headerGroups[j].label = text;
        else if (i === (widget.headerGroups ? 1 : 0)) widget.columns[j].label = text;
        else if (widget.units) widget.units[j] = text;
      });
    });
  });
  const covered = new Set<string>();
  for (const span of table.merges ?? [])
    for (let r = span.row; r < span.row + span.rowSpan; r++)
      for (let c = span.column; c < span.column + span.colSpan; c++)
        if (r !== span.row || c !== span.column) covered.add(`${r}:${c}`);
  box.querySelectorAll<HTMLElement>('tbody tr').forEach((row, i) => {
    let column = 0;
    row.querySelectorAll<HTMLElement>('td').forEach((cell) => {
      while (covered.has(`${i}:${column}`)) column++;
      const col = column++,
        key = table.columns[col]?.key;
      if (!table.rows[i] || !key) return;
      register(cell, i, col, false, (widget, text) => {
        if (widget.type === 'table' && widget.rows[i]) widget.rows[i][key] = text;
      });
    });
  });
  let active: Cell | undefined, anchor: Cell | undefined;
  let settingsTimer: ReturnType<typeof setTimeout> | undefined;
  const bounds = () => {
    if (!active || !anchor) return;
    const range = {
      row: Math.min(active.row, anchor.row),
      column: Math.min(active.column, anchor.column),
      bottom: Math.max(active.row, anchor.row),
      right: Math.max(active.column, anchor.column),
    };
    if (!active.header) {
      let expanded = true;
      while (expanded) {
        expanded = false;
        for (const span of table.merges ?? []) {
          const bottom = span.row + span.rowSpan - 1,
            right = span.column + span.colSpan - 1;
          if (
            span.row > range.bottom ||
            bottom < range.row ||
            span.column > range.right ||
            right < range.column
          )
            continue;
          const next = {
            row: Math.min(range.row, span.row),
            column: Math.min(range.column, span.column),
            bottom: Math.max(range.bottom, bottom),
            right: Math.max(range.right, right),
          };
          if (JSON.stringify(next) !== JSON.stringify(range)) {
            Object.assign(range, next);
            expanded = true;
          }
        }
      }
    }
    return range;
  };
  const selected = () =>
    cells.filter((cell) => {
      if (!active || !anchor || cell.header !== active.header) return false;
      const range = bounds()!;
      return (
        cell.row >= range.row &&
        cell.row <= range.bottom &&
        cell.column >= range.column &&
        cell.column <= range.right
      );
    });
  const finish = () => {
    if (!active) return;
    active.field.contentEditable = 'false';
    active.field.setAttribute('role', 'gridcell');
    delete box.dataset.textEditing;
  };
  const choose = (cell: Cell, extend = false) => {
    finish();
    if (!extend || anchor?.header !== cell.header) anchor = cell;
    active = cell;
    actions.select();
    const range = new Set(selected());
    for (const entry of cells) {
      entry.element.toggleAttribute('data-cell-selected', range.has(entry));
      entry.element.toggleAttribute('data-cell-active', entry === cell);
      entry.field.setAttribute('aria-selected', String(range.has(entry)));
    }
    cell.field.focus({ preventScroll: true });
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
      if (!box.isConnected || active !== cell) return;
      box.dispatchEvent(
        new CustomEvent('table-cell-settings', {
          bubbles: true,
          detail: {
            id: table.id,
            cell: cell.element.dataset.tableCell,
            range: selected().length > 1 ? bounds() : undefined,
          },
        }),
      );
    }, 300);
    cell.element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const edit = (cell: Cell, replace?: string) => {
    choose(cell);
    cell.field.contentEditable = 'plaintext-only';
    cell.field.setAttribute('role', 'textbox');
    box.dataset.textEditing = 'true';
    cell.field.focus({ preventScroll: true });
    cell.field.dispatchEvent(new Event('inline-edit-start'));
    const range = document.createRange();
    range.selectNodeContents(cell.field);
    if (replace === undefined) range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    if (replace !== undefined) document.execCommand('insertText', false, replace);
  };
  const hit = (event: Event) =>
    event.target instanceof Element
      ? cells.find((cell) => cell.element.contains(event.target as Node))
      : undefined;
  box.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 || !box.classList.contains('is-selected')) return;
      const cell = hit(event);
      if (!cell || (cell === active && cell.field.isContentEditable)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      choose(cell, event.shiftKey);
    },
    { capture: true },
  );
  box.addEventListener(
    'dblclick',
    (event) => {
      const cell = hit(event);
      if (!cell) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      edit(cell);
    },
    { capture: true },
  );
  box.addEventListener('focusout', (event) => {
    if (active && event.target === active.field) finish();
  });
  box.addEventListener(
    'keydown',
    (event) => {
      const cell = hit(event);
      if (!cell || event.isComposing || event.keyCode === 229) return;
      const editing = cell.field.isContentEditable;
      const stop = () => {
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      if (event.key === 'Escape') {
        stop();
        if (editing) {
          finish();
          cell.field.focus({ preventScroll: true });
        } else {
          for (const entry of cells) {
            entry.element.removeAttribute('data-cell-selected');
            entry.element.removeAttribute('data-cell-active');
            entry.field.removeAttribute('aria-selected');
          }
          active = anchor = undefined;
          box.focus({ preventScroll: true });
        }
        return;
      }
      if (event.ctrlKey || event.metaKey) return;
      if (editing && event.altKey && event.key === 'Enter') {
        stop();
        document.execCommand('insertText', false, '\n');
        return;
      }
      if (event.key === 'Tab' || event.key === 'Enter') {
        stop();
        if (!editing && event.key === 'Enter') {
          edit(cell);
          return;
        }
        const entries = cells.filter((entry) => entry.header === cell.header);
        const next =
          event.key === 'Tab'
            ? entries[entries.indexOf(cell) + (event.shiftKey ? -1 : 1)]
            : entries.find(
                (entry) =>
                  entry.column === cell.column &&
                  entry.row === cell.row + (event.shiftKey ? -1 : 1),
              );
        finish();
        if (next) choose(next);
        return;
      }
      if (editing) return;
      if (event.key === 'F2') {
        stop();
        edit(cell);
        return;
      }
      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
      };
      const direction = arrows[event.key];
      if (direction) {
        stop();
        const next = cells
          .filter(
            (entry) =>
              entry.header === cell.header &&
              (direction[0]
                ? entry.column === cell.column && (entry.row - cell.row) * direction[0] > 0
                : entry.row === cell.row && (entry.column - cell.column) * direction[1] > 0),
          )
          .sort(
            (a, b) =>
              Math.abs(a.row - cell.row) +
              Math.abs(a.column - cell.column) -
              Math.abs(b.row - cell.row) -
              Math.abs(b.column - cell.column),
          )[0];
        if (next) choose(next, event.shiftKey);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        stop();
        const entries = selected();
        if (actions.change((widget) => entries.forEach((entry) => entry.write(widget, ''))))
          entries.forEach((entry) => {
            entry.field.textContent = '';
          });
      } else if (event.key.length === 1 && !event.altKey) {
        stop();
        edit(cell, event.key);
      }
    },
    { capture: true },
  );
  box.addEventListener(
    'paste',
    (event) => {
      const cell = hit(event);
      if (!cell || !event.clipboardData || cell.field.isContentEditable) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const text = event.clipboardData.getData('text/plain');
      if (!text) return;
      const rows = readTableClipboard(text);
      if (!rows) {
        box.dispatchEvent(
          new CustomEvent('canvas-notice', {
            bubbles: true,
            detail: 'Не удалось прочитать табличные данные: незакрытые кавычки. Вставка отменена.',
          }),
        );
        return;
      }
      const changes: { cell: Cell; text: string }[] = [];
      for (const [r, values] of rows.entries())
        for (const [c, text] of values.entries()) {
          const target = cells.find(
            (entry) =>
              entry.header === cell.header &&
              entry.row === cell.row + r &&
              entry.column === cell.column + c,
          );
          if (!target) {
            box.dispatchEvent(
              new CustomEvent('canvas-notice', {
                bubbles: true,
                detail:
                  'Диапазон выходит за доступные ячейки или пересекает объединение. Вставка отменена.',
              }),
            );
            return;
          }
          changes.push({ cell: target, text });
        }
      if (
        actions.change((widget) => changes.forEach((entry) => entry.cell.write(widget, entry.text)))
      )
        changes.forEach((entry) => {
          entry.cell.field.textContent = entry.text;
        });
    },
    { capture: true },
  );
  for (const type of ['copy', 'cut'] as const)
    box.addEventListener(
      type,
      (event) => {
        if (!active || active.field.isContentEditable || !event.clipboardData || !hit(event))
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const entries = selected();
        const rows = [...new Set(entries.map((entry) => entry.row))];
        event.clipboardData.setData(
          'text/plain',
          writeTableClipboard(
            rows.map((row) =>
              entries
                .filter((entry) => entry.row === row)
                .map((entry) => entry.field.textContent ?? ''),
            ),
          ),
        );
        if (
          type === 'cut' &&
          actions.change((widget) => entries.forEach((entry) => entry.write(widget, '')))
        )
          entries.forEach((entry) => {
            entry.field.textContent = '';
          });
      },
      { capture: true },
    );
}
