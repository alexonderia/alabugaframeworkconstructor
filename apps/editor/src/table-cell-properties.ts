import type { AFDocument, Widget } from '@alabuga/framework/schema';
import { el, button, iconButton } from './ui';
import { textareaField, numberField, colorField, selectField } from './ui-fields';
import { editTemplateInfo, templateInfo } from './template-metadata';

export function tableCellProperties(
  container: HTMLElement,
  table: Extract<Widget, { type: 'table' }>,
  cell: string,
  doc: AFDocument,
  change: (edit: (d: AFDocument) => void) => boolean,
  back: () => void,
  range?: { row: number; column: number; bottom: number; right: number },
) {
  const [kind, r, c] = cell.split(':'),
    row = Number(r),
    column = Number(c);
  const header = kind === 'header';
  function target(t: typeof table) {
    if (!header) return t.rows[row];
    if (t.headerRows) return t.headerRows[row]?.[column];
    if (t.headerGroups && row === 0) return t.headerGroups[column];
    return t.columns[column];
  }
  const value = target(table);
  if (!value) return false;
  const key = header ? 'label' : table.columns[column]?.key;
  if (!key) return false;
  const host = el('form', 'property-form table-cell-form');
  host.addEventListener('submit', (event) => event.preventDefault());
  container.append(host);
  const getText = () =>
    header && !table.headerRows && row === (table.headerGroups ? 2 : 1) && table.units
      ? table.units[column]
      : String((value as Record<string, unknown>)[key] ?? '');
  const context = el('div', 'block-settings-context');
  context.append(
    el(
      'h2',
      'af-title inspector-heading block-settings-type',
      `Текст ${header ? 'заголовка' : 'ячейки'} ${row + 1}, ${column + 1}`,
    ),
  );
  context.append(iconButton('Настройки таблицы', back, 'table', 'af-btn af-btn--ghost af-btn--sm'));
  host.append(context);
  const edit = (write: (t: typeof table, d: AFDocument) => void) =>
    change((d) => {
      const t = d.pages.flatMap((s) => s.widgets).find((w) => w.id === table.id);
      if (t?.type === 'table') write(t, d);
    });
  textareaField(host, 'Текст ячейки', getText(), (text) =>
    edit((t) => {
      if (header && !t.headerRows && t.units && row === (t.headerGroups ? 2 : 1))
        t.units[column] = text;
      else {
        const entry = target(t);
        if (entry) (entry as Record<string, unknown>)[key] = text;
      }
    }),
  );
  const style = { ...templateInfo(doc)?.tableTextStyles?.[table.id]?.[cell] };
  const set = (name: keyof typeof style, value: unknown) => {
    if (value === undefined) delete style[name];
    else Object.assign(style, { [name]: value });
    edit((_t, d) => {
      const styles = (editTemplateInfo(d).tableTextStyles ??= {});
      (styles[table.id] ??= {})[cell] = { ...style };
    });
  };
  const group = el('fieldset', 'text-typography');
  if (header && range && range.right > range.column && range.row === range.bottom) {
    host.append(
      button(
        'Объединить ячейки',
        () => {
          if (
            edit((t) => {
              t.headerRows ??= [
                ...(t.headerGroups
                  ? [t.headerGroups.map((g) => ({ label: g.label, colSpan: g.span }))]
                  : []),
                t.columns.map((c) => ({ label: c.label })),
                ...(t.units ? [t.units.map((label) => ({ label }))] : []),
              ];
              const line = t.headerRows[range.row];
              const parts = line.slice(range.column, range.right + 1);
              if (parts.some((part) => (part.rowSpan ?? 1) > 1)) return;
              line.splice(range.column, parts.length, {
                label: parts
                  .map((p) => p.label)
                  .filter(Boolean)
                  .join(' '),
                colSpan: parts.reduce((sum, p) => sum + (p.colSpan ?? 1), 0),
              });
            })
          )
            back();
        },
        'af-btn af-btn--primary af-btn--sm',
      ),
    );
  } else if (header && range && range.bottom > range.row) {
    host.append(el('p', 'af-help', 'Для объединения заголовков выберите ячейки одной строки.'));
  } else if (
    header &&
    table.headerRows &&
    (table.headerRows[row]?.[column]?.colSpan ?? 1) > 1 &&
    (table.headerRows[row]?.[column]?.rowSpan ?? 1) === 1
  ) {
    host.append(
      button(
        'Разъединить ячейку',
        () => {
          if (
            edit((t) => {
              const entry = t.headerRows![row][column];
              t.headerRows![row].splice(
                column,
                1,
                ...Array.from({ length: entry.colSpan ?? 1 }, (_, i) => ({
                  label: i === 0 ? entry.label : '',
                })),
              );
            })
          )
            back();
        },
        'af-btn af-btn--ghost af-btn--sm',
      ),
    );
  }
  if (!header && range && (range.bottom > range.row || range.right > range.column)) {
    host.append(
      button(
        'Объединить ячейки',
        () => {
          const accepted = edit((t) => {
            const texts: string[] = [];
            for (let r = range.row; r <= range.bottom; r++)
              for (let c = range.column; c <= range.right; c++) {
                const key = t.columns[c].key;
                const value = String(t.rows[r][key] ?? '');
                if (value) texts.push(value);
                t.rows[r][key] = '';
              }
            t.rows[range.row][t.columns[range.column].key] = texts.join(String.fromCharCode(10));
            t.merges = (t.merges ?? []).filter(
              (m) =>
                m.row > range.bottom ||
                m.row + m.rowSpan - 1 < range.row ||
                m.column > range.right ||
                m.column + m.colSpan - 1 < range.column,
            );
            t.merges.push({
              row: range.row,
              column: range.column,
              rowSpan: range.bottom - range.row + 1,
              colSpan: range.right - range.column + 1,
            });
          });
          if (accepted) back();
        },
        'af-btn af-btn--primary af-btn--sm',
      ),
    );
  } else if (!header) {
    const merge = table.merges?.find((m) => m.row === row && m.column === column);
    if (merge)
      host.append(
        button(
          'Разъединить ячейку',
          () => {
            if (
              edit((t) => {
                t.merges = t.merges?.filter((m) => m.row !== row || m.column !== column);
              })
            )
              back();
          },
          'af-btn af-btn--ghost af-btn--sm',
        ),
      );
    else host.append(el('p', 'af-help', 'Shift + нажатие — выделить диапазон.'));
  }
  group.append(el('legend', '', 'Типографика'));
  host.append(group);
  const pair = el('div', 'settings-pair');
  group.append(pair);
  numberField(
    pair,
    'Размер текста ячейки, px',
    style.size,
    { min: 8, max: 160, step: 1 },
    (value) => set('size', value),
  );
  selectField(
    pair,
    'Начертание текста ячейки',
    style.face ?? '',
    { '': 'Из таблицы', regular: 'Обычный', bold: 'Полужирный', italic: 'Курсив' },
    (value) => set('face', value || undefined),
  );
  selectField(
    group,
    'Выравнивание текста ячейки',
    style.align ?? '',
    { '': 'Из таблицы', left: 'Слева', center: 'По центру', right: 'Справа', justify: 'По ширине' },
    (value) => set('align', value || undefined),
  );
  colorField(group, 'Цвет текста ячейки', style.color, '#111827', (value) =>
    set('color', value || undefined),
  );
  for (const [name, label] of [
    ['Размер текста ячейки, px', 'Размер, px'],
    ['Начертание текста ячейки', 'Начертание'],
    ['Выравнивание текста ячейки', 'Выравнивание'],
    ['Цвет текста ячейки', 'Цвет, HEX'],
  ]) {
    const control = host.querySelector(`[aria-label="${name}"]`);
    const caption = control?.closest('.af-field')?.querySelector('.af-label');
    if (caption) caption.textContent = label;
  }
  for (const control of host.querySelectorAll<HTMLButtonElement>(':scope > button'))
    control.classList.add('cell-selection-action');
  return true;
}
