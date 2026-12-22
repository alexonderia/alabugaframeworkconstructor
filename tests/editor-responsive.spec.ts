import { test, expect, type Page } from '@playwright/test';
import { copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chooseOption } from './choose-option';
import { savedDocument } from './project-helper';

test.use({ reducedMotion: 'reduce' });
const fixture = {
  schemaVersion: 3,
  kind: 'page',
  title: 'Независимые размеры',
  pages: [
    {
      id: 'responsive-section',
      title: 'Раздел',
      appearance: { layout: 'flow', theme: 'light' },
      grid: { columns: 12, rowHeight: 64, gap: 16 },
      widgets: [
        {
          id: 'responsive-text',
          type: 'text',
          title: 'Текстовый блок',
          position: { col: 1, row: 1, width: 12, height: 2 },
          content: [
            {
              type: 'paragraph',
              text: 'Содержание блока растёт вместе с текстом.',
              dropCap: false,
            },
          ],
        },
      ],
    },
  ],
};
const block = (page: Page) => page.locator('#canvas [data-widget-id=responsive-text]');
async function open(page: Page) {
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'responsive.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.locator('#project-name')).toBeVisible();
}
async function size(page: Page, width: number, height: number) {
  await block(page).focus();
  await block(page).press('Enter');
  await page.getByLabel('Ширина, px', { exact: true }).fill(String(width));
  await page.getByLabel('Высота, px', { exact: true }).fill(String(height));
  await page.getByLabel('Высота, px', { exact: true }).press('Tab');
  await expect
    .poll(() =>
      block(page).evaluate((n) => [
        Math.round(n.getBoundingClientRect().width),
        Math.round(n.getBoundingClientRect().height),
      ]),
    )
    .toEqual([width, height]);
}

test('responsive coordinates reject invalid drafts and keep separate saved formats', async ({
  page,
}) => {
  await open(page);
  await chooseOption(page.locator('#device'), 'tablet');
  await size(page, 180, 271);
  await page.locator('#close-inspector').click();
  await chooseOption(page.locator('#device'), 'mobile');
  await size(page, 220, 193);
  const saved = await savedDocument(page);
  expect(saved.pages[0].widgets[0].position).toEqual(fixture.pages[0].widgets[0].position);
  expect(
    saved.templateInfo.adaptiveLayouts['responsive-section'].tablet.widgets['responsive-text']
      .width,
  ).toBeCloseTo(180, 3);
  expect(
    saved.templateInfo.adaptiveLayouts['responsive-section'].mobile.widgets['responsive-text']
      .width,
  ).toBeCloseTo(220, 3);
  const width = page.getByLabel('Ширина, px', { exact: true });
  await width.fill('0');
  await width.press('Tab');
  await expect(page.locator('.property-feedback')).toHaveClass(/af-error/);
  // An invalid geometry draft prevents switching away from its current format.
  await page.locator('#device').evaluate((n) => {
    (n as HTMLSelectElement).value = 'tablet';
    n.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#device')).toHaveValue('mobile');
  await width.fill('220');
  await width.press('Tab');
  await page.reload();
  await block(page).press('Enter');
  await expect(page.getByLabel('Ширина, px', { exact: true })).toHaveValue('220');
});

test('standalone HTML retains independent adaptive positions without network access', async ({
  page,
  context,
}, info) => {
  await open(page);
  await chooseOption(page.locator('#device'), 'tablet');
  await size(page, 180, 271);
  await page.locator('#close-inspector').click();
  await chooseOption(page.locator('#device'), 'mobile');
  await size(page, 220, 193);
  await page.locator('#close-inspector').click();
  const event = page.waitForEvent('download');
  await page.locator('#export').click();
  const file = info.outputPath('responsive.html');
  await copyFile((await (await event).path())!, file);
  const standalone = await context.newPage();
  await standalone.route(/^https?:\/\//, (route) => route.abort());
  await standalone.goto(pathToFileURL(file).href);
  for (const [width, w, h] of [
    [768, 180, 271],
    [390, 220, 193],
  ]) {
    await standalone.setViewportSize({ width, height: 1000 });
    await expect
      .poll(() =>
        standalone
          .locator('[data-widget-id=responsive-text]')
          .evaluate((n) => [
            Math.round(n.getBoundingClientRect().width),
            Math.round(n.getBoundingClientRect().height),
          ]),
      )
      .toEqual([w, h]);
  }
  await standalone.close();
});
