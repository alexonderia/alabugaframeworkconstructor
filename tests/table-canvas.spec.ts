import { test, expect, type Page } from '@playwright/test';
import { emptyDocument, createWidget } from '../apps/editor/src/model';

test('Shift selection merges a rectangle and supports splitting and undo', async ({ page }) => {
  const box = await openTable(page);
  await box.locator('[data-table-cell="body:0:0"]').click();
  await box.locator('[data-table-cell="body:1:1"]').click({ modifiers: ['Shift'] });
  await expect(box.locator('[data-cell-selected]')).toHaveCount(4);
  await page.getByRole('button', { name: 'Объединить ячейки', exact: true }).click();
  const merged = box.locator('[data-table-cell="body:0:0"]');
  await expect(merged).toHaveAttribute('rowspan', '2');
  await expect(merged).toHaveAttribute('colspan', '2');
  await merged.click();
  await page.getByRole('button', { name: 'Разъединить ячейку', exact: true }).click();
  await expect(box.locator('[data-table-cell="body:1:1"]')).toHaveCount(1);
  await page.locator('#undo').click();
  await expect(box.locator('[data-table-cell="body:0:0"]')).toHaveAttribute('rowspan', '2');
});

async function openTable(page: Page, merged = false) {
  const doc = emptyDocument('presentation');
  const table = createWidget('table', doc, 0);
  if (table.type !== 'table') throw new Error('Expected table');
  table.id = 'canvas-table';
  table.title = '';
  table.position = { col: 1, row: 1, width: 20, height: 8 };
  table.columns = ['a', 'b', 'c'].map((key) => ({ key, label: key.toUpperCase() }));
  table.rows = [
    { a: 'A1', b: 'B1', c: 'C1' },
    { a: 'A2', b: 'B2', c: 'C2' },
    { a: 'A3', b: 'B3', c: 'C3' },
  ];
  table.pageSize = 10;
  if (merged) table.merges = [{ row: 0, column: 0, rowSpan: 2, colSpan: 2 }];
  doc.pages[0].widgets = [table];
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'table.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  const box = page.locator('#canvas [data-widget-id="canvas-table"]');
  await expect(box).toBeVisible();
  await box.click({ position: { x: 5, y: 5 } });
  return box;
}

test('table headers and merged body cells edit on canvas and survive reload', async ({ page }) => {
  const box = await openTable(page, true);
  const header = box.locator('[data-table-cell="header:0:2"] .inline-editable');
  await header.dblclick();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText('Новый заголовок');
  await page.keyboard.press('Escape');
  const cell = box.locator('[data-table-cell="body:0:2"] .inline-editable');
  await cell.click();
  await page.keyboard.press('F2');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText('После объединения');
  await page.keyboard.press('Escape');
  await expect(cell).toHaveText('После объединения');
  await expect(box.locator('[data-table-cell="body:0:0"]')).toContainText('A1');
  await expect(page.locator('#save-state')).toHaveText('Сохранено');
  await page.reload();
  await expect(page.locator('[data-table-cell="body:0:2"]')).toContainText('После объединения');
  await expect(page.locator('[data-table-cell="header:0:2"]')).toContainText('Новый заголовок');
});

test('range paste and clear are atomic history operations and never move the table', async ({
  page,
}) => {
  const box = await openTable(page);
  const cell = box.locator('[data-table-cell="body:0:0"] .inline-editable');
  const before = await box.evaluate((node) => (node as HTMLElement).style.gridArea);
  await cell.click();
  await cell.evaluate((node) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'X\tY\nZ\tW');
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    node.dispatchEvent(event);
  });
  await expect(box.locator('[data-table-cell="body:1:1"]')).toContainText('W');
  await page.locator('#undo').click();
  await expect(box.locator('[data-table-cell="body:0:0"]')).toContainText('A1');
  await expect(box.locator('[data-table-cell="body:1:1"]')).toContainText('B2');
  await box.locator('[data-table-cell="body:0:0"] .inline-editable').click();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(box.locator('[data-cell-selected]')).toHaveCount(2);
  await page.keyboard.press('Delete');
  await expect(box.locator('[data-table-cell="body:0:0"] .inline-editable')).toHaveText('');
  await expect(box.locator('[data-table-cell="body:0:1"] .inline-editable')).toHaveText('');
  await expect(box).toBeVisible();
  await page.locator('#undo').click();
  await expect(box.locator('[data-table-cell="body:0:0"]')).toContainText('A1');
  expect(await box.evaluate((node) => (node as HTMLElement).style.gridArea)).toEqual(before);
});

