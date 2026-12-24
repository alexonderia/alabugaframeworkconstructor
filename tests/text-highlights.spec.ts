import { test, expect } from '@playwright/test';
import { savedDocument } from './project-helper';

test('highlight selected heading text, explain missing matches and save color changes', async ({
  page,
}) => {
  await page.goto('/builder/');
  const id = await page.evaluate(async () => {
    const { emptyDocument, createWidget } = await import('/apps/editor/src/model.ts' as string);
    const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
    const doc = emptyDocument('page');
    const widget = createWidget('text', doc, 0);
    widget.id = 'highlight-text';
    widget.content = [{ type: 'heading', text: 'Образование для будущего' }];
    doc.pages[0].widgets.push(widget);
    const id = crypto.randomUUID();
    await saveProject(id, doc);
    return id;
  });
  await page.evaluate((id) => (location.hash = '/edit/' + id), id);
  const block = page.locator('#canvas [data-widget-id="highlight-text"]');
  await block.press('Enter');
  const text = page
    .locator('#inspector')
    .getByRole('textbox', { name: 'Текст', exact: true })
    .first();
  await text.focus();
  await text.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(16, 24));
  const group = page.getByRole('group', { name: 'Выделение цветом', exact: true });
  await group.getByRole('button', { name: 'Добавить фрагмент', exact: true }).click();
  const fragment = group.getByLabel('Выделенный фрагмент 1', { exact: true });
  await expect(fragment).toHaveValue('будущего');
  await expect(block.locator('.af-text-highlight')).toHaveText('будущего');
  await fragment.fill('нет такого текста');
  await expect(group.getByRole('status')).toHaveText('Фрагмент не найден в заголовке');
  await fragment.fill('Образование');
  await expect(group.getByRole('status')).toBeHidden();
  await expect(block.locator('.af-text-highlight')).toHaveText('Образование');
  await group.getByLabel('Цвет фрагмента 1', { exact: true }).fill('#ff0000');
  await expect(block.locator('.af-text-highlight')).toHaveCSS('color', 'rgb(255, 0, 0)');
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].content[0].highlights)
    .toEqual([{ text: 'Образование', color: '#ff0000' }]);
  await page.reload();
  await expect(block.locator('.af-text-highlight')).toHaveText('Образование');
  await expect(block.locator('.af-text-highlight')).toHaveCSS('color', 'rgb(255, 0, 0)');
});
