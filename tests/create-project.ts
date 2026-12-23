import { expect, type Page } from '@playwright/test';

export async function openProjectCreation(page: Page, label: string) {
  const trigger = page.locator('.project-create-trigger');
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Создать проект', exact: true });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('radio', { name: label.includes('презентац') ? /Презентация/ : /Сайт/ })
    .check();
  return trigger;
}