test('Tab navigates cells and oversized paste leaves all data intact', async ({ page }) => {
  const box = await openTable(page);
  await box.locator('[data-table-cell="body:0:0"] .inline-editable').click();
  await page.keyboard.press('Tab');
  await expect(box.locator('[data-table-cell="body:0:1"] .inline-editable')).toBeFocused();
  const last = box.locator('[data-table-cell="body:2:2"] .inline-editable');
  await last.click();
  await last.evaluate((node) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'X\tY');
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    node.dispatchEvent(event);
  });
  await expect(last).toHaveText('C3');
  await expect(page.locator('#status')).toContainText('Вставка отменена');
});

test('layers expose the background and editable children of the selected block', async ({
  page,
}, info) => {
  const box = await openTable(page);
  const layers = page.locator('.object-layers');
  await layers
    .getByRole('treeitem', { name: 'Фон слайда', exact: true })
    .locator(':scope > .layer-tree-row')
    .click();
  await expect(page.locator('#inspector')).toHaveAttribute('data-inspector-view', 'section');
  await expect(page.locator('[data-setting="slide-background"]')).toHaveAttribute('open');
  await layers.locator('[data-layer-id="canvas-table"] > .layer-tree-row').click();
  await expect(box).toHaveClass(/is-selected/);
  await expect(layers.locator('[data-layer-id="canvas-table"]')).toHaveAttribute(
    'aria-current',
    'true',
  );
  await layers
    .locator('[data-layer-id="canvas-table"] > .layer-tree-row .layer-disclosure')
    .click();
  await layers
    .locator('[data-layer-node="row:canvas-table:0"] > .layer-tree-row .layer-disclosure')
    .click();
  await layers
    .getByRole('treeitem', { name: 'Ячейка 1, 2', exact: true })
    .locator(':scope > .layer-tree-row')
    .click();
  const field = box.locator('[data-table-cell="body:0:1"] .inline-editable');
  await expect(field).toHaveAttribute('contenteditable', 'plaintext-only');
  await expect(field).toBeFocused();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText('Из слоёв');
  await page.keyboard.press('Escape');
  await expect(field).toHaveText('Из слоёв');
  await page.screenshot({ path: info.outputPath('table-and-layers.png') });
});

test('correcting invalid geometry allows opening the cell text settings', async ({ page }) => {
  await openTable(page);
  const layers = page.locator('.object-layers');
  await layers.locator('[data-layer-id="canvas-table"] > .layer-tree-row').click();
  const properties = page.locator('#properties');
  const geometry = properties.locator('[data-setting="geometry"]');
  if (!(await geometry.evaluate((node) => (node as HTMLDetailsElement).open)))
    await geometry.locator(':scope > summary').click();
  const width = properties.getByRole('spinbutton', { name: 'Ширина', exact: true });
  await width.fill('');
  await expect(width).toHaveAttribute('aria-invalid', 'true');
  const content = properties.locator('[data-setting="content"]');
  if (!(await content.evaluate((node) => (node as HTMLDetailsElement).open)))
    await content.locator(':scope > summary').click();
  await width.fill('20');
  await page.locator('#canvas [data-table-cell="header:0:0"]').click();
  await properties
    .getByRole('textbox', { name: 'Текст ячейки', exact: true })
    .fill('Независимая правка');
  await expect(page.locator('#canvas [data-table-cell="header:0:0"]')).toContainText(
    'Независимая правка',
  );
  await expect(page.locator('#save-state')).toHaveText('Сохранено');
});

test('values outside presets remain visible and successive cell edits have separate undo steps', async ({
  page,
}) => {
  const box = await openTable(page);
  expect(
    await page.evaluate(async () => {
      const { selectField } = await import('/apps/editor/src/ui-fields.ts' as string);
      const host = document.createElement('div');
      const control = selectField(
        host,
        'Сохранённое значение',
        'custom',
        { preset: 'Пресет' },
        () => {},
      );
      return { value: control.value, label: control.selectedOptions[0]?.textContent };
    }),
  ).toEqual({ value: 'custom', label: 'custom' });
  for (const value of ['Первая правка', 'Вторая правка']) {
    const field = box.locator('[data-table-cell="body:0:0"] .inline-editable');
    await field.dblclick();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText(value);
    await page.keyboard.press('Escape');
    await expect(box.locator('[data-table-cell="body:0:0"]')).toContainText(value);
  }
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(box.locator('[data-table-cell="body:0:0"]')).toContainText('Первая правка');
  await page.locator('#undo').click();
  await expect(box.locator('[data-table-cell="body:0:0"]')).toContainText('A1');
});
