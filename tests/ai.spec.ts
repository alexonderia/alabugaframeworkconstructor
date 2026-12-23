import { resumeAIDraft } from './ai-flow-helper';
import {
  chooseAITarget,
  chooseAIModel,
  selectAISection,
  outlineAI,
  fillAIDraft,
  reviewAndApplyAI,
} from './ai-flow-helper';
import { chooseOption } from './choose-option';
import { openTools } from './property-helper';
import {} from './property-helper';
import { openEditor } from './open-editor';
import { test, expect, type Page } from '@playwright/test';
import { fixtureCommands } from './ai-fixtures';
import { mockAI } from './ai-helper';
import { savedDocument } from './project-helper';
async function open(page: Page) {
  await openEditor(page);
  await openTools(page);
  await page.getByRole('button', { name: 'Создать с ИИ', exact: true }).click();
  await expect(page.locator('.ai-dialog')).toBeVisible();
  if (!(await page.locator('.ai-advanced').evaluate((n) => (n as HTMLDetailsElement).open)))
    await page.locator('.ai-advanced>summary').click();
}

test('template instructions reach the plan and content, persist and can be disabled on retry', async ({
  page,
}) => {
  await mockAI(page);
  const calls: { prompt: string; system: string }[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/ai/generate')) calls.push(request.postDataJSON());
  });
  await open(page);
  const toggle = page.getByRole('checkbox', { name: 'Использовать инструкции шаблонов' });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await generate(page, 'page', 2);
  expect(calls[0].prompt).toContain('steps — Три действия строго по порядку');
  expect(calls[1].system).toContain('Инструкция шаблона text');
  expect(calls[2].system).toContain('Если три пункта нужно выполнить по порядку');
  await page.reload();
  await page.getByRole('button', { name: 'Создать с ИИ', exact: true }).click();
  await resumeAIDraft(page);
  await page.locator('.ai-steps [data-step="0"]').click();
  await page.locator('.ai-advanced>summary').click();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await fillAIDraft(page);
  await expect.poll(() => calls.length).toBeGreaterThan(3);
  expect(calls.at(-1)!.system).not.toContain('Инструкция шаблона');
});

test('selected model reaches outline, continuation and repeat, and survives reload', async ({
  page,
}) => {
  await mockAI(page, 200);
  const models: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/ai/generate')) models.push(request.postDataJSON().model);
  });
  await open(page);
  const picker = page.getByLabel('Модель ИИ', { exact: true });
  await expect(page.locator('.ai-dialog select[name=model]')).toHaveValue('qwen3.5:2b');
  await chooseAIModel(page, 'test-model:latest');
  await expect(page.locator('.ai-readiness')).toContainText('ИИ готов');
  await chooseAITarget(page, 'page');
  await page.getByLabel('Количество', { exact: true }).fill('2');
  await page
    .getByLabel('Запрос', { exact: true })
    .fill('Расскажи о визуальном конструкторе сайтов и презентаций');
  await page.locator('[data-create-outline]').click();
  await expect(page.locator('select[name=model]')).toBeDisabled();
  await expect(page.locator('.ai-outline')).toBeVisible();
  await page.locator('[data-resume]').click();
  await expect(page.locator('.ai-progress')).toContainText('Черновик готов');
  expect(models).toHaveLength(3);
  expect(models.every((model) => model === 'test-model:latest')).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: 'Создать с ИИ', exact: true }).click();
  await resumeAIDraft(page);
  await expect(page.locator('.ai-dialog select[name=model]')).toHaveValue('test-model:latest');
  await expect(page.locator('.ai-header')).toContainText('test-model:latest');
  await chooseAIModel(page, 'qwen3.5:2b');
  await expect(page.locator('[data-repeat]')).toBeEnabled();
  await page.locator('[data-repeat]').click();
  await expect(page.locator('.ai-progress')).toContainText('Черновик готов');
  expect(models.at(-1)).toBe('qwen3.5:2b');
});

test('missing preferred model stays selected and another installed model restores generation', async ({
  page,
}) => {
  await mockAI(page);
  await page.addInitScript(() => localStorage.setItem('alabuga.ai.model', 'removed-model:latest'));
  await page.route('**/api/ai/readiness*', (route) =>
    route.fulfill({
      json: {
        ready: new URL(route.request().url()).searchParams.get('model') !== 'removed-model:latest',
        reason: 'model-missing',
        error: 'Выбранная модель не установлена в Ollama.',
        models: [{ name: 'qwen3.5:2b' }, { name: 'test-model:latest' }],
      },
    }),
  );
  await open(page);
  await expect(page.locator('.ai-dialog select[name=model]')).toHaveValue('removed-model:latest');
  await expect(page.locator('.ai-readiness')).toContainText('не установлена');
  await expect(page.locator('[data-create-outline]')).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Модель ИИ', exact: true })).toBeEnabled();
  await chooseAIModel(page, 'test-model:latest');
  await expect(page.locator('[data-create-outline]')).toBeEnabled();
});

