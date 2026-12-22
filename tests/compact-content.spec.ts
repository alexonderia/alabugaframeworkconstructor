import { test, expect } from '@playwright/test';
import { savedDocument } from './project-helper';
import { chooseOption } from './choose-option';
import { pathToFileURL } from 'node:url';

for (const width of [1440, 390]) {
  test(`compact collection editing and reusable card style at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/builder/');
    const id = await page.evaluate(async () => {
      const { emptyDocument, createWidget } = await import('/apps/editor/src/model.ts' as string);
      const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
      const doc = emptyDocument('page');
      const cards = createWidget('cards', doc, 0);
      cards.id = 'compact-cards';
      cards.position = { col: 1, row: 1, width: 24, height: 8 };
      cards.items = [
        { title: 'Первый', text: 'Описание первого' },
        { title: 'Второй', text: 'Описание второго' },
        { title: 'Третий', text: 'Описание третьего' },
      ];
      doc.pages[0].widgets = [cards];
      const id = crypto.randomUUID();
      await saveProject(id, doc);
      return id;
    });
    await page.evaluate((id) => (location.hash = '/edit/' + id), id);
    const box = page.locator('#canvas [data-widget-id=compact-cards]');
    await expect(box).toBeVisible();
    await box.press('Enter');
    const inspector = page.locator('#inspector');
    const editor = inspector.locator('.collection-editor');
    await expect(editor.locator('.collection-item')).toHaveCount(3);
    await expect(editor.locator('.collection-item[open]')).toHaveCount(1);
    const add = editor.getByRole('button', { name: 'Добавить элемент', exact: true });
    await expect(add).toHaveText('');
    await expect(add.locator('svg')).toHaveCount(1);
    await add.click();
    await expect(editor.locator('.collection-item')).toHaveCount(4);
    await expect(editor.locator('.collection-item[open]')).toHaveAttribute('data-index', '3');
    const active = editor.locator('.collection-item[open]');
    await active.getByLabel('Заголовок карточки', { exact: true }).fill('Новая карточка команды');
    await active.getByLabel('Текст карточки', { exact: true }).fill('Короткое описание');
    await active.getByRole('button', { name: 'Дублировать элемент', exact: true }).click();
    await expect(editor.locator('.collection-item')).toHaveCount(5);
    await active.getByRole('button', { name: 'Поднять элемент', exact: true }).click();
    await active.getByRole('button', { name: 'Удалить элемент', exact: true }).click();
    await expect(editor.locator('.collection-item')).toHaveCount(4);
    await inspector.getByRole('radio', { name: 'Стиль', exact: true }).locator('..').click();
    await chooseOption(inspector.getByLabel('Пресет оформления', { exact: true }), 'numbered-blue');
    await expect
      .poll(async () => (await savedDocument(page)).templateInfo.cardStyles['compact-cards'])
      .toBe('numbered-blue');
    await expect(box.locator('.af-feature__title').first()).toHaveCSS(
      'background-color',
      'rgb(12, 111, 241)',
    );
    await expect(box.locator('.af-feature__number').first()).toBeVisible();
    const overflow = await inspector
      .locator('button,input,textarea,[role=combobox],summary')
      .evaluateAll((nodes) => {
        const bounds = document.querySelector('#inspector')!.getBoundingClientRect();
        return nodes.some((node) => {
          const r = node.getBoundingClientRect();
          return r.width && (r.left < bounds.left - 1 || r.right > bounds.right + 1);
        });
      });
    expect(overflow).toBe(false);
    await page.screenshot({ path: info.outputPath('compact-style.png') });
    await inspector.getByRole('radio', { name: 'Свойства', exact: true }).locator('..').click();
    await page.screenshot({ path: info.outputPath('compact-content.png') });
    await page.reload();
    await expect(box.locator('.af-feature__title').first()).toHaveCSS(
      'background-color',
      'rgb(12, 111, 241)',
    );
    if (width === 1440) {
      const download = page.waitForEvent('download');
      await page.locator('#export').click();
      const output = info.outputPath('card-preset.html');
      await (await download).saveAs(output);
      await page.goto(pathToFileURL(output).href);
      await expect(
        page.locator('[data-widget-id=compact-cards] .af-feature__title').first(),
      ).toHaveCSS('background-color', 'rgb(12, 111, 241)');
    }
  });
}
