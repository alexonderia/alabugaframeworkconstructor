import { test, expect } from '@playwright/test';
import { standardGrid } from '@alabuga/framework/grid';
import { savedDocument } from './project-helper';
import { chooseOption } from './choose-option';

test('section and block settings apply live and use project history', async ({ page }, info) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'live.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        schemaVersion: 6,
        kind: 'page',
        title: 'Live settings',
        pages: [
          {
            id: 'live',
            title: 'Секция',
            grid: standardGrid(),
            widgets: [
              {
                id: 'text-live',
                type: 'text',
                title: 'Текст',
                position: { col: 1, row: 1, width: 4, height: 3 },
                content: [{ type: 'paragraph', text: 'Текст блока', dropCap: false }],
              },
            ],
          },
        ],
      }),
    ),
  });
  await expect(page.locator('#project-name')).toHaveValue('Live settings');
  await page.locator('#page-settings-open').click();
  const inspector = page.locator('#inspector');
  const width = (await inspector.boundingBox())!.width;
  const title = inspector.getByLabel('Заголовок секции', { exact: true });
  await title.fill('Новая секция');
  await title.press('Control+z');
  await expect.poll(async () => (await savedDocument(page)).pages[0].title).toBe('Секция');
  await inspector.locator('.advanced-grid > summary').click();
  const columns = inspector.locator('#columns');
  await columns.fill('20');
  await expect.poll(async () => (await savedDocument(page)).pages[0].grid.columns).toBe(20);
  await columns.press('Control+z');
  await expect.poll(async () => (await savedDocument(page)).pages[0].grid.columns).toBe(24);
  const grid = inspector.getByRole('group', { name: 'Слои и сетка', exact: true });
  await chooseOption(grid.getByLabel('Источник сетки', { exact: true }), 'custom');
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.source)
    .toBe('custom');
  await grid.locator('.guide-layer-open').first().click();
  const editor = inspector.locator('.guide-layer-editor:popover-open');
  expect((await editor.boundingBox())!.width).toBeCloseTo(width, 0);
  const size = editor.getByLabel('Ширина, px', { exact: true });
  await expect
    .poll(async () => {
      const boxes = await Promise.all([
        size.boundingBox(),
        editor.getByLabel('Смещение, px', { exact: true }).boundingBox(),
        editor.getByRole('combobox', { name: 'Выравнивание', exact: true }).boundingBox(),
      ]);
      const tops = boxes.map((box) => box!.y);
      return Math.max(...tops) - Math.min(...tops);
    })
    .toBeLessThan(1);
  await size.fill('80');
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.layers[0].size)
    .toBe(80);
  await page.screenshot({ path: info.outputPath('live-layer.png') });
  await size.press('Control+z');
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.layers[0].size)
    .toBe(64);
  await expect(page.locator('#redo')).toBeEnabled();
  await page.keyboard.press('Control+Shift+z');
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.layers[0].size)
    .toBe(80);
  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.layers[0].size)
    .toBe(64);
  await grid.locator('.guide-layer-open').first().click();
  await editor.getByLabel('Ширина, px', { exact: true }).fill('96');
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.layers[0].size)
    .toBe(96);
  await page.locator('#undo').click();
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.layers[0].size)
    .toBe(64);
  await expect(grid.locator('.guide-layer-menu')).toHaveCount(0);
  await grid.getByRole('button', { name: 'Удалить слой Колонки', exact: true }).click();
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.layers.length)
    .toBe(1);
  await page.locator('#undo').click();
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.layers.length)
    .toBe(2);
  await page.locator('#canvas [data-widget-id=text-live]').press('Enter');
  expect((await inspector.boundingBox())!.width).toBeCloseTo(width, 0);
  const column = inspector.getByLabel('Колонка', { exact: true });
  await column.fill('3');
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].position.col)
    .toBe(3);
  await column.press('Control+z');
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].position.col)
    .toBe(1);
  await page.screenshot({ path: info.outputPath('live-settings.png') });
});

test('slide grid applies live and undo cancels its delayed updates', async ({ page }) => {
  await page.goto('/builder/');
  await page
    .locator('.product-header input[type=file]')
    .setInputFiles({
      name: 'slide-live.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          schemaVersion: 6,
          kind: 'presentation',
          title: 'Slide live',
          pages: [{ id: 'slide-live', title: '', grid: standardGrid(), widgets: [] }],
        }),
      ),
    });
  await expect(page.locator('#project-name')).toHaveValue('Slide live');
  await page.locator('.block-controls summary').click();
  await page.getByRole('button', { name: 'Настроить сетку раздела', exact: true }).click();
  const columns = page.locator('.slide-grid').getByLabel('Колонки', { exact: true });
  await columns.fill('20');
  await expect.poll(async () => (await savedDocument(page)).pages[0].grid.columns).toBe(20);
  await columns.press('Control+z');
  await expect.poll(async () => (await savedDocument(page)).pages[0].grid.columns).toBe(24);
  await expect(page.locator('#redo')).toBeEnabled();
});
