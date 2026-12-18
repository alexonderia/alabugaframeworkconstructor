import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDocument, createWidget } from '../apps/editor/src/model';
import { documentLayers, filterLayers } from '../apps/editor/src/layer-tree';

test('layer search retains semantic ancestors and identities survive renaming', () => {
  const doc = emptyDocument('page');
  const cards = createWidget('cards', doc, 0);
  if (cards.type !== 'cards') throw new Error();
  cards.title = '';
  cards.items = [
    { title: 'Команда', text: 'Редкая фраза' },
    { title: 'Другая', text: 'Соседняя карточка' },
  ];
  doc.pages[0].widgets.push(cards);
  const snapshot = structuredClone(doc);
  const tree = documentLayers(doc);
  const filtered = filterLayers([tree], 'РЕДКАЯ ФРАЗА');
  assert.equal(
    filtered[0].children[0].children[0].children[0].children[0].description,
    'Редкая фраза',
  );
  assert.equal(filtered[0].children[0].children[0].children.length, 1);
  assert.deepEqual(filterLayers([tree], 'отсутствует'), []);
  assert.deepEqual(doc, snapshot);
  cards.items[0].title = 'Новое имя';
  assert.equal(
    documentLayers(doc).children[0].children[0].children[0].id,
    tree.children[0].children[0].children[0].id,
  );
});

test('merged table descendants map only to visible anchors without inventing hidden cells', () => {
  const doc = emptyDocument('presentation');
  const table = createWidget('table', doc, 0);
  if (table.type !== 'table') throw new Error();
  table.title = '';
  table.columns = [
    { key: 'a', label: 'A' },
    { key: 'b', label: 'B' },
  ];
  table.rows = [
    { a: 'Объединение', b: '' },
    { a: 'Низ', b: 'Право' },
  ];
  table.merges = [{ row: 0, column: 0, rowSpan: 1, colSpan: 2 }];
  doc.pages[0].widgets.push(table);
  const children = documentLayers(doc).children[0].children[0].children;
  assert.equal(children[1].label, 'Строка 1');
  assert.equal(children[1].children.length, 1);
  assert.equal(children[2].children[1].selector, '[data-table-cell="body:1:1"] .inline-editable');
});
