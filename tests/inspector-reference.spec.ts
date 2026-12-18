import { test, expect } from '@playwright/test';
import { savedDocument } from './project-helper';
test('block tabs preserve editing and show compact property groups', async ({ page }, info) => {
  await page.goto('/builder/');
  const id = await page.evaluate(async () => {
    const { emptyDocument, createWidget } = await import('/apps/editor/src/model.ts' as string);
    const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
    const doc = emptyDocument('page');
    const widget = createWidget('text', doc, 0);
    widget.id = 'reference-text';
    doc.pages[0].widgets.push(widget);
    const id = crypto.randomUUID();
    await saveProject(id, doc);
    return id;
  });
  await page.evaluate((id) => (location.hash = '/edit/' + id), id);
  await page.locator('#canvas [data-widget-id=reference-text]').press('Enter');
  const form = page.locator('.property-form');
  await expect(form.getByRole('radio', { name: 'Свойства', exact: true })).toBeChecked();
  await expect(form.locator('[data-setting=position]')).toBeVisible();
  await expect(form.locator('[data-setting=size]')).toBeVisible();
  await expect(form.getByLabel('Колонка', { exact: true })).toHaveValue('1');
  expect(
    await form
      .getByLabel('Колонка', { exact: true })
      .evaluate((node) => node.getBoundingClientRect().width),
  ).toBeGreaterThan(60);
  for (const title of ['Стиль', 'Свойства']) {
    await form.getByRole('radio', { name: title, exact: true }).locator('..').click();
    await expect(form.getByRole('radio', { name: title, exact: true })).toBeChecked();
    await page.screenshot({ path: info.outputPath(title + '.png') });
  }
  await form.getByRole('radio', { name: 'Свойства', exact: true }).press('ArrowRight');
  await expect(form.getByRole('radio', { name: 'Стиль', exact: true })).toBeFocused();
  await form
    .getByRole('group', { name: 'Выравнивание текста', exact: true })
    .getByRole('button', { name: 'Центр', exact: true })
    .click();
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].textStyle?.align)
    .toBe('center');
  await form.locator('.property-style-section > summary').filter({ hasText: 'Заливка' }).click();
  await form.getByLabel('Свой фон блока', { exact: true }).check();
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].style?.background)
    .toBe('#ffffffff');
  await form.getByLabel('Свой фон блока', { exact: true }).uncheck();
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].style?.background)
    .toBeUndefined();
  await form.getByRole('radio', { name: 'Стиль', exact: true }).press('ArrowLeft');
  await expect(form.locator('[data-setting=geometry]')).toBeVisible();
});
