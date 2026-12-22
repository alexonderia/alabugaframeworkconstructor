import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { googleFontIds, googleFonts } from '../apps/editor/src/font-catalog';
import { chooseOption } from './choose-option';
import { savedDocument } from './project-helper';

test('bundled Google font assets load in the production build and export offline', async ({
  page,
  context,
}, info) => {
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'production-font.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        schemaVersion: 3,
        kind: 'page',
        title: 'Production fonts',
        templateInfo: { fontVariants: { 'production-text': 'google-roboto' } },
        pages: [
          {
            id: 'production-section',
            title: '',
            grid: { columns: 12, rowHeight: 64, gap: 16 },
            widgets: [
              {
                id: 'production-text',
                type: 'text',
                title: '',
                position: { col: 1, row: 1, width: 12, height: 8 },
                textStyle: { family: 'body', face: 'italic' },
                content: [{ type: 'paragraph', text: 'Проверка Google Fonts', dropCap: false }],
              },
            ],
          },
        ],
      }),
    ),
  });
  const text = page.locator('#canvas [data-widget-id=production-text] .af-prose > p');
  await expect(text).toHaveCSS('font-family', /Roboto/);
  expect(
    await text.evaluate(
      async () => (await document.fonts.load('italic 400 24px Roboto', 'Проверка Google')).length,
    ),
  ).toBeGreaterThanOrEqual(2);
  const download = page.waitForEvent('download');
  await page.locator('#export').click();
  const path = info.outputPath('production-font.html');
  await (await download).saveAs(path);
  const html = await readFile(path, 'utf8');
  expect(html).not.toMatch(/src:url\("[^\"]*\.woff2/);
  const offline = await context.newPage();
  await offline.route(/^https?:/, (route) => route.abort());
  await offline.goto(pathToFileURL(path).href);
  await expect(offline.locator('[data-widget-id=production-text] .af-prose > p')).toHaveCSS(
    'font-family',
    /Roboto/,
  );
  expect(
    await offline.evaluate(
      async () => (await document.fonts.load('italic 400 24px Roboto', 'Проверка Google')).length,
    ),
  ).toBeGreaterThanOrEqual(2);
});

test('ten Google Fonts load locally with Cyrillic, inherit, persist and export offline', async ({
  page,
  context,
}, info) => {
  test.setTimeout(60000);
  const external: string[] = [];
  page.on('request', (request) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) external.push(request.url());
  });
  await page.goto('/builder/');
  const id = await page.evaluate(async () => {
    const { emptyDocument, createWidget } = await import('/apps/editor/src/model.ts' as string);
    const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
    const doc = emptyDocument('page');
    const widget = createWidget('text', doc, 0);
    widget.id = 'google-text';
    widget.position = { col: 1, row: 1, width: 24, height: 8 };
    widget.content = [{ type: 'paragraph', text: 'Привет, Google Fonts!', dropCap: false }];
    doc.pages[0].widgets = [widget];
    const id = crypto.randomUUID();
    await saveProject(id, doc);
    return id;
  });
  await page.evaluate((id) => (location.hash = '/edit/' + id), id);
  const widget = page.locator('#canvas [data-widget-id=google-text]');
  const text = widget.locator('.af-prose > p');
  await widget.press('Enter');
  const panel = page.locator('#inspector');
  await panel.getByRole('radio', { name: 'Стиль', exact: true }).locator('..').click();
  for (const id of googleFontIds) {
    await chooseOption(panel.getByLabel('Шрифт', { exact: true }), id);
    await expect(text).toHaveCSS('font-family', new RegExp(googleFonts[id].label));
    expect(
      await text.evaluate(async (node) => {
        const style = getComputedStyle(node);
        const faces = await document.fonts.load(`400 24px ${style.fontFamily}`, 'Привет Google');
        return faces.length >= 2 && faces.every((font) => font.status === 'loaded');
      }),
    ).toBe(true);
    await expect
      .poll(async () => (await savedDocument(page)).templateInfo.fontVariants['google-text'])
      .toBe(id);
  }
  await page.reload();
  await expect(text).toHaveCSS('font-family', /Roboto Condensed/);
  await widget.press('Enter');
  await panel.getByRole('radio', { name: 'Стиль', exact: true }).locator('..').click();
  await panel
    .getByRole('button', { name: 'Вернуть типографику по теме секции', exact: true })
    .click();
  await panel.locator('#close-inspector').click();
  await page.locator('#page-settings-open').click();
  await page.locator('#section-tab-style').click();
  await chooseOption(panel.getByLabel('Шрифт секции', { exact: true }), 'google-noto-serif');
  await expect(text).toHaveCSS('font-family', /Noto Serif/);
  await text.evaluate(async () => document.fonts.load('400 24px "Noto Serif"', 'Привет Google'));
  await panel.locator('#close-inspector').click();
  await widget.click();
  await page
    .getByRole('toolbar', { name: 'Блок: Текст', exact: true })
    .getByRole('button', { name: 'Настройки блока', exact: true })
    .click();
  await panel.getByRole('radio', { name: 'Стиль', exact: true }).locator('..').click();
  await chooseOption(panel.getByLabel('Шрифт', { exact: true }), 'google-roboto');
  await chooseOption(panel.getByRole('combobox', { name: 'Начертание', exact: true }), 'bold');
  await expect(text).toHaveCSS('font-weight', '700');
  expect(
    await text.evaluate(
      async () => (await document.fonts.load('700 24px Roboto', 'Привет Google')).length,
    ),
  ).toBeGreaterThanOrEqual(2);
  await chooseOption(panel.getByRole('combobox', { name: 'Начертание', exact: true }), 'italic');
  await expect(text).toHaveCSS('font-style', 'italic');
  expect(
    await text.evaluate(
      async () => (await document.fonts.load('italic 400 24px Roboto', 'Привет Google')).length,
    ),
  ).toBeGreaterThanOrEqual(2);
  await page.locator('#preview').click();
  await expect(
    page.frameLocator('.document-surface').locator('[data-widget-id=google-text] .af-prose > p'),
  ).toHaveCSS('font-family', /Roboto/);
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.locator('#export').click();
  const path = info.outputPath('google-fonts.html');
  await (await download).saveAs(path);
  const html = await readFile(path, 'utf8');
  expect(html).toContain('data:font/woff2;base64,');
  expect(html).toContain('SIL OPEN FONT LICENSE');
  expect(html).not.toContain('/*! Google Fonts: Noto Serif');
  const offline = await context.newPage();
  await offline.route(/^https?:/, (route) => route.abort());
  await offline.goto(pathToFileURL(path).href);
  await expect(offline.locator('[data-widget-id=google-text] .af-prose > p')).toHaveCSS(
    'font-family',
    /Roboto/,
  );
  expect(
    await offline.evaluate(
      async () => (await document.fonts.load('italic 400 24px Roboto', 'Привет Google')).length,
    ),
  ).toBeGreaterThanOrEqual(2);
  expect(external).toEqual([]);
});
