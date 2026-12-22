// node --import tsx scripts/capture-goal-template-grid-report.mjs
import { createServer } from 'vite';
import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chooseOption } from '../tests/choose-option.ts';
const output = resolve('artifacts/goal-template-grid-report');
await mkdir(output, { recursive: true });
const server = await createServer({
  server: { host: '127.0.0.1', port: 4289, strictPort: true, hmr: false },
});
await server.listen();
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1920, height: 1200 },
  deviceScaleFactor: 1,
  reducedMotion: 'reduce',
});
page.setDefaultTimeout(15000);
const captures = [];
const shoot = async (name) => {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
  });
  await page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled' });
  captures.push(name);
};
async function project(kind) {
  await page.goto('http://127.0.0.1:4289/builder/');
  const id = await page.evaluate(async (kind) => {
    const { createDocumentFromTemplate, getSectionTemplate } =
      await import('/apps/editor/src/templates.ts');
    const { saveProject } = await import('/apps/editor/src/storage.ts');
    const doc = createDocumentFromTemplate(kind, `document/${kind}/corporate`);
    if (kind === 'presentation') doc.pages[0] = getSectionTemplate(kind, 'ds-goals').create();
    doc.title =
      kind === 'presentation'
        ? 'Корпоративная презентация — шаблоны и сетка'
        : 'Корпоративный сайт — адаптивная сетка';
    const id = crypto.randomUUID();
    await saveProject(id, doc);
    return id;
  }, kind);
  await page.evaluate((id) => (location.hash = '/edit/' + id), id);
  await expect(page.locator('#project-name')).toBeVisible();
}
async function gridPanel() {
  const summary = page.locator('.block-controls summary');
  if (!(await summary.evaluate((n) => n.parentElement.open))) await summary.click();
  await page.getByLabel('Показывать сетку', { exact: true }).check();
  await page.getByRole('button', { name: 'Настроить сетку раздела', exact: true }).click();
}
try {
  await project('presentation');
  await shoot('01-corporate-template');
  await page.locator('#add-slide').click();
  await page
    .locator('#catalog')
    .getByRole('button', { name: 'Шаблоны и композиции', exact: true })
    .click();
  await shoot('02-template-catalog');
  await page.keyboard.press('Escape');
  await gridPanel();
  const grid = page.locator('.slide-grid');
  await expect(grid.getByLabel('Колонки', { exact: true })).toHaveValue('24');
  await shoot('03-grid-standard');
  await grid.getByLabel('Колонки', { exact: true }).fill('16');
  await grid.getByLabel('Колонки', { exact: true }).press('Tab');
  await grid.getByLabel('Поле слева, px', { exact: true }).fill('120');
  await grid.getByLabel('Поле слева, px', { exact: true }).press('Tab');
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const s = await import('/apps/editor/src/storage.ts');
        const p = await s.currentProject();
        return p.document.pages[0].grid.columns;
      }),
    )
    .toBe(16);
  await expect(grid.getByLabel('Колонки', { exact: true })).toHaveValue('16');
  await shoot('04-grid-custom');
  const gridEvidence = await page.evaluate(async () => {
    const storage = await import('/apps/editor/src/storage.ts');
    const p = await storage.currentProject();
    return {
      grids: p.document.pages.map((s) => s.grid),
      overrides: p.document.templateInfo.gridOverrides,
    };
  });
  await project('page');
  await page.locator('.outline-select[data-outline-index="1"]').click();
  await gridPanel();
  await expect(page.getByLabel('Колонки на телефоне', { exact: true })).toBeVisible();
  await page.getByLabel('Колонки на телефоне', { exact: true }).scrollIntoViewIfNeeded();
  await shoot('05-site-grid');
  await page.locator('#close-inspector').click();
  const tools = page.locator('.editor-more>summary');
  if ((await tools.isVisible()) && !(await tools.evaluate((n) => n.parentElement.open)))
    await tools.click();
  await page.getByRole('button', { name: 'Создать с ИИ', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Результат', exact: true })).toBeEnabled();
  await chooseOption(page.getByRole('combobox', { name: 'Результат', exact: true }), 'page');
  await page.getByLabel('Количество', { exact: true }).fill('3');
  await page
    .getByLabel('Запрос', { exact: true })
    .fill('Создай страницу из трёх секций о Маяке: структура, просмотр, экспорт.');
  await page
    .getByLabel('Исходные сведения', { exact: true })
    .fill(JSON.parse(await readFile('tests/fixtures/ai-control-20261130.json', 'utf8')).sources);
  await page.getByRole('checkbox', { name: 'Использовать инструкции шаблонов' }).check();
  await shoot('06-ai-instructions');
  await writeFile(
    resolve(output, 'capture-report.json'),
    JSON.stringify(
      {
        captures,
        gridEvidence,
        kind: 'Actual editor screenshots, isolated temporary browser profile. No model generation performed.',
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ output, captures }));
} catch (error) {
  await page.screenshot({ path: resolve(output, 'capture-failure.png') });
  throw error;
} finally {
  await browser.close();
  await server.close();
}
