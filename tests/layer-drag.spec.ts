import { test, expect } from '@playwright/test';
import { savedDocument } from './project-helper';
import { emptyDocument, createWidget } from '../apps/editor/src/model';

test('drag blocks and sections, undo and restore the saved order', async ({ page }) => {
  const doc = emptyDocument('page');
  doc.pages[0].id = 'first-section';
  for (const id of ['first', 'second']) {
    const widget = createWidget('text', doc, 0);
    widget.id = id;
    doc.pages[0].widgets.push(widget);
  }
  const second = structuredClone(emptyDocument('page').pages[0]);
  second.id = 'second-section';
  doc.pages.push(second);
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'drag.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  const row = (id: string) => page.locator(`[data-layer-node="${id}"] > .layer-tree-row`);
  await row('widget:second').dragTo(row('widget:first'), { targetPosition: { x: 40, y: 2 } });
  await expect
    .poll(async () =>
      (await savedDocument(page)).pages[0].widgets.map((widget: { id: string }) => widget.id),
    )
    .toEqual(['second', 'first']);
  await expect
    .poll(() =>
      page
        .locator('#canvas [data-widget-id]')
        .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.widgetId)),
    )
    .toEqual(['second', 'first']);
  await page.locator('#undo').click();
  await expect
    .poll(async () =>
      (await savedDocument(page)).pages[0].widgets.map((widget: { id: string }) => widget.id),
    )
    .toEqual(['first', 'second']);
  await row('widget:first').focus();
  await row('widget:first').locator('..').press('Alt+ArrowDown');
  await expect
    .poll(async () =>
      (await savedDocument(page)).pages[0].widgets.map((widget: { id: string }) => widget.id),
    )
    .toEqual(['second', 'first']);
  await row('section:second-section').dragTo(row('section:first-section'), {
    targetPosition: { x: 40, y: 2 },
  });
  await expect
    .poll(async () =>
      (await savedDocument(page)).pages.map((section: { id: string }) => section.id),
    )
    .toEqual(['second-section', 'first-section']);
  await page.reload();
  await expect
    .poll(async () =>
      (await savedDocument(page)).pages[1].widgets.map((widget: { id: string }) => widget.id),
    )
    .toEqual(['second', 'first']);
  await expect(page.locator('.outline-select').first()).toHaveAttribute('data-outline-index', '0');
});

test('drag nested text fragments and keep structural names on their content', async ({ page }) => {
  const doc = emptyDocument('page');
  const widget = createWidget('text', doc, 0);
  if (widget.type !== 'text') throw new Error('Expected a text widget');
  widget.id = 'copy';
  widget.content = [
    { type: 'heading', text: 'Heading' },
    { type: 'paragraph', text: 'Description', dropCap: false },
  ];
  doc.pages[0].widgets.push(widget);
  const document = {
    ...doc,
    templateInfo: {
      ...doc.templateInfo,
      layerNames: { 'field:copy:text:1': 'Custom description' },
    },
  };
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'nested.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(document)),
  });
  await page.locator('[data-layer-id="copy"] > .layer-tree-row > .layer-disclosure').click();
  const row = (id: string) => page.locator(`[data-layer-node="${id}"] > .layer-tree-row`);
  await row('field:copy:text:1').dragTo(row('field:copy:text:0'), {
    targetPosition: { x: 40, y: 2 },
  });
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].content[0].text)
    .toBe('Description');
  await expect(page.locator('[data-layer-node="field:copy:text:0"]')).toHaveAttribute(
    'aria-label',
    'Custom description',
  );
  await expect(
    page.locator('#canvas [data-widget-id="copy"] .af-prose > :first-child'),
  ).toContainText('Description');
  await page.locator('#undo').click();
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].content[0].text)
    .toBe('Heading');
});
