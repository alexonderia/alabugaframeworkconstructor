import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checked, createWidget, emptyDocument, EditorModel } from '../apps/editor/src/model';
import { documentContent } from '../apps/editor/src/document-content';
import { sectionThemeCSS } from '../apps/editor/src/section-theme';
import { editTemplateInfo } from '../apps/editor/src/template-metadata';
import { duplicateSection } from '../apps/editor/src/sections';

function fixture() {
  const doc = emptyDocument();
  const widget = createWidget('text', doc, 0);
  if (widget.type !== 'text') throw new Error();
  delete widget.style;
  delete widget.surface;
  doc.pages[0].widgets.push(widget);
  editTemplateInfo(doc).sectionStyles = {
    [doc.pages[0].id]: {
      background: '#112233',
      body: 22,
      heading: 48,
      padding: 'spacious',
      surface: 'card',
    },
  };
  return { doc, widget };
}

test('theme defaults survive saving and copying; undo restores the previous theme', () => {
  const { doc } = fixture();
  assert.deepEqual(
    checked(JSON.parse(JSON.stringify(doc))).templateInfo?.sectionStyles,
    doc.templateInfo?.sectionStyles,
  );
  const model = new EditorModel(doc);
  model.change((d) => {
    editTemplateInfo(d).sectionStyles![d.pages[0].id].body = 30;
  });
  model.undo();
  assert.equal(model.document.templateInfo?.sectionStyles?.[doc.pages[0].id].body, 22);
  duplicateSection(doc, 0);
  assert.deepEqual(
    doc.templateInfo?.sectionStyles?.[doc.pages[1].id],
    doc.templateInfo?.sectionStyles?.[doc.pages[0].id],
  );
});

test('rendering inherits section defaults without mutating saved block settings', () => {
  const { doc, widget } = fixture();
  const before = structuredClone(doc);
  const effective = documentContent(doc).pages[0].widgets[0];
  assert.equal(effective.surface, 'card');
  assert.equal(effective.style?.padding, 'spacious');
  assert.deepEqual(doc, before);
  assert.match(sectionThemeCSS(doc), /font-size:22px/);
  editTemplateInfo(doc).sectionStyles![doc.pages[0].id].face = 'bold';
  assert.match(sectionThemeCSS(doc), /font-weight:700/);
  widget.textStyle = { size: 24, color: '#ffffff', face: 'regular' };
  assert.doesNotMatch(sectionThemeCSS(doc), /font-weight:700/);
  widget.style = { padding: 'compact' };
  assert.equal(documentContent(doc).pages[0].widgets[0].style?.padding, 'compact');
  assert.doesNotMatch(sectionThemeCSS(doc), /font-size:22px/);
  assert.equal(documentContent(doc).pages[0].widgets[0].type, 'text');
});

test('unsafe palette values and invalid typography are rejected on import', () => {
  const { doc } = fixture();
  const style = editTemplateInfo(doc).sectionStyles![doc.pages[0].id];
  style.background = '</style><script>alert(1)</script>';
  assert.throws(() => checked(doc));
  style.background = '#ffffff';
  style.body = -20;
  assert.throws(() => checked(doc));
});
