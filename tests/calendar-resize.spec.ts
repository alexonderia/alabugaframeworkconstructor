import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { savedDocument } from './project-helper';
const source = JSON.parse(
  await readFile(new URL('./fixtures/audit-links.json', import.meta.url), 'utf8'),
);
test('calendar grows with its block and remains interactive after reload preview and export', async ({
  page,
  context,
}, info) => {
  await page.clock.install({ time: new Date(2026, 11, 17, 12) });
  await page.setViewportSize({ width: 1440, height: 1600 });
  const doc = structuredClone(source);
  doc.pages = [doc.pages[0]];
  doc.pages[0].widgets = [
    {
      id: 'resizable-calendar',
      type: 'calendar',
      date: '2026-12-16',
      title: '',
      position: { col: 1, row: 1, width: 3, height: 4 },
    },
  ];
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'calendar.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  await expect(page.locator('#project-name')).toHaveValue(doc.title);
  const box = page.locator('#canvas [data-widget-id=resizable-calendar]');
  const calendar = box.locator('.af-calendar');
  const day = box.locator('[data-date="2026-12-16"]');
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect(calendar.locator('[aria-current="date"]')).toHaveCount(0);
  await expect
    .poll(async () =>
      Number(
        await calendar.evaluate((n) => getComputedStyle(n).getPropertyValue('--af-calendar-scale')),
      ),
    )
    .toBeGreaterThan(0);
  const before = (await day.boundingBox())!;
  await box.press('Enter');
  await expect(calendar).toHaveAttribute('data-widget-frame', '');
  const frame = box.locator(':scope > .widget-fit-frame');
  await page.locator('#project-name').hover();
  // A selected block retains its frame when the pointer leaves the canvas.
  await expect(box).toHaveClass(/is-selected/);
  await expect(frame).toBeVisible();
  await calendar.hover();
  await expect(frame).toBeVisible();
  await expect(async () => {
    const frameBounds = (await frame.boundingBox())!;
    const calendarBounds = (await calendar.boundingBox())!;
    for (const axis of ['x', 'y', 'width', 'height'] as const)
      expect(Math.abs(frameBounds[axis] - calendarBounds[axis])).toBeLessThan(2);
  }).toPass({ timeout: 3000 });
  await expect(box).toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
  const handle = box.locator('[data-resize-direction=se]');
  await handle.scrollIntoViewIfNeeded();
  const bounds = (await handle.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 220, bounds.y + bounds.height / 2 + 240, {
    steps: 12,
  });
  await page.mouse.up();
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].position.width)
    .toBeGreaterThan(3);
  await expect(box).toHaveAttribute('data-block-resized', '');
  await expect(frame).toBeHidden();
  await calendar.hover();
  await expect(box).not.toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
  await expect
    .poll(async () => (await day.boundingBox())!.width)
    .toBeGreaterThan(before.width * 1.2);
  const enlarged = (await day.boundingBox())!.width;
  await page.locator('#close-inspector').click();
  await page.reload();
  await expect(box).toHaveAttribute('data-block-resized', '');
  await expect.poll(async () => (await day.boundingBox())!.width).toBeGreaterThan(enlarged * 0.95);
  const pending = page.waitForEvent('download');
  await page.locator('#export').click();
  const file = info.outputPath('calendar.html');
  await (await pending).saveAs(file);
  await page.locator('#preview').click();
  const root = page.frameLocator('.project-preview iframe');
  await expect(root.locator('.af-calendar [aria-current="date"]')).toHaveCount(0);
  await expect
    .poll(async () => (await root.locator('[data-date="2026-12-16"]').boundingBox())!.width)
    .toBeGreaterThan(before.width * 1.2);
  await root.locator('[data-date="2026-12-20"]').click();
  await expect(root.locator('[data-date="2026-12-20"]')).toHaveAttribute('aria-pressed', 'true');
  const offline = await context.newPage();
  await offline.goto(pathToFileURL(file).href);
  const exported = offline.locator('.af-calendar');
  await expect
    .poll(async () =>
      Number(
        await exported.evaluate((n) => getComputedStyle(n).getPropertyValue('--af-calendar-scale')),
      ),
    )
    .toBeGreaterThan(1);
  await offline.locator('[data-date="2026-12-20"]').click();
  await expect(offline.locator('[data-date="2026-12-20"]')).toHaveAttribute('aria-pressed', 'true');
  await offline.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(async () =>
      exported.evaluate((n) => {
        const a = n.getBoundingClientRect(),
          b = n.parentElement!.getBoundingClientRect();
        return a.width <= b.width + 1 && a.height <= b.height + 1;
      }),
    )
    .toBe(true);
});
