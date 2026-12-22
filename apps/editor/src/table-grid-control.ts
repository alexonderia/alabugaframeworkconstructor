import type { Widget } from '@alabuga/framework/schema';
import { el, button } from './ui';

export function tableGridControl(table: Extract<Widget, { type: 'table' }>, changed: () => void) {
  const root = el('fieldset', 'table-grid-control');
  root.append(el('legend', 'af-label', 'Сетка таблицы'));
  const fields = el('div', 'settings-pair');
  function count(label: string, value: number, max: number) {
    const field = el('label', 'af-field');
    const input = el('input', 'af-input af-input--sm');
    input.type = 'number';
    input.min = label === 'Столбцы таблицы' ? '1' : '0';
    input.max = String(max);
    input.step = '1';
    input.value = String(value);
    input.setAttribute('aria-label', label);
    field.append(el('span', 'af-label', label === 'Столбцы таблицы' ? 'Столбцы' : 'Строки'), input);
    fields.append(field);
    return input;
  }
  const columns = count('Столбцы таблицы', table.columns.length, 30);
  const rows = count('Строки таблицы', table.rows.length, 5000);
  const grid = el('div', 'table-grid-picker');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Выбрать размер таблицы');
  function resize(width: number, height: number) {
    if (width === table.columns.length && height === table.rows.length) return;
    const removed = table.rows.some((row, i) =>
      Object.entries(row).some(
        ([key, value]) =>
          (i >= height || table.columns.findIndex((c) => c.key === key) >= width) &&
          value !== '' &&
          value !== null,
      ),
    );
    if (removed && !window.confirm('Уменьшение таблицы удалит заполненные ячейки. Продолжить?')) {
      columns.value = String(table.columns.length);
      rows.value = String(table.rows.length);
      return;
    }
    const oldWidth = table.columns.length;
    while (table.columns.length < width) {
      const key = 'c' + crypto.randomUUID();
      table.columns.push({ key, label: 'Новая колонка' });
      table.rows.forEach((row) => (row[key] = ''));
      table.units?.push('');
      table.headerGroups?.push({ label: 'Новая колонка', span: 1 });
      table.headerRows?.[0]?.push({ label: 'Новая колонка', rowSpan: table.headerRows.length });
    }
    if (width < oldWidth) {
      const removedKeys = table.columns.splice(width).map((c) => c.key);
      table.rows.forEach((row) => removedKeys.forEach((key) => delete row[key]));
      if (table.units) table.units = table.units.slice(0, width);
      if (table.headerGroups) {
        let col = 0;
        table.headerGroups = table.headerGroups.flatMap((group) => {
          const span = Math.min(group.span, width - col);
          col += group.span;
          return span > 0 ? [{ ...group, span }] : [];
        });
      }
      if (table.headerRows) {
        const occupied: number[] = [];
        table.headerRows = table.headerRows.map((row, ri) => {
          let col = 0;
          return row.flatMap((cell) => {
            while ((occupied[col] ?? 0) > ri) col++;
            const start = col,
              span = cell.colSpan ?? 1;
            col += span;
            for (let i = start; i < col; i++) occupied[i] = ri + (cell.rowSpan ?? 1);
            return start < width ? [{ ...cell, colSpan: Math.min(span, width - start) }] : [];
          });
        });
      }
    }
    table.rows.length = Math.min(table.rows.length, height);
    while (table.rows.length < height)
      table.rows.push(Object.fromEntries(table.columns.map((c) => [c.key, ''])));
    if (table.merges)
      table.merges = table.merges
        .filter((m) => m.column < width && m.row < height)
        .map((m) => ({
          ...m,
          colSpan: Math.min(m.colSpan, width - m.column),
          rowSpan: Math.min(m.rowSpan, height - m.row),
        }))
        .filter((m) => m.colSpan > 1 || m.rowSpan > 1);
    changed();
  }
  const apply = () => {
    if (columns.value && rows.value && columns.checkValidity() && rows.checkValidity())
      resize(columns.valueAsNumber, rows.valueAsNumber);
  };
  columns.addEventListener('change', apply);
  rows.addEventListener('change', apply);
  const cells: HTMLButtonElement[] = [];
  const highlight = (width: number, height: number) =>
    cells.forEach((cell, i) =>
      cell.classList.toggle('is-active', i % 10 < width && Math.floor(i / 10) < height),
    );
  for (let row = 1; row <= 8; row++)
    for (let col = 1; col <= 10; col++) {
      const cell = button(
        '',
        () => resize(col, row),
        'af-btn af-btn--ghost af-btn--sm table-grid-picker__cell',
      );
      cell.setAttribute('aria-label', `${col} × ${row}`);
      cell.title = `${col} столбцов × ${row} строк`;
      cell.addEventListener('pointerenter', () => highlight(col, row));
      cell.addEventListener('focus', () => highlight(col, row));
      cells.push(cell);
      grid.append(cell);
    }
  highlight(table.columns.length, table.rows.length);
  grid.addEventListener('pointerleave', () => highlight(table.columns.length, table.rows.length));
  root.append(fields, grid);
  return root;
}
