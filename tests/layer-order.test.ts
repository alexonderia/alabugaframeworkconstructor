import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDocument, createWidget } from '../apps/editor/src/model';
import { documentLayers } from '../apps/editor/src/layer-tree';
import { reorderLayer } from '../apps/editor/src/layer-order';
import { editTemplateInfo } from '../apps/editor/src/template-metadata';

test('content reordering respects omitted dividers and carries names of nested list items', () => {
  const doc = emptyDocument('page');
  const widget = createWidget('text', doc, 0);
  assert.equal(widget.type, 'text');
  if (widget.type !== 'text') return;
  widget.id = 'copy';
  widget.content = [
    { type: 'divider', decorative: true },
    { type: 'heading', text: 'Heading' },
    { type: 'list', ordered: false, items: ['One', 'Two'] },
  ];
  doc.pages[0].widgets.push(widget);
  editTemplateInfo(doc).layerNames = {
    'field:copy:text:1': 'Title',
    'list:copy:2': 'Steps',
    'field:copy:list:2:0': 'First step',
  };
  const children = documentLayers(doc).children[0].children[0].children;
  const id = reorderLayer(doc, children[1], children[0], false);
  assert.equal(id, 'list:copy:1');
  assert.equal(widget.content[0].type, 'divider');
  assert.equal(widget.content[1].type, 'list');
  assert.deepEqual(editTemplateInfo(doc).layerNames, {
    'field:copy:text:2': 'Title',
    'list:copy:1': 'Steps',
    'field:copy:list:1:0': 'First step',
  });
});

test('moving widgets preserves geometry and rejects different parents', () => {
  const doc = emptyDocument('page');
  const first = createWidget('text', doc, 0);
  first.id = 'first';
  doc.pages[0].widgets.push(first);
  const second = createWidget('text', doc, 0);
  second.id = 'second';
  doc.pages[0].widgets.push(second);
  const geometry = structuredClone(doc.pages[0].widgets.map((widget) => widget.position));
  const nodes = documentLayers(doc).children[0].children;
  assert.equal(reorderLayer(doc, nodes[0], nodes[1], true), 'widget:first');
  assert.deepEqual(
    doc.pages[0].widgets.map((widget) => widget.id),
    ['second', 'first'],
  );
  assert.deepEqual(
    doc.pages[0].widgets.map((widget) => widget.position),
    [...geometry].reverse(),
  );
  assert.equal(reorderLayer(doc, nodes[0], documentLayers(doc).children[0], false), undefined);
});
