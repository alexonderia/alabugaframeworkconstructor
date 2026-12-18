import { test, expect } from '@playwright/test';
import { standardGrid } from '@alabuga/framework/grid';
import { chooseOption } from './choose-option';
import { savedDocument } from './project-helper';
import { newGuide } from '../apps/editor/src/layout-guides';

for (const source of ['framework', 'custom'] as const) {
  for (const operation of ['move', 'resize'] as const) {
    test(`${source}: visibility preserves ${operation} targets and transient lines`, async ({
      page,
    }) => {
      await page.goto('/builder/');
      const guide = { ...newGuide('grid'), size: 100 };
      const doc = {
        schemaVersion: 6,
        kind: 'presentation',
        title: 'Guide visibility',
        templateInfo: {
          layoutGuides: {
            document: {
              source,
              preset: 'alabuga/standard@1.4.2',
              layers: source === 'custom' ? [guide] : [],
            },
            sections: {},
          },
        },
        pages: [
          {
            id: 'section',
            title: '',
            grid: standardGrid(),
            widgets: [
              {
                id: 'object',
                type: 'text',
                title: '',
                content: [{ type: 'paragraph', text: 'X' }],
                position: { col: 3, row: 3, width: 4, height: 3 },
              },
            ],
          },
        ],
      };
      await page.locator('.product-header input[type=file]').setInputFiles({
        name: 'guides.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(doc)),
      });
      await expect(page.locator('#project-name')).toHaveValue(doc.title);
      await page.getByRole('button', { name: 'Масштаб 100%', exact: true }).click();
      const box = page.locator('#canvas [data-widget-id=object]');
      await box.click({ position: { x: 10, y: 10 } });
      const results = [];
      for (const visible of [false, true]) {
        await page.locator('.block-controls summary').click();
        await page.locator('.block-controls input[type=checkbox]').setChecked(visible);
        await page.locator('.block-controls summary').click();
        await box.scrollIntoViewIfNeeded();
        const target = operation === 'move' ? box : box.locator('[data-resize-direction=e]');
        const b = (await target.boundingBox())!;
        const x = b.x + b.width / 2,
          y = b.y + b.height / 2;
        const scale = await box.evaluate((node) => {
          const panel = node.parentElement!;
          return panel.getBoundingClientRect().width / panel.offsetWidth;
        });
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 53 * scale, y + 59 * scale, { steps: 5 });
        const lines = await page.locator('.canvas-snap-line').evaluateAll((nodes) =>
          nodes.map((node) => ({
            axis: (node as HTMLElement).dataset.axis,
            left: (node as HTMLElement).style.left,
            top: (node as HTMLElement).style.top,
          })),
        );
        await page.mouse.up();
        const position = (await savedDocument(page)).pages[0].widgets[0].position;
        results.push({ position, lines });
        await page.locator('#undo').click();
        await expect
          .poll(async () => (await savedDocument(page)).pages[0].widgets[0].position)
          .toEqual({ col: 3, row: 3, width: 4, height: 3 });
      }
      expect(results[0]).toEqual(results[1]);
      expect(results[0].lines).toHaveLength(operation === 'move' ? 2 : 1);
      await page.reload();
      await expect(page.locator('#project-name')).toHaveValue(doc.title);
      expect((await savedDocument(page)).templateInfo.layoutGuides.document.source).toBe(source);
    });
  }
}

test('document guide controls save custom layers and preserve them across reload', async ({
  page,
}, info) => {
  await page.goto('/builder/');
  const doc = {
    schemaVersion: 6,
    kind: 'presentation',
    title: 'Guide settings',
    pages: [{ id: 'section', title: '', grid: standardGrid(), widgets: [] }],
  };
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'guides.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  await expect(page.locator('#project-name')).toHaveValue(doc.title);
  await page.locator('.project-menu summary').click();
  await page.locator('.document-settings-open').click();
  const settings = page
    .locator('#properties [data-guide-settings]')
    .filter({ has: page.getByLabel('Источник сетки', { exact: true }) });
  await expect(settings).toHaveJSProperty('open', true);
  await chooseOption(settings.getByLabel('Источник сетки', { exact: true }), 'custom');
  await settings.getByRole('combobox', { name: 'Источник сетки', exact: true }).press('Control+z');
  await expect(
    settings.getByRole('combobox', { name: 'Источник сетки', exact: true }),
  ).toContainText('Framework');
  await chooseOption(settings.getByLabel('Источник сетки', { exact: true }), 'custom');
  await settings.getByRole('button', { name: 'Добавить слой направляющих', exact: true }).click();
  await settings.getByLabel('Размер ячейки, px', { exact: true }).fill('16');
  await expect(settings.locator('.guide-layer-row')).toHaveCount(3);
  await expect(settings.locator('.guide-layer-editor')).toBeVisible();
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.layers[2].size)
    .toBe(16);
  await page.screenshot({ path: info.outputPath('compact-guides.png') });
  await expect(settings.locator('.guide-layer-row')).toHaveCount(3);
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.layoutGuides.document.source)
    .toBe('custom');
  await page.reload();
  await expect(page.locator('#project-name')).toHaveValue(doc.title);
  const layers = (await savedDocument(page)).templateInfo.layoutGuides.document.layers;
  expect(layers).toHaveLength(3);
  expect(layers[2]).toMatchObject({ type: 'grid', size: 16, snap: true, visible: true });
});