test('an old readiness response cannot overwrite the newly selected model state', async ({
  page,
}) => {
  await mockAI(page);
  await open(page);
  await expect(page.locator('.ai-readiness')).toContainText('ИИ готов');
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/ai/readiness*', async (route) => {
    const selected = new URL(route.request().url()).searchParams.get('model');
    if (selected === 'test-model:latest') await gate;
    await route.fulfill({
      json: {
        ready: selected !== 'test-model:latest',
        error: 'Старая ошибка',
        models: [{ name: 'qwen3.5:2b' }, { name: 'test-model:latest' }],
      },
    });
  });
  await chooseAIModel(page, 'test-model:latest');
  await expect(page.locator('.ai-readiness')).toContainText('Проверяем');
  await chooseAIModel(page, 'qwen3.5:2b');
  await expect(page.locator('.ai-readiness')).toContainText('ИИ готов');
  release();
  await expect(page.locator('.ai-dialog select[name=model]')).toHaveValue('qwen3.5:2b');
  await expect(page.locator('[data-create-outline]')).toBeEnabled();
});
test('source-backed outline retains long facts in an editable multiline field', async ({
  page,
}) => {
  await mockAI(page);
  await open(page);
  await chooseAITarget(page, 'page');
  await page.getByLabel('Количество', { exact: true }).fill('1');
  await page.getByLabel('Запрос', { exact: true }).fill('Создай страницу об инструментах');
  const source =
    'Автор выбирает композицию и редактирует содержание на холсте, меняет расположение элементов в сетке, загружает изображения, проверяет результат в предпросмотре, сохраняет проект и экспортирует готовый документ в HTML';
  await page.getByLabel('Исходные сведения', { exact: true }).fill(source);
  await page.locator('[data-create-outline]').click();
  const field = page.getByLabel('Содержание 1', { exact: true });
  await expect(field).toHaveValue(source);
  expect(await field.evaluate((n) => n.tagName)).toBe('TEXTAREA');
  await field.fill(source + ' без изменения оригинала');
  await field.blur();
  await page.locator('[data-resume]').click();
  await expect(page.locator('.ai-progress')).toContainText('Черновик готов');
});
async function generate(page: Page, target = 'section', count = 1) {
  await chooseAITarget(page, target);
  if (count > 1) await page.getByLabel('Количество', { exact: true }).fill(String(count));
  await page
    .getByLabel('Запрос', { exact: true })
    .fill('Расскажи о визуальном конструкторе сайтов и презентаций');
  await fillAIDraft(page);
  await expect(page.locator('.ai-progress')).toContainText('Черновик готов', { timeout: 30000 });
  if (target === 'presentation' || target === 'slide')
    await page.locator('[data-view="single"]').click();
}

