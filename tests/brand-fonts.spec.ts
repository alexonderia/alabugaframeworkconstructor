import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { chooseOption } from './choose-option';
import { savedDocument } from './project-helper';
import { brandFontIds, brandFonts } from '../apps/editor/src/font-catalog';

test('every Alabuga face loads; manual choice, section inheritance and offline export survive', async ({
  page,
  context,
}, info) => {
  test.setTimeout(60000);
  await page.goto('/builder/');
  const id = await page.evaluate(async () => {
    const { emptyDocument, createWidget } = await import('/apps/editor/src/model.ts' as string);
    const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
    const doc = emptyDocument('page');
    const widget = createWidget('text', doc, 0);
    widget.id = 'brand-text';
    widget.content = [{ type: 'paragraph', text: 'Алабуга — проверка шрифта', dropCap: false }];
    doc.pages[0].widgets = [widget];
    const id = crypto.randomUUID();
    await saveProject(id, doc);
    return id;
  });
  await page.evaluate((id) => (location.hash = '/edit/' + id), id);
  const widget = page.locator('#canvas [data-widget-id=brand-text]');
  const text = widget.locator('.af-prose > p');
  await widget.press('Enter');
  const panel = page.locator('#inspector');
  await panel.getByRole('radio', { name: 'Стиль', exact: true }).locator('..').click();
  await expect(panel.locator('select[aria-label="Шрифт"] option')).toHaveCount(19);
  await expect(panel.locator('select[aria-label="Шрифт"] option')).not.toContainText([
    'Arial',
    'Georgia',
    'Моноширинный',
  ]);
  for (const id of brandFontIds) {
    await chooseOption(panel.getByLabel('Шрифт', { exact: true }), id);
    await expect(text).toHaveCSS(
      'font-family',
      new RegExp(`^"?${brandFonts[id].label}"?, sans-serif$`),
    );
    await expect(text).toHaveCSS('font-weight', String(brandFonts[id].weight));
    expect(
      await text.evaluate(async (node) => {
        const style = getComputedStyle(node);
        const fonts = await document.fonts.load(
          `${style.fontWeight} 24px ${style.fontFamily}`,
          'Алабуга',
        );
        return fonts.length > 0 && fonts.every((font) => font.status === 'loaded');
      }),
    ).toBe(true);
    await expect
      .poll(async () => (await savedDocument(page)).templateInfo.fontVariants['brand-text'])
      .toBe(id);
  }
  await page.reload();
  await expect(text).toHaveCSS('font-weight', '800');
  await widget.press('Enter');
  await panel.getByRole('radio', { name: 'Стиль', exact: true }).locator('..').click();
  await panel
    .getByRole('button', { name: 'Вернуть типографику по теме секции', exact: true })
    .click();
  await expect
    .poll(async () => (await savedDocument(page)).templateInfo.fontVariants['brand-text'])
    .toBeUndefined();
  await panel.locator('#close-inspector').click();
  await page.locator('#page-settings-open').click();
  await page.locator('#section-tab-style').click();
  await expect(panel.locator('select[aria-label="Шрифт секции"] option')).toHaveCount(19);
  await chooseOption(panel.getByLabel('Шрифт секции', { exact: true }), 'alabuga-light');
  await expect(text).toHaveCSS('font-family', /Alabuga Sans Light/);
  await expect(text).toHaveCSS('font-weight', '300');
  await panel.locator('#close-inspector').click();
  await widget.press('Enter');
  await panel.getByRole('radio', { name: 'Стиль', exact: true }).locator('..').click();
  await chooseOption(panel.getByLabel('Шрифт', { exact: true }), 'alabuga-expanded-black');
  await expect(text).toHaveCSS('font-weight', '900');
  await page.locator('#preview').click();
  await expect(
    page.frameLocator('.document-surface').locator('[data-widget-id=brand-text] .af-prose > p'),
  ).toHaveCSS('font-family', /Alabuga Sans Expanded Black/);
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.locator('#export').click();
  const path = info.outputPath('brand-fonts.html');
  await (await download).saveAs(path);
  const offline = await context.newPage();
  await offline.route(/^https?:/, (route) => route.abort());
  await offline.goto(pathToFileURL(path).href);
  const exported = offline.locator('[data-widget-id=brand-text] .af-prose > p');
  await expect(exported).toHaveCSS('font-family', /Alabuga Sans Expanded Black/);
  expect(
    await exported.evaluate(
      async () =>
        (await document.fonts.load('900 24px "Alabuga Sans Expanded Black"', 'Алабуга')).length,
    ),
  ).toBeGreaterThan(0);
});
