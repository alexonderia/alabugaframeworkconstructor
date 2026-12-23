import { expect, test } from '@playwright/test';
import { openProjectCreation } from './create-project';

test('empty gallery keeps filters and recovers from an unmatched search', async ({ page }) => {
  await page.goto('/builder/');
  await expect(page.getByRole('tab')).toHaveCount(3);
  await expect(page.locator('.project-create-trigger')).toHaveText('Создать проект');
  await expect(page.locator('.project-empty h2')).toHaveText('Пока нет проектов');
  await expect(page.locator('.project-local-note')).toBeVisible();
  await page.getByRole('searchbox').fill('несуществующий проект');
  await expect(page.locator('.project-empty h2')).toHaveText('Ничего не найдено');
  await page.getByRole('button', { name: 'Сбросить поиск' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(page.getByRole('searchbox')).toBeFocused();
});

test('single creation dialog switches document type and preserves the name', async ({ page }) => {
  await page.goto('/builder/');
  await openProjectCreation(page, 'Создать сайт');
  const dialog = page.getByRole('dialog', { name: 'Создать проект', exact: true });
  await expect(dialog.getByRole('radio')).toHaveCount(5);
  await dialog
    .getByRole('textbox', { name: 'Название проекта', exact: true })
    .fill('Новая история');
  await dialog.getByRole('radio', { name: /Презентация/ }).check();
  await dialog.getByRole('radio', { name: /Из образца/ }).check();
  await expect(dialog.locator('.composition-thumbnail')).toBeVisible();
  await dialog.getByRole('radio', { name: /С нуля/ }).check();
  await expect(dialog.getByRole('textbox')).toHaveValue('Новая история');
  await dialog.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await expect(page.locator('#project-name')).toHaveValue('Новая история');
  const document = await page.evaluate(async () => {
    const s = await import('/apps/editor/src/storage.ts' as string);
    return (await s.currentProject())?.document;
  });
  expect(document?.kind).toBe('presentation');
});

test('import validates inside the dialog and cancellation never creates a project', async ({
  page,
}) => {
  await page.goto('/builder/');
  await page.getByRole('button', { name: 'Импорт проекта', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Импорт проекта', exact: true });
  await dialog.getByRole('button', { name: 'Импортировать', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Выберите JSON-файл');
  await dialog
    .getByLabel('Файл проекта')
    .setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await dialog.getByRole('button', { name: 'Импортировать', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('некорректный JSON');
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(page.locator('.project-card')).toHaveCount(0);
  await expect(page.locator('.project-import')).toBeFocused();
  await page.locator('.project-import').click();
  const document = await page.evaluate(async () => {
    const m = await import('/apps/editor/src/model.ts' as string);
    return { ...m.emptyDocument(), title: 'Импортированный проект' };
  });
  await page.getByLabel('Файл проекта').setInputFiles({
    name: 'project.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(document)),
  });
  await page.getByRole('button', { name: 'Импортировать', exact: true }).click();
  await expect(page.locator('#project-name')).toHaveValue('Импортированный проект');
});

test('sample, help and trash windows use real project actions', async ({ page }) => {
  await page.goto('/builder/');
  await page.getByRole('link', { name: 'Посмотреть образцы', exact: true }).click();
  const samples = page.getByRole('dialog', { name: 'Образцы проектов', exact: true });
  await expect(samples.locator('.project-sample-row')).toHaveCount(4);
  await samples.getByRole('button', { name: 'Использовать', exact: true }).first().click();
  await expect(page.locator('#project-name')).toBeVisible();
  await page.getByRole('button', { name: '← Проекты', exact: true }).click();
  await page.locator('.card-menu summary').click();
  await page.getByRole('button', { name: 'В корзину', exact: true }).click();
  await expect(page.locator('.project-trash-count')).toHaveText('1');
  await page.getByRole('button', { name: 'Корзина', exact: true }).click();
  const trash = page.getByRole('dialog', { name: 'Корзина', exact: true });
  await expect(trash.locator('.project-trash-row')).toHaveCount(1);
  await trash.getByRole('button', { name: 'Восстановить', exact: true }).click();
  await expect(trash.getByRole('heading', { name: 'Корзина пуста', exact: true })).toBeVisible();
  await trash.getByRole('button', { name: 'Готово', exact: true }).click();
  await expect(page.locator('.project-card')).toHaveCount(1);
  await page.getByRole('link', { name: 'Помощь', exact: true }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Помощь', exact: true })
      .getByRole('link', { name: 'Открыть документацию ↗' }),
  ).toBeVisible();
});
