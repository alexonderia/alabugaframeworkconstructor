import { test, expect } from '@playwright/test';
import { savedDocument } from './project-helper';
import { pathToFileURL } from 'node:url';

test('structural names persist for blocks, sections and nested layers without appearing in HTML', async ({
  page,
}, info) => {
  await page.goto('/builder/');
  const id = await page.evaluate(async () => {
    const { emptyDocument, createWidget } = await import('/apps/editor/src/model.ts' as string);
    const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
    const { writeSetting } = await import('/apps/editor/src/storage.ts' as string);
    const doc = emptyDocument('page');
    const block = createWidget('text', doc, 0);
    block.id = 'named-text';
    block.title = 'Старое имя блока';
    doc.pages[0].widgets.push(block);
    const cards = createWidget('cards', doc, 0);
    cards.id = 'named-cards';
    doc.pages[0].widgets.push(cards);
    const id = crypto.randomUUID();
    await writeSetting('section-names:' + id, { [doc.pages[0].id]: 'Старая локальная секция' });
    await saveProject(id, doc);
    return id;
  });
  await page.evaluate((id) => (location.hash = '/edit/' + id), id);
  await expect(page.locator('#project-name')).toBeVisible();
  await expect(page.locator('#canvas .af-widget__title')).toHaveCount(0);
  const block = page.locator('#canvas [data-widget-id=named-text]');
  await block.press('Enter');
  await expect(page.getByLabel('Название блока', { exact: true })).toHaveCount(0);
  const rename = async (key: string, value: string) => {
    const row = page.locator(`[data-layer-node="${key}"]`);
    await row.locator(':scope > .layer-tree-row > .layer-tree-label').dblclick();
    const input = row.getByRole('textbox', { name: 'Название в структуре', exact: true });
    await expect(input).toBeFocused();
    await expect(
      page.getByRole('dialog', { name: 'Название в структуре', exact: true }),
    ).toHaveCount(0);
    await input.fill(value);
    await input.press('Enter');
    await expect(input).toHaveCount(0);
    await expect(row).toBeFocused();
  };
  await rename('widget:named-text', 'Текст для команды');
  const textRow = page.locator('[data-layer-node="widget:named-text"]');
  await textRow.press('F2');
  await textRow.getByRole('textbox').fill('Отменённое имя');
  await textRow.getByRole('textbox').press('Escape');
  await expect(textRow).toContainText('Текст для команды');
  expect((await savedDocument(page)).pages[0].widgets[0].title).toBe('Текст для команды');
  await page.locator('#undo').click();
  await expect(
    page.locator('[data-layer-node="widget:named-text"] > .layer-tree-row'),
  ).toContainText('Старое имя блока');
  await page.locator('#redo').click();
  await expect(
    page.locator('[data-layer-node="widget:named-text"] > .layer-tree-row'),
  ).toContainText('Текст для команды');
  const sectionId = (await savedDocument(page)).pages[0].id;
  await rename('section:' + sectionId, 'Главная секция');
  const cards = page.locator('[data-layer-node="widget:named-cards"]');
  await cards.locator(':scope > .layer-tree-row > .layer-disclosure').click();
  await rename('card:named-cards:0', 'Первая карточка команды');
  await textRow.focus();
  await textRow.press('F2');
  await textRow.getByRole('textbox').fill('Имя после потери фокуса');
  await page.locator('#project-name').click();
  await expect(textRow).toContainText('Имя после потери фокуса');
  await rename('widget:named-text', 'Текст для команды');
  await expect(page.locator('#canvas')).not.toContainText('Текст для команды');
  await expect(page.locator('#canvas')).not.toContainText('Первая карточка команды');
  await page.reload();
  await expect(
    page.locator('[data-layer-node="widget:named-text"] > .layer-tree-row'),
  ).toContainText('Текст для команды');
  await expect(
    page.locator(`[data-layer-node="section:${sectionId}"] > .layer-tree-row`),
  ).toContainText('Главная секция');
  const saved = await savedDocument(page);
  expect(saved.templateInfo.layerNames['card:named-cards:0']).toBe('Первая карточка команды');
  expect(saved.pages[0].widgets[0].title).toBe('Текст для команды');
  await expect(page.locator('#canvas .af-widget__title')).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.locator('#export').click();
  const output = info.outputPath('names.html');
  await (await download).saveAs(output);
  await page.goto(pathToFileURL(output).href);
  await expect(page.locator('.af-widget__title')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Текст для команды');
  await expect(page.locator('body')).not.toContainText('Главная секция');
});
