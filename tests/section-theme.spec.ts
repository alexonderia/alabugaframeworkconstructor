import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';

test('section theme inherits on canvas, after reload, in preview and standalone export', async ({
  page,
  context,
}, info) => {
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'section-theme.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        schemaVersion: 3,
        kind: 'page',
        title: 'Section theme',
        templateInfo: {
          sectionStyles: {
            themed: {
              background: '#112233',
              body: 22,
              heading: 48,
              color: '#ffffff',
              padding: 'compact',
            },
          },
        },
        pages: [
          {
            id: 'themed',
            title: '',
            grid: { columns: 12, rowHeight: 64, gap: 16 },
            appearance: { theme: 'contrast', layout: 'flow' },
            widgets: [
              {
                id: 'automatic',
                type: 'text',
                title: '',
                position: { col: 1, row: 1, width: 6, height: 4 },
                content: [{ type: 'paragraph', text: 'Inherited text', dropCap: false }],
              },
              {
                id: 'manual',
                type: 'text',
                title: '',
                position: { col: 7, row: 1, width: 6, height: 4 },
                textStyle: { size: 24, color: '#abcdef' },
                content: [{ type: 'paragraph', text: 'Manual text', dropCap: false }],
              },
            ],
          },
        ],
      }),
    ),
  });
  const inherited = page.locator('#canvas [data-widget-id=automatic] .af-prose>p');
  await expect(inherited).toHaveCSS('font-size', '22px');
  await expect(inherited).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(page.locator('#canvas [data-widget-id=manual] .af-prose>p')).toHaveCSS(
    'font-size',
    '24px',
  );
  await expect(page.locator('#canvas [data-section-id=themed]')).toHaveCSS(
    'background-color',
    'rgb(17, 34, 51)',
  );
  await page.locator('#page-settings-open').click();
  await page.locator('#section-tab-style').click();
  await expect(page.locator('[data-setting=section-theme-defaults]')).toHaveCount(0);
  await expect(
    page.locator('.section-theme-group legend').filter({ hasText: 'Типографика' }),
  ).toBeVisible();
  const background = page.getByRole('textbox', { name: 'Цвет фона', exact: true });
  await background.fill('oops');
  await expect(background).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Цвет в формате #RRGGBB.', { exact: true }).first()).toBeVisible();
  await expect(page.locator('#canvas [data-section-id=themed]')).toHaveCSS(
    'background-color',
    'rgb(17, 34, 51)',
  );
  await background.fill('#223344');
  await expect(page.getByLabel('Выбрать цвет: Цвет фона', { exact: true })).toHaveValue('#223344');
  await page.getByRole('button', { name: 'Сбросить: Цвет фона', exact: true }).click();
  await expect(page.getByLabel('Выбрать цвет: Цвет фона', { exact: true })).toHaveValue('#000d3c');
  await page.getByRole('spinbutton', { name: 'Основной текст, px', exact: true }).fill('26');
  await expect(inherited).toHaveCSS('font-size', '26px');
  await page.getByRole('spinbutton', { name: 'Основной текст, px', exact: true }).fill('27');
  await expect(inherited).toHaveCSS('font-size', '27px');
  const reset = page.getByRole('button', { name: 'Сбросить: Основной текст, px', exact: true });
  const appearance = await reset.evaluate((button) => {
    const box = button.getBoundingClientRect();
    const shell = button.closest('.af-input-wrap')!.getBoundingClientRect();
    return {
      width: box.width,
      height: box.height,
      radius: parseFloat(getComputedStyle(button).borderRadius),
      icon: button.querySelector('.af-icon')!.getBoundingClientRect().width,
      contained:
        box.left >= shell.left &&
        box.right <= shell.right &&
        box.top >= shell.top &&
        box.bottom <= shell.bottom,
    };
  });
  expect(appearance.width).toBeLessThanOrEqual(24);
  expect(appearance.height).toBeLessThanOrEqual(24);
  expect(appearance.radius).toBeGreaterThanOrEqual(appearance.width / 2);
  expect(appearance.icon).toBeLessThanOrEqual(16);
  expect(appearance.contained).toBe(true);
  await page.getByRole('spinbutton', { name: 'Основной текст, px', exact: true }).fill('999');
  await expect(
    page.getByRole('spinbutton', { name: 'Основной текст, px', exact: true }),
  ).toHaveAttribute('aria-invalid', 'true');
  const error = page.getByText('От 8 до 160; шаг 1.', { exact: true }).filter({ visible: true });
  await expect(error).toBeVisible();
  expect(
    await error.evaluate((node) => parseFloat(getComputedStyle(node).fontSize)),
  ).toBeLessThanOrEqual(12);
  await error.scrollIntoViewIfNeeded();
  await page.locator('.editor-inspector').screenshot({ path: info.outputPath('theme-errors.png') });
  await expect(inherited).toHaveCSS('font-size', '27px');
  await page.getByRole('button', { name: 'Сбросить: Основной текст, px', exact: true }).click();
  await expect(
    page.getByRole('spinbutton', { name: 'Основной текст, px', exact: true }),
  ).toHaveValue('');
  await expect(inherited).not.toHaveCSS('font-size', '27px');
  await page.getByRole('spinbutton', { name: 'Основной текст, px', exact: true }).fill('26');
  await expect(page.locator('#canvas [data-widget-id=manual] .af-prose>p')).toHaveCSS(
    'font-size',
    '24px',
  );
  await background.scrollIntoViewIfNeeded();
  await page
    .locator('.editor-inspector')
    .screenshot({ path: info.outputPath('theme-controls.png') });
  await page
    .getByText('Типографика', { exact: true })
    .evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await page
    .locator('.editor-inspector')
    .screenshot({ path: info.outputPath('theme-typography.png') });
  await page.reload();
  await expect(inherited).toHaveCSS('font-size', '26px');
  await page.locator('#preview').click();
  const frame = page.frameLocator('.document-surface');
  await expect(frame.locator('[data-widget-id=automatic] .af-prose>p')).toHaveCSS(
    'font-size',
    '26px',
  );
  await expect(frame.locator('[data-widget-id=manual] .af-prose>p')).toHaveCSS(
    'color',
    'rgb(171, 205, 239)',
  );
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.locator('#export').click();
  const file = info.outputPath('themed.html');
  await (await download).saveAs(file);
  const offline = await context.newPage();
  await offline.goto(pathToFileURL(file).href);
  await expect(offline.locator('[data-widget-id=automatic] .af-prose>p')).toHaveCSS(
    'font-size',
    '26px',
  );
  await expect(offline.locator('[data-widget-id=manual] .af-prose>p')).toHaveCSS(
    'font-size',
    '24px',
  );
  await offline.close();
});
