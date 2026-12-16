import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const source = JSON.parse(
  await readFile(new URL('./fixtures/audit-links.json', import.meta.url), 'utf8'),
);
for (const choice of ['default', 'single', 'range', 'range-default'])
  test(`calendar ${choice} persists through reload and HTML`, async ({ page, context }, info) => {
    await context.addInitScript(() => {
      window.addEventListener('af:change', (event: any) => {
        (window as any).calendarSelection = event.detail.value;
      });
    });
    await page.clock.install({ time: new Date(2026, 11, 16, 12) });
    const doc = structuredClone(source);
    doc.pages = [doc.pages[0]];
    const calendar: any = {
      id: 'qa-calendar',
      type: 'calendar',
      title: '',
      position: { col: 1, row: 1, width: 6, height: 4 },
    };
    if (choice === 'single') calendar.date = '2026-11-10';
    if (choice.startsWith('range')) calendar.mode = 'range';
    if (choice === 'range') calendar.range = { start: '2026-11-10', end: '2026-11-13' };
    doc.pages[0].widgets = [calendar];
    await page.goto('/builder/');
    await page
      .locator('.product-header input[type=file]')
      .setInputFiles({
        name: 'qa.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(doc)),
      });
    await expect(page.locator('#project-name')).toHaveValue(doc.title);
    await page.reload();
    const pending = page.waitForEvent('download');
    await page.locator('#export').click();
    const file = info.outputPath('calendar.html');
    await (await pending).saveAs(file);
    await page.locator('#preview').click();
    const root = page.frameLocator('.project-preview iframe');
    const start = choice === 'default' || choice === 'range-default' ? '2026-12-16' : '2026-11-10';
    if (choice.startsWith('range')) {
      await expect(root.locator(`[data-date="${start}"]`)).toHaveAttribute(
        'data-range',
        choice === 'range' ? 'start' : 'single',
      );
      if (choice === 'range')
        await expect(root.locator('[data-date="2026-11-13"]')).toHaveAttribute('data-range', 'end');
      await root.locator(`[data-date="${start}"]`).click();
      const end = start === '2026-11-10' ? '2026-11-14' : '2026-12-20';
      await root.locator(`[data-date="${end}"]`).click();
      await expect(root.locator(`[data-date="${end}"]`)).toHaveAttribute('data-range', 'end');
    } else
      await expect(root.locator(`[data-date="${start}"]`)).toHaveAttribute('aria-pressed', 'true');
    const offline = await context.newPage();
    await offline.clock.install({ time: new Date(2026, 11, 16, 12) });
    await offline.goto(pathToFileURL(file).href);
    await expect(offline.locator(`[data-date="${start}"]`)).toHaveAttribute('aria-pressed', 'true');
  });
for (const target of ['_self', '_blank'])
  test(`link ${target} and block background survive reload preview export`, async ({
    page,
    context,
  }, info) => {
    const doc = structuredClone(source);
    const w = doc.pages[0].widgets[1];
    w.action = { type: 'link', href: 'https://example.com/destination', target };
    w.style = { background: '#12345680' };
    await page.goto('/builder/');
    await page.locator('.product-header input[type=file]').setInputFiles({
      name: 'qa.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(doc)),
    });
    await expect(page.locator('#project-name')).toHaveValue(doc.title);
    await page.reload();
    await expect(page.locator('#canvas [data-widget-id=audit-button]')).toHaveCSS(
      'background-color',
      'rgba(18, 52, 86, 0.5)',
    );
    const pending = page.waitForEvent('download');
    await page.locator('#export').click();
    const file = info.outputPath('site.html');
    await (await pending).saveAs(file);
    await page.locator('#preview').click();
    const frame = page.frameLocator('.project-preview iframe');
    await expect(frame.locator('[data-widget-id=audit-button] a')).toHaveAttribute(
      'target',
      target,
    );
    await expect(frame.locator('[data-widget-id=audit-button]')).toHaveCSS(
      'background-color',
      'rgba(18, 52, 86, 0.5)',
    );
    const offline = await context.newPage();
    await offline.goto(pathToFileURL(file).href);
    await expect(offline.locator('[data-widget-id=audit-button] a')).toHaveAttribute(
      'target',
      target,
    );
    await expect(offline.locator('[data-widget-id=audit-button]')).toHaveCSS(
      'background-color',
      'rgba(18, 52, 86, 0.5)',
    );
  });
test('calendar marks today independently of selected date and updates at midnight', async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 16, 23, 59, 0) });
  const doc = structuredClone(source);
  doc.pages = [doc.pages[0]];
  doc.pages[0].widgets = [
    {
      id: 'qa-calendar',
      type: 'calendar',
      date: '2026-12-15',
      title: '',
      position: { col: 1, row: 1, width: 3, height: 4 },
    },
  ];
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'qa.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  await expect(page.locator('#project-name')).toHaveValue(doc.title);
  await page.locator('#preview').click();
  const root = page.frameLocator('.project-preview iframe');
  await expect(root.locator('[aria-current=date]')).toHaveAttribute('data-date', '2026-12-16');
  await page.clock.fastForward(61000);
  await expect(root.locator('[aria-current=date]')).toHaveAttribute('data-date', '2026-12-17');
});
