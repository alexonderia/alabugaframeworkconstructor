import { test, expect } from '@playwright/test';
import { savedDocument } from './project-helper';

test('document title stays stable and modal content belongs to its trigger', async ({ page }) => {
  await page.goto('/builder/');
  const id = await page.evaluate(async () => {
    const { emptyDocument, createWidget } = await import('/apps/editor/src/model.ts' as string);
    const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
    const doc = emptyDocument('page');
    doc.modals = [{ id: 'window', title: 'Окно кнопки', text: 'Текст окна' }];
    const widget = createWidget('button', doc, 0);
    widget.id = 'modal-trigger';
    widget.action = { type: 'modal', target: 'window' };
    doc.pages[0].widgets.push(widget);
    const id = crypto.randomUUID();
    await saveProject(id, doc);
    return id;
  });
  await page.evaluate((id) => (location.hash = '/edit/' + id), id);
  await page.locator('.project-menu summary').click();
  await page.locator('.document-settings-open').click();
  const panel = page.locator('#inspector');
  await expect(panel.locator('summary').filter({ hasText: 'Модальные окна проекта' })).toHaveClass(
    /guide-disclosure-trigger/,
  );
  await panel
    .getByRole('button', { name: /Скрыть слой/ })
    .first()
    .click();
  await expect(panel.locator('#inspector-title')).toHaveText('Документ');
  await panel.locator('#close-inspector').click();
  await page.locator('#page-settings-open').click();
  await expect(panel.locator('.advanced-grid > summary')).toHaveText('Сетка');
  await expect(panel.getByText('Модальные окна проекта', { exact: true })).toHaveCount(0);
  await panel.locator('#close-inspector').click();
  await page.locator('#canvas [data-widget-id=modal-trigger]').press('Enter');
  if (
    !(await panel
      .locator('[data-setting=content]')
      .evaluate((node) => (node as HTMLDetailsElement).open))
  )
    await panel.locator('[data-setting=content] > summary').click();
  await panel.getByLabel('Название окна', { exact: true }).fill('Изменённое окно');
  await panel.getByLabel('Название окна', { exact: true }).press('Tab');
  await expect
    .poll(async () => (await savedDocument(page)).modals?.[0].title)
    .toBe('Изменённое окно');
});

test('layer geometry opens fully, edits only its section and can inherit again', async ({
  page,
}) => {
  await page.goto('/builder/');
  const id = await page.evaluate(async () => {
    const { emptyDocument } = await import('/apps/editor/src/model.ts' as string);
    const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
    const doc = emptyDocument('page');
    doc.pages[0].widgets = [];
    doc.pages.push({ ...structuredClone(doc.pages[0]), id: 'second' });
    const id = crypto.randomUUID();
    await saveProject(id, doc);
    return id;
  });
  await page.evaluate((id) => (location.hash = '/edit/' + id), id);
  await page.locator('#page-settings-open').click();
  const panel = page.locator('#inspector');
  await panel.locator('.advanced-grid > summary').click();
  await expect(panel.locator('.page-settings')).toHaveCSS('border-top-width', '0px');
  await expect(panel.locator('.section-extra-settings')).toHaveCSS('border-top-width', '0px');
  const layer = panel.locator('.guide-layer-row').first();
  await expect(layer.locator('.guide-layer-kind')).toBeHidden();
  await expect(layer.locator('.guide-layer-open .af-btn__icon')).toHaveCount(1);
  await expect(layer.locator('.guide-layer-grip')).toHaveCount(0);
  const background = panel.locator('[data-setting=section-background]');
  await panel.locator('#section-tab-style').click();
  await expect(background.locator('summary')).toHaveText('Фон');
  await background.locator('summary').click();
  for (const name of ['Декор', 'Кадрирование фона', 'Затемнение'])
    await expect(background.getByRole('combobox', { name, exact: true })).toBeVisible();
  await expect(
    background.getByRole('textbox', { name: 'Фоновое изображение', exact: true }),
  ).toBeVisible();
  const typographyStyles = await panel.locator('.section-theme-group').evaluateAll((groups) => {
    const captions = groups.flatMap((group) =>
      Array.from(group.querySelectorAll('.af-label,.setting-caption')),
    );
    return ['Начертание', 'Межстрочный интервал', 'Межбуквенный интервал, px'].map((name) => {
      const caption = captions.find((node) => node.textContent?.trim() === name)!;
      const style = getComputedStyle(caption);
      return { size: style.fontSize, weight: style.fontWeight, color: style.color };
    });
  });
  expect(typographyStyles[1]).toEqual(typographyStyles[0]);
  expect(typographyStyles[2]).toEqual(typographyStyles[0]);
  await panel.locator('#section-tab-properties').click();
  await expect(panel.locator('#columns')).toBeHidden();
  const inherit = panel.getByRole('button', {
    name: 'Применить сетку как во всём документе',
    exact: true,
  });
  await expect(inherit).toBeHidden();
  await panel.locator('.guide-layer-open').first().click();
  const editor = panel.locator('.guide-layer-editor:popover-open');
  await expect(editor.getByLabel('Количество', { exact: true })).toBeVisible();
  await expect(editor.getByLabel('Ширина, px', { exact: true })).toBeVisible();
  await expect(editor.getByLabel('Промежуток, px', { exact: true })).toBeVisible();
  await editor.getByLabel('Количество', { exact: true }).fill('20');
  await expect.poll(async () => (await savedDocument(page)).pages[0].grid.columns).toBe(20);
  expect((await savedDocument(page)).pages[1].grid.columns).toBe(24);
  await editor.getByRole('button', { name: 'Закрыть параметры слоя', exact: true }).click();
  await panel.locator('.guide-layer-open').first().click();
  await expect(editor.getByLabel('Количество', { exact: true })).toHaveValue('20');
  await expect(editor.getByLabel('Ширина, px', { exact: true })).toBeVisible();
  await editor.getByRole('button', { name: 'Закрыть параметры слоя', exact: true }).click();
  await inherit.click();
  await expect.poll(async () => (await savedDocument(page)).pages[0].grid.columns).toBe(24);
  await expect(inherit).toBeHidden();
});
