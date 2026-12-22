import { test, expect } from '@playwright/test';
import { openEditor } from './open-editor';

test('desktop sidebars dock to the viewport and coordinate fields stay paired', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  const widget = page.locator('#canvas .af-widget--text').first();
  await widget.focus();
  await widget.press('Enter');
  const inspector = page.locator('#inspector');
  await expect(inspector).toBeVisible();
  await expect
    .poll(() => inspector.evaluate((node) => Math.round(node.getBoundingClientRect().width)))
    .toBe(280);
  const layers = await page.locator('.editor-outline').boundingBox();
  const panel = await inspector.boundingBox();
  const header = await page.locator('.editor-header').boundingBox();
  expect(layers!.x).toBe(0);
  expect(layers!.width).toBe(224);
  expect(panel!.x + panel!.width).toBe(1440);
  expect(panel!.y).toBeCloseTo(header!.height, 0);
  expect(panel!.y + panel!.height).toBeCloseTo(900, 0);
  const coordinates = inspector.locator('.property-coordinate-row').first().locator('input');
  await expect(coordinates).toHaveCount(2);
  const first = await coordinates.nth(0).boundingBox();
  const second = await coordinates.nth(1).boundingBox();
  expect(first!.y).toBeCloseTo(second!.y, 0);
  expect(first!.x + first!.width).toBeLessThan(second!.x);
  await expect(coordinates.first()).toHaveClass(/af-input--sm/);
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const dock = await page.locator('.component-dock').boundingBox();
  expect(dock!.x + dock!.width / 2).toBeCloseTo((224 + 1160) / 2, 0);
});

test('file utilities stay reachable when switching between desktop and mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  const menu = page.locator('.project-menu');
  for (const width of [1440, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await menu.locator(':scope > summary').click();
    await expect(menu.locator('#save')).toBeVisible();
    await expect(menu.locator('.quality-open')).toBeVisible();
    await expect(menu.locator('.quality-open svg')).toHaveCount(1);
    await menu.locator(':scope > summary').click();
    if (width === 1440) {
      await expect(page.locator('.editor-file-actions #export')).toBeVisible();
      await expect(page.locator('.editor-file-actions #save')).toHaveCount(0);
    }
  }
});
