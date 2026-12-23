import { test, expect, type Page } from '@playwright/test';
import { chooseOption } from './choose-option';

async function seed(page: Page) {
  await page.goto('/builder/');
  await expect(page.locator('.library-tools')).toBeVisible();
  return page.evaluate(async () => {
    const s = await import('/apps/editor/src/storage.ts' as string),
      m = await import('/apps/editor/src/model.ts' as string);
    const names = [
      'Логотип сайта',
      'Фон архива',
      'Старая иллюстрация',
      'Черновик схемы',
      'Свободный баннер',
      'Черновой значок',
    ];
    const ids: string[] = [];
    for (let i = 0; i < names.length; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 64 + i * 24;
      canvas.height = 64;
      const c = canvas.getContext('2d')!;
      c.fillStyle = `hsl(${i * 60} 70% 60%)`;
      c.fillRect(0, 0, canvas.width, 64);
      ids.push(await s.addAsset(canvas.toDataURL(), names[i]));
    }
    const doc = (index: number, title: string) => {
      const d = m.emptyDocument();
      d.title = title;
      d.pages[0].widgets = [{ ...m.createWidget('image', d, 0), src: 'asset:' + ids[index] }];
      return d;
    };
    await s.saveProject('storage-active', doc(0, 'Приёмная комиссия'));
    await s.saveProject('storage-trash', doc(1, 'Архив кампании'));
    await s.trashProject('storage-trash');
    await s.saveRevision('storage-active', doc(2, 'Предыдущая версия'));
    await s.writeSetting('ai-draft', { sections: doc(3, 'Черновик').pages });
    return ids;
  });
}
async function open(page: Page) {
  await page.getByRole('button', { name: 'Хранилище', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Хранилище и материалы', exact: true });
  await expect(dialog.locator('.storage-asset')).toHaveCount(6);
  return dialog;
}

test('storage overview, search and filters preserve selected hidden materials', async ({
  page,
}) => {
  await seed(page);
  const dialog = await open(page);
  await expect(dialog.locator('.storage-summary')).toContainText('Неиспользуемых материалов: 2');
  await expect(dialog.getByRole('checkbox', { disabled: true })).toHaveCount(4);
  await expect(dialog.locator('.storage-asset-meta')).not.toContainText(['0 МБ']);
  const search = dialog.getByRole('searchbox');
  await search.fill('Приёмная комиссия');
  await expect(dialog.locator('.storage-asset')).toHaveCount(2);
  await search.fill('');
  await dialog.getByRole('button', { name: /^Можно удалить/ }).click();
  await expect(dialog.locator('.storage-asset')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Выбрать все', exact: true }).click();
  await expect(dialog.locator('.storage-selection-summary')).toContainText('Выбрано: 2');
  await search.fill('значок');
  await expect(dialog.locator('.storage-asset')).toHaveCount(1);
  await expect(dialog.locator('.storage-selection-summary')).toContainText('скрыто фильтром: 1');
  await chooseOption(dialog.getByLabel('Сортировка материалов хранилища'), 'smallest');
  await dialog.getByRole('button', { name: 'Снять выбор', exact: true }).click();
  await expect(
    dialog.getByRole('button', { name: 'Удалить выбранные', exact: true }),
  ).toBeDisabled();
});

test('storage cleanup confirms and rechecks references created while confirmation is open', async ({
  page,
}) => {
  const ids = await seed(page);
  const dialog = await open(page);
  await dialog.getByRole('button', { name: 'Выбрать все', exact: true }).click();
  const remove = dialog.getByRole('button', { name: 'Удалить выбранные', exact: true });
  await remove.click();
  const confirm = page.getByRole('dialog', { name: 'Удалить выбранные материалы?', exact: true });
  await confirm.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(dialog.locator('.storage-asset')).toHaveCount(6);
  await expect(remove).toBeFocused();
  await remove.click();
  await page.evaluate(async (id) => {
    const s = await import('/apps/editor/src/storage.ts' as string),
      m = await import('/apps/editor/src/model.ts' as string),
      d = m.emptyDocument();
    d.pages[0].widgets = [{ ...m.createWidget('image', d, 0), src: 'asset:' + id }];
    await s.saveProject('storage-new-reference', d);
  }, ids[4]);
  await confirm.getByRole('button', { name: 'Удалить материалы', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(dialog.locator('.storage-asset')).toHaveCount(5);
  await expect(dialog.getByRole('status')).toContainText('Используемые материалы сохранены');
  expect(
    await page.evaluate(async () => {
      const s = await import('/apps/editor/src/storage.ts' as string);
      return (await s.listAssets()).map((a: { id: string }) => a.id);
    }),
  ).toEqual(expect.arrayContaining(ids.slice(0, 5)));
});

test('material preview downloads and renames without changing the project', async ({ page }) => {
  const ids = await seed(page);
  const before = await page.evaluate(async () => {
    const s = await import('/apps/editor/src/storage.ts' as string);
    return (await s.getProject('storage-active')).document;
  });
  const dialog = await open(page);
  await dialog
    .getByRole('button', { name: 'Открыть материал: Черновой значок', exact: true })
    .click();
  const preview = page.getByRole('dialog', { name: 'Материал', exact: true });
  await expect(preview.locator('img')).toBeVisible();
  const downloadEvent = page.waitForEvent('download');
  await preview.getByRole('link', { name: 'Скачать изображение', exact: true }).click();
  expect((await downloadEvent).suggestedFilename()).toBe('Черновой значок.png');
  await preview
    .getByRole('textbox', { name: 'Название материала', exact: true })
    .fill('Значок для отчёта');
  await preview.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(preview).toHaveCount(0);
  await expect(dialog.locator(`[data-preview-id="${ids[5]}"]`)).toBeFocused();
  await dialog.getByRole('searchbox').fill('Значок для отчёта');
  await expect(dialog.locator('.storage-asset')).toHaveCount(1);
  expect(
    await page.evaluate(async () => {
      const s = await import('/apps/editor/src/storage.ts' as string);
      return (await s.getProject('storage-active')).document;
    }),
  ).toEqual(before);
});

test('storage read failure has a working retry', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => {
    const original = IDBDatabase.prototype.transaction;
    (window as any).storageTransactionForTest = original;
    IDBDatabase.prototype.transaction = function (...args: any[]) {
      if (Array.isArray(args[0]) && args[0].length === 4) throw new Error('Проверка ошибки чтения');
      return original.apply(this, args as any);
    };
  });
  await page.getByRole('button', { name: 'Хранилище', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Хранилище и материалы', exact: true });
  await expect(dialog.getByRole('alert')).toContainText('Проверка ошибки чтения');
  await expect(dialog.locator('.storage-empty')).toContainText('Не удалось загрузить материалы');
  await page.evaluate(() => {
    IDBDatabase.prototype.transaction = (window as any).storageTransactionForTest;
    delete (window as any).storageTransactionForTest;
  });
  await dialog.getByRole('button', { name: 'Обновить', exact: true }).click();
  await expect(dialog.locator('.storage-asset')).toHaveCount(6);
  await expect(dialog.getByRole('alert')).toBeHidden();
});
