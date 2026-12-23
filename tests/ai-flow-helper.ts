import { expect, type Page } from '@playwright/test';
import { chooseOption } from './choose-option';

export async function resumeAIDraft(page: Page) {
  await expect(page.locator('.ai-dialog')).toHaveAttribute('data-step', '0');
  await expect(page.locator('.ai-restored')).toBeVisible();
  await page.locator('[data-open-draft]').click();
}

export async function chooseAIModel(page: Page, value: string) {
  const step = await page.locator('.ai-dialog').getAttribute('data-step');
  if (step !== '0') await page.locator('.ai-dialog [data-step="0"]').click();
  const details = page.locator('.ai-advanced');
  if (!(await details.evaluate((n) => (n as HTMLDetailsElement).open)))
    await details.locator('summary').click();
  await chooseOption(page.getByLabel('Модель ИИ', { exact: true }), value);
  if (step === '2') await page.locator('.ai-dialog [data-step="2"]').click();
}
export async function selectAISection(page: Page, index: number) {
  await page.locator('.ai-nav-item').nth(index).click();
}

export async function chooseAITarget(page: Page, target: string) {
  const assistant = page.locator('.ai-dialog');
  if ((await assistant.locator('[data-step="0"]').getAttribute('aria-current')) !== 'step')
    await assistant.locator('[data-step="0"]').click();
  await assistant
    .getByRole('radio', {
      name: target === 'slide' || target === 'presentation' ? 'Презентация' : 'Сайт',
      exact: false,
    })
    .check();
  const scope = target === 'slide' || target === 'section' ? 'section' : 'document';
  await assistant.locator(`[data-scope="${scope}"]`).click();
}
export async function outlineAI(page: Page) {
  await page.locator('.ai-dialog [data-create-outline]').click();
  await expect(page.locator('.ai-dialog [data-step="1"]')).toHaveAttribute('aria-current', 'step', {
    timeout: 30000,
  });
  await expect(page.locator('.ai-outline input').first()).toBeEnabled();
}
export async function fillAIDraft(page: Page) {
  await outlineAI(page);
  await page.locator('.ai-dialog [data-resume]').click();
  await expect(page.locator('.ai-progress')).toContainText(/Черновик готов|требуют исправления/, {
    timeout: 30000,
  });
}
export async function reviewAndApplyAI(page: Page) {
  await page.locator('.ai-dialog [data-check]').click();
  await expect(page.locator('.ai-progress')).toContainText('Проверка пройдена');
  await page.locator('.ai-dialog [data-ack]').check();
  await page.locator('.ai-dialog [data-apply]').click();
  await page
    .getByRole('dialog', { name: 'Применить черновик?', exact: true })
    .getByRole('button', { name: 'Применить черновик', exact: true })
    .click();
}
