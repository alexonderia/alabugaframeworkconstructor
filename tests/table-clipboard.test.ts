import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTableClipboard, writeTableClipboard } from '../apps/editor/src/table-clipboard';

test('spreadsheet clipboard preserves quoted cells, empty columns and multiline values', () => {
  assert.deepEqual(readTableClipboard('"a\tb"\t\r\n"line 1\nline 2"\t"a""b"\r\n'), [
    ['a\tb', ''],
    ['line 1\nline 2', 'a"b'],
  ]);
  assert.deepEqual(readTableClipboard('a\t\n\t'), [
    ['a', ''],
    ['', ''],
  ]);
  assert.equal(readTableClipboard('"unfinished'), undefined);
  const values = [
    ['Текст', 'a\tb', ''],
    ['Перенос\nстроки', '"Цитата"', '123'],
  ];
  assert.deepEqual(readTableClipboard(writeTableClipboard(values)), values);
});
