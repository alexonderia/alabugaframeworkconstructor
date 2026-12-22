import { expect, type Page } from '@playwright/test';

export async function renameBlock(page: Page, name: string, id?: string) {
  const widgetId =
    id ?? (await page.locator('#canvas .af-widget.is-selected').getAttribute('data-widget-id'));
  const row = page.locator(`[data-layer-node="widget:${widgetId}"]`);
  await row.focus();
  await row.press('F2');
  const input = row.getByRole('textbox', { name: 'Название в структуре', exact: true });
  await input.fill(name);
  await input.press('Enter');
  await expect(input).toHaveCount(0);
}
