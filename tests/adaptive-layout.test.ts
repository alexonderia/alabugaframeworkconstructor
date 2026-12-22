import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDocument, createWidget } from '../apps/editor/src/model';
import { checked } from '../apps/editor/src/document-validation';
import { saveAdaptive, adaptiveLayoutCSS } from '../apps/editor/src/adaptive-layout';
import { templateInfo } from '../apps/editor/src/template-metadata';
import { duplicateSection } from '../apps/editor/src/sections';

test('adaptive layout survives project validation and section duplication with remapped widget IDs', () => {
  const doc = emptyDocument('page');
  const widget = createWidget('image', doc, 0);
  doc.pages[0].widgets = [widget];
  const desktop = structuredClone(widget.position);
  const rect = { x: 12, y: 24, width: 180, height: 160 };
  const frame = { width: 350, height: 300, widgets: { [widget.id]: rect } };
  saveAdaptive(doc, doc.pages[0].id, 'mobile', frame, widget.id, rect);
  const parsed = checked(JSON.parse(JSON.stringify(doc)));
  assert.deepEqual(templateInfo(parsed)?.adaptiveLayouts, templateInfo(doc)?.adaptiveLayouts);
  assert.deepEqual(parsed.pages[0].widgets[0].position, desktop);
  duplicateSection(parsed, 0);
  const copy = parsed.pages[1];
  assert.deepEqual(templateInfo(parsed)?.adaptiveLayouts?.[copy.id]?.mobile?.widgets, {
    [copy.widgets[0].id]: rect,
  });
  assert.doesNotThrow(() => checked(parsed));
  const css = adaptiveLayoutCSS(parsed, '[data-surface="test"]');
  assert.match(css, /@container af-page-viewport \(max-width:639px\)/);
  assert.match(css, /\[data-surface="test"\] \[data-section-id=/);
  assert.match(css, /position:absolute!important/);
  assert.doesNotMatch(css, /NaN|undefined|Infinity/);
});

test('malformed adaptive coordinates are rejected on import', () => {
  const doc = emptyDocument('page');
  const invalid = {
    ...doc,
    templateInfo: {
      adaptiveLayouts: {
        [doc.pages[0].id]: {
          mobile: {
            width: 350,
            height: 400,
            widgets: { bad: { x: -1, y: 0, width: 100, height: 100 } },
          },
        },
      },
    },
  };
  assert.throws(() => checked(invalid), /Некорректные сведения/);
  invalid.templateInfo.adaptiveLayouts[doc.pages[0].id].mobile.widgets.bad.x = 0;
  invalid.templateInfo.adaptiveLayouts[doc.pages[0].id].mobile.width = Infinity;
  assert.throws(() => checked(invalid), /Некорректные сведения/);
});
