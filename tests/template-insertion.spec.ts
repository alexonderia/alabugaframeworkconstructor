import { test, expect, type Page } from '@playwright/test';
import { createDocumentFromTemplate } from '../apps/editor/src/templates';
import { designSystemTemplates } from '@alabuga/framework/compositions';
import { savedDocument } from './project-helper';

async function legacyProject(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/builder/#/projects');
  const input = createDocumentFromTemplate('presentation', 'document/presentation/blank');
  input.pages[0].grid = { columns: 12, rowHeight: 64, gap: 16 };
  delete (input as any).templateInfo;
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(input)),
  });
  await expect(page.locator('#project-name')).toBeVisible();
}
async function insert(page: Page, title: string) {
  await page.locator('#add-slide').click();
  const catalog = page.locator('#catalog');
  await catalog.getByRole('button', { name: 'Шаблоны и композиции', exact: true }).click();
  await catalog.getByRole('searchbox', { name: 'Поиск по каталогу', exact: true }).fill(title);
  await catalog.getByRole('button', { name: new RegExp(title) }).click();
  await expect(catalog).toBeHidden();
}

test('all Templates inserted into a legacy project keep proportions and pass actual editor fitting', async ({
  page,
}) => {
  test.setTimeout(120000);
  await legacyProject(page);
  for (const [id, title] of designSystemTemplates) {
    await insert(page, title);
    const slide = page.locator('#canvas [data-composition="' + id + '"]');
    await expect(slide).toBeVisible();
  }
  await page.locator('.outline-select[data-outline-index="1"]').click();
  const title = page.locator('#canvas [data-composition="ds-cover"] [data-slot=title] .af-title');
  expect(await title.evaluate((n) => parseFloat(getComputedStyle(n).fontSize))).toBeCloseTo(
    (77 * 1600) / 1920,
    2,
  );
  expect(await title.evaluate((n) => n.parentElement!.parentElement!.offsetWidth)).toBeCloseTo(
    (1012 * 1600) / 1920,
    0,
  );
  await page.screenshot({ path: 'artifacts/legacy-templates-fixed.png' });
  const fitting = await page.evaluate(async () => {
    const storage = await import('/apps/editor/src/storage.ts' as string),
      adapter = await import('/apps/editor/src/framework-adapter.ts' as string);
    const current = await storage.currentProject(),
      doc = await storage.hydrate(current.document),
      results = [];
    for (const section of doc.pages.filter((s: any) => s.composition?.startsWith('ds-'))) {
      const r = await adapter.fitSlide(section);
      results.push({ id: section.composition, success: r.success, issues: r.issues });
    }
    return results;
  });
  expect(fitting.filter((r) => !r.success)).toEqual([]);
  await expect(
    page.getByRole('button', { name: 'Текст не помещается — подобрать оформление', exact: true }),
  ).toBeHidden();
  const toolbar = page.locator('.canvas-toolbar');
  for (const width of [1920, 1440, 1024]) {
    await page.setViewportSize({ width, height: 1080 });
    expect(await toolbar.evaluate((n) => n.scrollWidth <= n.clientWidth + 1)).toBe(true);
  }
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.locator('#page-settings-open').click();
  await page.getByRole('tab', { name: 'Оформление', exact: true }).click();
  await page.getByRole('button', { name: 'Подобрать фон и размещение', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Применить оформление', exact: true })).toBeEnabled(
    { timeout: 15000 },
  );
  await expect(page.locator('.fit-body > [role=status]')).toContainText('Предпросмотр готов');
  await expect(page.locator('.fit-dialog')).not.toContainText('block-');
  await page.getByRole('button', { name: 'Применить оформление', exact: true }).click();
  await expect(page.locator('.fit-dialog')).toBeHidden();
  const doc = await savedDocument(page);
  expect(doc.pages[1].grid.frame).toBeUndefined();
});

test('a genuinely overflowing edit wraps the toolbar and shows readable fitting errors', async ({
  page,
}) => {
  await legacyProject(page);
  await insert(page, 'Обложка с темами');
  await page
    .locator('#canvas [data-composition=ds-cover] [data-slot=title] [contenteditable]')
    .fill('Очень длинный заголовок '.repeat(30));
  await page
    .locator('#canvas [data-composition=ds-cover] [data-slot=title] [contenteditable]')
    .blur();
  const hint = page.getByRole('button', {
    name: 'Текст не помещается — подобрать оформление',
    exact: true,
  });
  await expect(hint).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1080 });
  expect(
    await page.locator('.canvas-toolbar').evaluate((n) => n.scrollWidth <= n.clientWidth + 1),
  ).toBe(true);
  await hint.click();
  const status = page.locator('.fit-body > [role=status]');
  await expect(status).toContainText('Содержание не помещается', { timeout: 15000 });
  await expect(status).toContainText('Заголовок');
  await expect(status).not.toContainText('block-');
  await expect(status).not.toContainText('Error:');
});
