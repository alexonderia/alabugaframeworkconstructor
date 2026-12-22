import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDocument, createWidget, EditorModel } from '../apps/editor/src/model';
import { checked } from '../apps/editor/src/document-validation';
import { brandFontsCSS, setWidgetFont } from '../apps/editor/src/brand-fonts';
import { fontIds, isBrandFont } from '../apps/editor/src/font-catalog';
import { templateInfo } from '../apps/editor/src/template-metadata';
import { duplicateSection } from '../apps/editor/src/sections';
import { copyWidget, pasteWidget } from '../apps/editor/src/widget-clipboard';

test('bundled Alabuga and Google fonts persist, copy and undo; unused families stay out of CSS', () => {
  const doc = emptyDocument('page');
  const widget = createWidget('text', doc, 0);
  doc.pages[0].widgets = [widget];
  for (const id of fontIds) {
    setWidgetFont(doc, widget.id, id);
    const parsed = checked(JSON.parse(JSON.stringify(doc)));
    assert.equal(templateInfo(parsed)?.fontVariants?.[widget.id], id);
    const css = brandFontsCSS(parsed);
    assert.equal((css.match(/@font-face\{/g) ?? []).length, isBrandFont(id) ? 1 : 16);
    if (isBrandFont(id)) assert.match(css, /data:font\/woff2;base64,/);
    else {
      assert.match(css, /SIL OPEN FONT LICENSE/);
      assert.match(css, /unicode-range:U\+/);
    }
    duplicateSection(parsed, 0);
    assert.equal(templateInfo(parsed)?.fontVariants?.[parsed.pages[1].widgets[0].id], id);
    const pasted = pasteWidget(parsed, 1, copyWidget(parsed, 0, widget.id)!)!;
    assert.equal(templateInfo(pasted.document)?.fontVariants?.[pasted.id], id);
  }
  const model = new EditorModel(doc);
  model.change((d) => setWidgetFont(d, widget.id, 'arial'));
  assert.equal(templateInfo(model.document)?.fontVariants?.[widget.id], undefined);
  assert.equal(brandFontsCSS(model.document).trim(), '');
  model.undo();
  assert.equal(templateInfo(model.document)?.fontVariants?.[widget.id], fontIds.at(-1));
  const bad = structuredClone(doc);
  (templateInfo(bad)!.fontVariants as Record<string, string>)[widget.id] = 'unknown';
  assert.throws(() => checked(bad));
});
