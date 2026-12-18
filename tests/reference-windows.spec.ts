import { test, expect } from '@playwright/test';
import { standardGrid } from '@alabuga/framework/grid';
import { chooseOption } from './choose-option';
import { savedDocument } from './project-helper';

test('document, section, grid and layer windows apply and cancel their drafts', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'reference.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        schemaVersion: 6,
        kind: 'page',
        title: 'Новый сайт',
        pages: [
          {
            id: 'reference-section',
            title: 'Начните с главного',
            grid: standardGrid(),
            appearance: {
              theme: 'light',
              spacing: 'normal',
              width: 'wide',
              layout: 'flow',
              decoration: 'none',
              focal: 'center',
              shade: 'strong',
            },
            widgets: [],
          },
        ],
      }),
    ),
  });
  await expect(page.locator('#project-name')).toHaveValue('Новый сайт');
  await page.locator('.project-menu summary').click();
  await page.locator('.document-settings-open').click();
  const inspector = page.locator('#inspector');
  await expect(inspector).toHaveAttribute('aria-modal', 'true');
  await expect(page.locator('#inspector-title')).toHaveText('Документ');
  await expect(
    inspector.locator('#properties .guide-disclosure-trigger .af-icon--expand'),
  ).toHaveCount(1);
  expect(
    await inspector
      .locator('#properties .guide-disclosure-trigger')
      .evaluate((node) => getComputedStyle(node, '::after').content),
  ).toBe('none');
  const visibility = inspector.locator('#properties .guide-layer-visibility').first();
  await expect(visibility).toHaveText('');
  await visibility.click();
  await expect(visibility).toHaveAttribute('aria-pressed', 'false');
  await visibility.press('Control+z');
  await expect(visibility).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 800, height: 500 });
  await expect
    .poll(async () =>
      inspector.evaluate((node) => {
        const b = node.getBoundingClientRect();
        return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
      }),
    )
    .toBe(true);
  await page.setViewportSize({ width: 1600, height: 1100 });
  await inspector.screenshot({ path: info.outputPath('document.png') });
  await page.keyboard.press('Escape');
  await expect(inspector).toBeHidden();
  await page.locator('#page-settings-open').click();
  await expect(page.locator('#inspector-title')).toHaveText('Секция сайта');
  await inspector.locator('.advanced-grid > summary').click();
  const longPanel = await page.addStyleTag({
    content: `#builder > #inspector[data-inspector-view='section']{position:absolute;top:12px;right:16px;width:var(--constructor-settings-width);height:auto;max-height:none;z-index:99} #inspector[data-inspector-view='section'] .inspector-body{overflow:visible;height:auto;max-height:none;flex:none}`,
  });
  await inspector.screenshot({ path: info.outputPath('section.png') });
  await longPanel.evaluate((node) => (node as Element).remove());
  const grid = inspector.getByRole('group', { name: 'Слои и сетка', exact: true });
  await expect(grid).toBeVisible();
  await expect(inspector.locator('.section-grid-window')).toHaveCount(0);
  await expect(inspector.locator('.guide-disclosure-trigger .af-icon--expand').first()).toHaveCount(
    1,
  );
  await grid.getByLabel('Своя сетка для этой секции', { exact: true }).check();
  await grid.screenshot({ path: info.outputPath('grid.png') });
  await chooseOption(grid.getByLabel('Источник сетки', { exact: true }), 'custom');
  await grid.getByRole('button', { name: 'Добавить слой направляющих', exact: true }).click();
  const layer = inspector.locator('.guide-layer-editor:popover-open');
  await expect(layer).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 600 });
  await expect
    .poll(async () =>
      layer.evaluate((node) => {
        const b = node.getBoundingClientRect();
        return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
      }),
    )
    .toBe(true);
  await page.setViewportSize({ width: 1600, height: 1100 });
  await chooseOption(layer.getByLabel('Тип направляющих', { exact: true }), 'columns');
  await layer.getByLabel('Ширина, px', { exact: true }).fill('60');
  await layer.screenshot({ path: info.outputPath('layer.png') });
  await layer.getByLabel('Закрыть параметры слоя', { exact: true }).click();
  await expect(grid.locator('.guide-layer-row')).toHaveCount(3);
  await grid.getByRole('button', { name: 'Добавить слой направляющих', exact: true }).click();
  await layer.getByLabel('Размер ячейки, px', { exact: true }).fill('16');
  await expect(grid.locator('.guide-layer-row')).toHaveCount(4);
  await expect
    .poll(
      async () =>
        (await savedDocument(page)).templateInfo?.layoutGuides?.sections?.[
          'reference-section'
        ]?.layers?.at(-1)?.size,
    )
    .toBe(16);
});
