import { resumeAIDraft } from './ai-flow-helper';
import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import axe from 'axe-core';
import { mockAI } from './ai-helper';
import { chooseAITarget, outlineAI, fillAIDraft, reviewAndApplyAI } from './ai-flow-helper';
import { openEditor } from './open-editor';
import { savedDocument } from './project-helper';
test.setTimeout(60000);
test.use({ reducedMotion: 'reduce', viewport: { width: 1440, height: 1000 } });

async function open(page: Page) {
  await mockAI(page);
  await openEditor(page);
  await page.getByRole('button', { name: 'Создать с ИИ', exact: true }).click();
  await expect(page.locator('.ai-example')).toBeEnabled();
  await page
    .getByLabel('Запрос', { exact: true })
    .fill('Расскажи о визуальном конструкторе сайтов и презентаций');
}
async function capture(page: Page, name: string, engine: string) {
  const dir = `artifacts/ai-flow/verified/${engine}`;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${name}.png` });
}

test('AI flow edits and reorders the outline, reviews and confirms a document without early project changes', async ({
  page,
}, info) => {
  await open(page);
  const before = await savedDocument(page);
  await chooseAITarget(page, 'page');
  await page.getByLabel('Количество', { exact: true }).fill('2');
  await capture(page, 'context', info.project.name);
  await outlineAI(page);
  const title = page.getByRole('textbox', { name: 'Заголовок 1', exact: true });
  await title.fill('Проекты в браузере');
  await title.blur();
  await page.getByRole('button', { name: 'Опустить раздел 1', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Заголовок 2', exact: true })).toHaveValue(
    'Проекты в браузере',
  );
  expect(await savedDocument(page)).toEqual(before);
  await capture(page, 'structure', info.project.name);
  await page.locator('[data-resume]').click();
  await expect(page.locator('.ai-progress')).toContainText('Черновик готов');
  await expect(page.locator('.ai-nav-item')).toHaveCount(2);
  await capture(page, 'result', info.project.name);
  await page.locator('[data-view="single"]').click();
  await page.locator('.ai-nav-item').last().click();
  await expect(page.locator('.ai-preview [data-section-id]')).toHaveCount(1);
  expect(await savedDocument(page)).toEqual(before);
  await page.locator('[data-ack]').check();
  await expect(page.locator('[data-apply]')).toBeDisabled();
  await page.locator('[data-check]').click();
  await expect(page.locator('.ai-progress')).toContainText('Проверка пройдена');
  await page.locator('[data-apply]').click();
  const confirm = page.getByRole('dialog', { name: 'Применить черновик?', exact: true });
  await confirm.getByRole('button', { name: 'Отмена', exact: true }).click();
  expect(await savedDocument(page)).toEqual(before);
  await page.locator('[data-apply]').click();
  await confirm.getByRole('button', { name: 'Применить черновик', exact: true }).click();
  await expect(page.locator('.ai-dialog')).toHaveCount(0);
  await expect.poll(async () => (await savedDocument(page)).pages.length).toBe(2);
});

test('sample result supports inline editing and undo/redo while keeping the user draft intact', async ({
  page,
}) => {
  await open(page);
  await expect(page.locator('html')).toHaveClass(/ai-open/);
  await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
  const before = await savedDocument(page);
  await page.locator('[data-example-result]').click();
  await expect(page.locator('[data-result-subtitle]')).toContainText('Пример оформления');
  await expect(page.getByRole('button', { name: 'Назад' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Вперёд' })).toBeDisabled();
  await expect(page.locator('.ai-preview-scroll')).toHaveCSS('padding-right', '34px');
  const heading = page.locator('.ai-preview .inline-editable').first();
  await heading.click();
  const original = await heading.innerText();
  await expect(heading).toBeFocused();
  await expect(heading).toHaveJSProperty('isContentEditable', true);
  await heading.fill('Отредактированный пример');
  await heading.blur();
  await expect(page.locator('.ai-preview')).toContainText('Отредактированный пример');
  await expect(page.locator('[data-edit-undo]')).toBeEnabled();
  await page.locator('[data-edit-undo]').click();
  await expect(page.locator('.ai-preview .inline-editable').first()).toHaveText(original);
  await expect(page.locator('[data-edit-redo]')).toBeEnabled();
  await page.locator('[data-edit-redo]').click();
  await expect(page.locator('.ai-preview')).toContainText('Отредактированный пример');
  await page.locator('[data-close-example]').click();
  expect(await savedDocument(page)).toEqual(before);
});

test('sample preview preserves context and an apply failure is shown inside confirmation', async ({
  page,
}) => {
  await open(page);
  const prompt = await page.getByLabel('Запрос', { exact: true }).inputValue(),
    before = await savedDocument(page);
  await page.locator('[data-example-result]').click();
  await expect(page.locator('.ai-dialog')).toHaveAttribute('data-step', '2');
  await expect(page.locator('[data-result-subtitle]')).toContainText('Пример оформления');
  await expect(page.locator('.ai-preview')).toBeVisible();
  await page.locator('[data-close-example]').click();
  await expect(page.getByLabel('Запрос', { exact: true })).toHaveValue(prompt);
  expect(await savedDocument(page)).toEqual(before);
  await page.locator('.ai-dialog [data-close]').click();
  await page.evaluate(async () => {
    const panel = await import('/apps/editor/src/ai/panel.ts' as string);
    await panel.openAI(
      { projectId: 'apply-failure', anchorId: '', kind: 'page', newDocument: true },
      async () => {
        throw new Error('Не удалось сохранить проект. Повторите применение.');
      },
    );
  });
  await expect(page.locator('.ai-example')).toBeEnabled();
  await page.getByLabel('Запрос', { exact: true }).fill(prompt);
  await fillAIDraft(page);
  await page.locator('[data-check]').click();
  await page.locator('[data-ack]').check();
  await page.locator('[data-apply]').click();
  const confirm = page.getByRole('dialog', { name: 'Применить черновик?', exact: true });
  const apply = confirm.getByRole('button', { name: 'Применить черновик', exact: true });
  await apply.click();
  await expect(confirm.getByRole('alert')).toContainText('Не удалось сохранить проект');
  await expect(apply).toBeEnabled();
  expect(await savedDocument(page)).toEqual(before);
});

test('multiple uploads select materials up to the six-image limit', async ({ page }) => {
  await open(page);
  const beforeUploads = await page.locator('.ai-material input[data-material^="asset:"]').count();
  const uploads = await page.evaluate(() =>
    [0, 1, 2].map((i) => {
      const c = document.createElement('canvas');
      c.width = c.height = 2;
      c.getContext('2d')!.fillStyle = `rgb(${i * 100},10,20)`;
      c.getContext('2d')!.fillRect(0, 0, 2, 2);
      return c.toDataURL().split(',')[1];
    }),
  );
  await page.locator('input[name=upload]').setInputFiles(
    uploads.map((data, i) => ({
      name: `image-${i}.png`,
      mimeType: 'image/png',
      buffer: Buffer.from(data, 'base64'),
    })),
  );
  await expect(page.locator('.ai-material input[data-material^="asset:"]')).toHaveCount(
    beforeUploads + 3,
  );
  await expect(page.locator('[data-material-count]')).toHaveText('3 из 6');
  await page.locator('.ai-library-materials>summary').click();
  const brandMaterials = page.locator(
    '.ai-material input[data-material]:not([data-material^="asset:"])',
  );
  expect(await brandMaterials.count()).toBeGreaterThan(3);
  for (let index = 0; index < 3; index++) await brandMaterials.nth(index).check();
  await expect(page.locator('[data-material-count]')).toHaveText('6 из 6');
  const last = brandMaterials.nth(3);
  await last.click();
  await expect(last).not.toBeChecked();
  await expect(page.locator('.ai-progress')).toContainText('не более шести');
});

test('opening the assistant always starts at context and restoring a result or outline is explicit', async ({
  page,
}) => {
  await open(page);
  let calls = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/api/ai/generate')) calls++;
  });
  const before = await savedDocument(page);
  await outlineAI(page);
  await page.locator('[data-close]').click();
  await page.getByRole('button', { name: 'Создать с ИИ', exact: true }).click();
  await expect(page.locator('.ai-restored')).toBeVisible();
  await expect(page.locator('.ai-dialog')).toHaveAttribute('data-step', '0');
  await expect(page.locator('.ai-plan-pane')).toBeHidden();
  const previousCalls = calls;
  await resumeAIDraft(page);
  await expect(page.locator('.ai-dialog')).toHaveAttribute('data-step', '1');
  expect(calls).toBe(previousCalls);
  await page.locator('[data-resume]').click();
  await expect(page.locator('.ai-preview')).toBeVisible();
  await expect(page.locator('.ai-save')).toHaveText('Черновик сохранён в браузере');
  await page.locator('[data-close]').click();
  await page.getByRole('button', { name: 'Создать с ИИ', exact: true }).click();
  await expect(page.locator('.ai-dialog')).toHaveAttribute('data-step', '0');
  await expect(page.locator('.ai-result')).toBeHidden();
  await expect(page.locator('.ai-restored')).toBeVisible();
  const generatedCalls = calls;
  await resumeAIDraft(page);
  await expect(page.locator('.ai-preview')).toBeVisible();
  expect(calls).toBe(generatedCalls);
  expect(await savedDocument(page)).toEqual(before);
});

test('the result structure can be edited and regenerated, and single slides have navigation controls', async ({
  page,
}) => {
  await open(page);
  await fillAIDraft(page);
  await page.locator('[data-plan]').click();
  await page.getByRole('textbox', { name: 'Заголовок 1', exact: true }).fill('Проекты в браузере');
  await page.getByRole('textbox', { name: 'Заголовок 1', exact: true }).blur();
  await expect(page.locator('[data-resume]')).toBeEnabled();
  await page.locator('[data-resume]').click();
  await expect(page.locator('.ai-preview')).toContainText('Проекты в браузере');
  await page.locator('.ai-dialog [data-step="0"]').click();
  await chooseAITarget(page, 'presentation');
  await page.getByLabel('Количество', { exact: true }).fill('2');
  await fillAIDraft(page);
  await expect(page.locator('.ai-nav-thumbnail')).toHaveCount(2);
  await page.locator('.ai-slide-card').first().click();
  await expect(page.locator('[data-slide-position]')).toHaveText('1 / 2');
  await expect(page.locator('[data-prev-slide]')).toBeDisabled();
  await page.locator('[data-next-slide]').click();
  await expect(page.locator('[data-slide-position]')).toHaveText('2 / 2');
  await expect(page.locator('[data-next-slide]')).toBeDisabled();
});

test('connection opens in its own dialog and selected uploads remain editable inline', async ({
  page,
}) => {
  await open(page);
  await page.locator('[data-diagnostics]').click();
  const connection = page.getByRole('dialog', { name: 'Подключение к ИИ', exact: true });
  await expect(connection).toBeVisible();
  expect((await connection.boundingBox())?.height).toBeLessThan(400);
  await expect(connection).toContainText('ИИ готов');
  await connection.getByRole('button', { name: 'Понятно', exact: true }).click();
  const data = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    return c.toDataURL().split(',')[1];
  });
  await page.locator('input[name=upload]').setInputFiles({
    name: 'inline.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data, 'base64'),
  });
  const selected = page.locator('.ai-selected-asset');
  await expect(selected).toHaveCount(1);
  const description = selected.getByRole('textbox');
  await description.fill('Обложка нового проекта');
  await expect(description).toHaveValue('Обложка нового проекта');
  await description.blur();
  await selected.getByRole('button', { name: 'Убрать материал inline.png', exact: true }).click();
  await expect(selected).toHaveCount(0);
});

test('continuing a stopped document keeps completed sections', async ({ page }) => {
  await open(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let contentCalls = 0,
    blocked = false;
  await page.route('**/api/ai/generate', async (route) => {
    const request = route.request().postDataJSON();
    if (!request.format.properties.sections && ++contentCalls === 2) {
      blocked = true;
      await gate;
      try {
        await route.fallback();
      } catch {}
      return;
    }
    await route.fallback();
  });
  await chooseAITarget(page, 'page');
  await page.getByLabel('Количество', { exact: true }).fill('2');
  await outlineAI(page);
  await page.locator('[data-resume]').click();
  await expect.poll(() => blocked).toBe(true);
  await page.locator('[data-cancel]').click();
  await expect(page.locator('.ai-progress')).toContainText('отменена');
  release();
  const firstId = await page.evaluate(async () => {
    const storage = await import('/apps/editor/src/storage.ts' as string);
    return (await storage.loadDraftSetting()).sections[0].id;
  });
  await page.locator('[data-resume]').click();
  await expect(page.locator('.ai-progress')).toContainText('Черновик готов');
  expect(
    await page.evaluate(async () => {
      const storage = await import('/apps/editor/src/storage.ts' as string);
      return (await storage.loadDraftSetting()).sections[0].id;
    }),
  ).toBe(firstId);
});

test('single section uses the structure stage and restores an unapplied draft with review required', async ({
  page,
}) => {
  await open(page);
  const before = await savedDocument(page);
  await fillAIDraft(page);
  expect(await savedDocument(page)).toEqual(before);
  const heading = page.locator('.ai-preview [contenteditable]').first();
  await heading.click();
  await heading.fill('Проекты в браузере');
  await heading.blur();
  await expect(page.locator('.ai-save')).toHaveText('Черновик сохранён в браузере');
  await page.reload();
  await page.getByRole('button', { name: 'Создать с ИИ', exact: true }).click();
  await resumeAIDraft(page);
  await expect(page.locator('.ai-preview')).toContainText('Проекты в браузере');
  await expect(page.locator('[data-apply]')).toBeDisabled();
  await reviewAndApplyAI(page);
  await expect(page.locator('.ai-dialog')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveClass(/ai-open/);
  await expect
    .poll(async () => (await savedDocument(page)).pages.length)
    .toBe(before.pages.length + 1);
});

test('changed context invalidates continuation until a new structure is generated', async ({
  page,
}) => {
  await open(page);
  await outlineAI(page);
  await page.locator('[data-context]').click();
  await page.getByLabel('Запрос', { exact: true }).fill('Расскажи про экспорт готовых сайтов');
  await expect(page.locator('[data-step="1"]')).toBeDisabled();
  await expect(page.locator('[data-create-outline]')).toBeEnabled();
  await outlineAI(page);
  await expect(page.locator('[data-resume]')).toBeEnabled();
  await expect(page.locator('[data-summary-prompt]')).toHaveText(
    'Расскажи про экспорт готовых сайтов',
  );
});

test('slides have a grid, individual preview and inline text editing', async ({
  page,
}, info) => {
  await open(page);
  await chooseAITarget(page, 'presentation');
  await page.getByLabel('Количество', { exact: true }).fill('2');
  await fillAIDraft(page);
  await expect(page.locator('.ai-slide-card')).toHaveCount(2);
  await capture(page, 'slides-grid', info.project.name);
  await page.locator('.ai-slide-card').last().click();
  await expect(page.locator('.ai-preview')).toBeVisible();
  await expect(page.locator('.ai-preview .af-slide')).toHaveCount(1);
  const text = page.locator('.ai-preview .inline-editable').first();
  await text.click();
  await expect(text).toBeFocused();
  await expect(text).toHaveJSProperty('isContentEditable', true);
});

test('context, structure and result fit mobile and desktop with accessible review controls', async ({
  page,
}, info) => {
  await open(page);
  const assistant = page.locator('.ai-dialog');
  async function inspect(stage: string) {
    for (const [width, height] of [
      [1440, 1000],
      [390, 844],
      [320, 568],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      for (const region of [assistant, assistant.locator('.ai-workspace')])
        expect(await region.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1);
      for (const control of [
        assistant.locator('[data-close]'),
        assistant.locator('.ai-footer button:visible').last(),
      ]) {
        await expect(control).toBeInViewport();
        expect(
          await control.evaluate((n) => {
            const b = n.getBoundingClientRect();
            return n.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
          }),
        ).toBe(true);
      }
      await capture(page, `${stage}-${width}x${height}`, info.project.name);
      if (width <= 390) {
        await page.evaluate(axe.source);
        expect(
          await assistant.evaluate(async (n) =>
            (await (window as any).axe.run(n)).violations.map((v: any) => ({
              id: v.id,
              targets: v.nodes.map((n: any) => n.target),
            })),
          ),
        ).toEqual([]);
      }
    }
    await page.evaluate(axe.source);
    expect(
      await assistant.evaluate(async (n) =>
        (await (window as any).axe.run(n)).violations.map((v: any) => ({
          id: v.id,
          targets: v.nodes.map((n: any) => n.target),
        })),
      ),
    ).toEqual([]);
  }
  await inspect('context');
  await outlineAI(page);
  await inspect('structure');
  await page.locator('[data-resume]').click();
  await expect(page.locator('.ai-progress')).toContainText('Черновик готов');
  await inspect('result');
});