test('AI draft is isolated, editable, restored, applied once and undone', async ({
  page,
}, info) => {
  await mockAI(page);
  await open(page);
  const before = await savedDocument(page);
  await generate(page);
  expect(await savedDocument(page)).toEqual(before);
  const heading = page.locator('.ai-preview [contenteditable]').first();
  await heading.click();
  const originalHeading = await heading.innerText();
  await heading.fill('Новая история');
  await heading.blur();
  await page.locator('[data-edit-undo]').click();
  await expect(page.locator('.ai-preview [contenteditable]').first()).toHaveText(originalHeading);
  await page.locator('[data-edit-redo]').click();
  await expect(page.locator('.ai-preview [contenteditable]').first()).toHaveText('Новая история');
  await expect(page.locator('.ai-save')).toHaveText('Черновик сохранён в браузере');
  await page.reload();
  await page.getByRole('button', { name: 'Создать с ИИ', exact: true }).click();
  await resumeAIDraft(page);
  await expect(page.locator('.ai-preview')).toContainText('Новая история');
  await chooseOption(page.getByLabel('Экран черновика', { exact: true }), '390');
  await expect(page.locator('.ai-preview')).toHaveCSS('max-width', '390px');
  await info.attach('ai-draft.png', { body: await page.screenshot(), contentType: 'image/png' });
  await reviewAndApplyAI(page);
  await expect(page.locator('.ai-dialog')).toHaveCount(0);
  await expect
    .poll(async () => (await savedDocument(page)).pages.length)
    .toBe(before.pages.length + 1);
  await page.locator('#undo').click();
  await expect.poll(async () => (await savedDocument(page)).pages.length).toBe(before.pages.length);
});
test('full page creates a separate project and keeps prior project', async ({ page }) => {
  await mockAI(page);
  await open(page);
  const before = await savedDocument(page);
  await generate(page, 'page', 5);
  await reviewAndApplyAI(page);
  await expect(page.locator('.ai-dialog')).toHaveCount(0);
  await expect.poll(async () => (await savedDocument(page)).pages.length).toBe(5);
  const titles = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('alabuga-workspace');
      r.onsuccess = () => resolve(r.result);
    });
    return new Promise<string[]>((resolve) => {
      const r = db.transaction('projects').objectStore('projects').getAll();
      r.onsuccess = () => {
        resolve(r.result.map((p) => p.title));
        db.close();
      };
    });
  });
  expect(titles).toContain(before.title);
  expect(titles).toContain('История конструктора');
});
test('six slide draft, repeat and standalone HTML export', async ({ page }) => {
  await mockAI(page);
  await open(page);
  await generate(page, 'presentation', 6);
  await selectAISection(page, 2);
  await page.locator('[data-repeat]').click();
  await expect(page.locator('.ai-progress')).toContainText('Черновик готов', { timeout: 30000 });
  await reviewAndApplyAI(page);
  await expect(page.locator('.ai-dialog')).toHaveCount(0);
  await expect(page.locator('#canvas .af-slide')).toHaveCount(6);
  const download = page.waitForEvent('download');
  await page.locator('#export').click();
  expect((await download).suggestedFilename()).toBe('История конструктора.html');
});
test('unavailable model and invalid commands leave project untouched', async ({ page }) => {
  await mockAI(page);
  await page.route('**/api/ai/status', (r) =>
    r.fulfill({ status: 503, json: { error: 'Модель отсутствует. Выполните npm run ai:setup.' } }),
  );
  await open(page);
  const before = await savedDocument(page);
  await page.getByLabel('Запрос', { exact: true }).fill('Создай слайд');
  await page.locator('[data-create-outline]').click();
  await expect(page.locator('.ai-progress')).toContainText('Модель отсутствует');
  expect(await savedDocument(page)).toEqual(before);
  await expect(page.locator('[data-apply]')).toBeDisabled();
  await page.unroute('**/api/ai/status');
  await mockAI(page);
  await page.route('**/api/ai/generate', (r) =>
    r.fulfill({ json: { data: { commands: [{ tool: 'eval', code: 'alert(1)' }] } } }),
  );
  await page.locator('[data-create-outline]').click();
  await expect(page.locator('.ai-progress')).toContainText('некорректную структуру');
  expect(await savedDocument(page)).toEqual(before);
});
test('cancel during request recovers controls and saves resumable state', async ({ page }) => {
  await mockAI(page, 1000);
  await open(page);
  await page.getByLabel('Запрос', { exact: true }).fill('Создай секцию');
  await page.locator('[data-create-outline]').click();
  await expect(page.getByRole('button', { name: 'Остановить', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Остановить', exact: true }).click();
  await expect(page.locator('.ai-progress')).toContainText('отменена');
  await expect(page.getByRole('button', { name: 'Продолжить', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await expect(page.locator('.ai-outline')).toBeVisible();
  await page.locator('[data-resume]').click();
  await expect(page.locator('.ai-progress')).toContainText('Черновик готов');
});
test('narrow viewport and reduced motion retain keyboard access', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockAI(page);
  await open(page);
  await generate(page);
  await page.locator('[data-check]').click();
  await page.getByLabel('Содержание и замечания проверены').check();
  const apply = page.getByRole('button', { name: 'Применить черновик', exact: true });
  await apply.focus();
  await page.keyboard.press('Enter');
  await page
    .getByRole('dialog', { name: 'Применить черновик?', exact: true })
    .getByRole('button', { name: 'Применить черновик', exact: true })
    .click();
  await expect(page.locator('.ai-dialog')).toHaveCount(0);
});
test('placeholder text requires repair or an explicit manual correction', async ({ page }) => {
  await mockAI(page);
  await page.route('**/api/ai/generate', async (route) => {
    const body = route.request().postDataJSON();
    if (body.format.properties.sections) {
      await route.fallback();
      return;
    }
    const commands = fixtureCommands('text', 'page', 'Короткий заголовок').commands;
    await route.fulfill({
      json: {
        data: {
          composition: 'text',
          content: Object.fromEntries(
            commands
              .filter((c) => c.tool !== 'createSection')
              .map(({ tool, slot, ...value }: any) => ['slot' + slot, value]),
          ),
        },
      },
    });
  });
  await open(page);
  await page.getByLabel('Запрос', { exact: true }).fill('Создай текстовую секцию');
  await fillAIDraft(page);
  await expect(page.locator('.ai-progress')).toContainText('требуют исправления');
  await expect(page.locator('[data-apply]')).toBeDisabled();
  const heading = page.locator('.ai-preview [contenteditable]').first();
  await heading.click();
  await heading.fill('Проекты в браузере');
  await heading.blur();
  await page.getByRole('button', { name: 'Проверить черновик', exact: true }).click();
  await expect(page.locator('.ai-progress')).toContainText('Проверка пройдена');
  await page.getByLabel('Содержание и замечания проверены').check();
  await expect(page.locator('[data-apply]')).toBeEnabled();
});
test('checking an edited draft cannot clear a missing command or an unsupported numerical claim', async ({
  page,
}) => {
  await mockAI(page);
  await page.route('**/api/ai/generate', async (route) => {
    const body = route.request().postDataJSON();
    if (body.format.properties.sections) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      json: {
        data: { composition: 'text', content: { slot0: { heading: 'Просмотр', sourceId: 'F1' } } },
      },
    });
  });
  await open(page);
  await page
    .getByLabel('Запрос', { exact: true })
    .fill('Создай текстовую секцию: как просмотреть сайт?');
  await page
    .getByLabel('Исходные сведения', { exact: true })
    .fill('Чтобы просмотреть сайт, нажмите «Предпросмотр» и выберите «Телефон».');
  await fillAIDraft(page);
  await expect(page.locator('.ai-progress')).toContainText('Черновик готов');
  const paragraph = page.locator('.ai-preview [contenteditable]').nth(1);
  await paragraph.click();
  await paragraph.fill('Нажмите «Предпросмотр»: доступно 99 экранов.');
  await paragraph.blur();
  await page.getByRole('button', { name: 'Проверить черновик', exact: true }).click();
  await expect(page.locator('.ai-issues')).toContainText('Телефон');
  await expect(page.locator('.ai-issues')).toContainText('99');
  await page.getByLabel('Содержание и замечания проверены').check();
  await expect(page.locator('[data-apply]')).toBeDisabled();
  await paragraph.fill('Нажмите «Предпросмотр» и выберите «Телефон».');
  await paragraph.blur();
  await page.getByRole('button', { name: 'Проверить черновик', exact: true }).click();
  await expect(page.locator('.ai-progress')).toContainText('Проверка пройдена');
  await page.getByLabel('Содержание и замечания проверены').check();
  await expect(page.locator('[data-apply]')).toBeEnabled();
});
test('overflow after a manual heading edit is visible and draft fitting preserves the edit', async ({
  page,
}) => {
  await mockAI(page);
  await page.route('**/api/ai/generate', async (route) => {
    const body = route.request().postDataJSON();
    if (!body.format.properties.sections) {
      await route.fallback();
      return;
    }
    await route.fulfill({
      json: {
        data: {
          title: 'Возможности',
          sections: [
            { composition: 'features', title: 'Возможности', purpose: 'Описание функций' },
          ],
        },
      },
    });
  });
  await open(page);
  const before = await savedDocument(page);
  await generate(page, 'slide');
  const text = 'Изображения, проекты и экспорт в одном визуальном конструкторе';
  await page.locator('.ai-preview [contenteditable]').first().click();
  await page.locator('.ai-preview [contenteditable]').first().fill(text);
  await page.locator('.ai-preview [contenteditable]').first().blur();
  await page.locator('.ai-dialog [data-check]').click();
  await expect(page.locator('.ai-progress')).toContainText('Исправьте замечания');
  await expect(page.getByRole('region', { name: 'Замечания к черновику' })).toBeFocused();
  await expect(page.locator('[data-apply]')).toBeDisabled();
  await expect(page.locator('#ai-apply-reason')).toContainText('Исправьте замечания');
  await page.locator('.ai-dialog [data-fit]').click();
  await expect(page.locator('.ai-progress')).toContainText('Оформление подобрано', {
    timeout: 30000,
  });
  await expect(page.locator('.ai-preview')).toContainText(text);
  expect(await savedDocument(page)).toEqual(before);
  await page.getByLabel('Содержание и замечания проверены').check();
  await expect(page.locator('[data-apply]')).toBeDisabled();
  await expect(page.locator('#ai-apply-reason')).toContainText(
    'Откройте проект подходящего формата',
  );
});
