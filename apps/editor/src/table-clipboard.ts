/** Excel/Sheets TSV can quote values containing tabs, line breaks and quotes. */
export function readTableClipboard(text: string): string[][] | undefined {
  const rows: string[][] = [];
  let row: string[] = [],
    value = '',
    quoted = false;
  const input = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '"') {
      if (quoted && input[i + 1] === '"') {
        value += '"';
        i++;
      } else if (quoted || !value) quoted = !quoted;
      else value += ch;
    } else if (!quoted && ch === '\t') {
      row.push(value);
      value = '';
    } else if (!quoted && ch === '\n') {
      row.push(value);
      rows.push(row);
      row = [];
      value = '';
    } else value += ch;
  }
  if (quoted) return undefined;
  if (value || row.length || !input.endsWith('\n')) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

export function writeTableClipboard(rows: string[][]): string {
  return rows
    .map((row) =>
      row
        .map((value) => (/[\t\n\r"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value))
        .join('\t'),
    )
    .join('\n');
}
