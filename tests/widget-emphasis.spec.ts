import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { chooseOption } from './choose-option';
import { savedDocument } from './project-helper';

test('calendar preserves range styling on canvas and exports immediate selection without picker actions', async ({
  page,
  context,
}, info) => {
  await page.goto('/builder/');
  const id = await page.evaluate(async () => {
    const { emptyDocument, createWidget } = await import('/apps/editor/src/model.ts' as string);
    const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
    const doc = emptyDocument('page');
    const calendar = createWidget('calendar', doc, 0);
    calendar.id = 'range-calendar';
    calendar.mode = 'range';
    calendar.range = { start: '2026-09-10', end: '2026-09-17' };
    doc.pages[0].widgets = [calendar];
    const id = crypto.randomUUID();
    await saveProject(id, doc);
    return id;
  });
  await page.evaluate((id) => (location.hash = '/edit/' + id), id);
  const widget = page.locator('#canvas [data-widget-id=range-calendar]');
  const canvasCalendar = widget.locator('.af-calendar');
  await expect(canvasCalendar.locator('.af-calendar__actions')).toHaveCount(0);
  await expect(canvasCalendar.locator('[data-date="2026-09-17"]')).not.toBeDisabled();
  await expect(canvasCalendar.locator('[data-date="2026-09-17"]')).toHaveCSS(
    'background-color',
    'rgb(12, 111, 241)',
  );
  await expect(canvasCalendar.locator('[data-date="2026-09-17"]')).toHaveCSS(
    'color',
    'rgb(255, 255, 255)',
  );
  await expect(canvasCalendar).toHaveCSS('box-shadow', 'rgb(204, 207, 216) 0px 2px 4px 0px');
  await widget.screenshot({ path: info.outputPath('calendar-canvas.png') });
  await canvasCalendar.locator('[data-date="2026-09-12"]').click();
  await expect(widget).toHaveClass(/is-selected/);
  expect((await savedDocument(page)).pages[0].widgets[0].range).toEqual({
    start: '2026-09-10',
    end: '2026-09-17',
  });
  await widget.press('Enter');
  const panel = page.locator('#inspector');
  await panel.getByRole('radio', { name: 'Стиль', exact: true }).locator('..').click();
  await panel.locator('summary').filter({ hasText: 'Выделение объекта' }).click();
  await chooseOption(panel.getByLabel('Выделение объекта', { exact: true }), 'none');
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].style?.emphasis)
    .toBe('none');
  await expect(widget.locator('.af-calendar')).toHaveCSS('box-shadow', 'none');
  await panel.locator('#close-inspector').click();
  await page.reload();
  await expect(widget.locator('.af-calendar')).toHaveAttribute('data-af-emphasis', 'none');
  const download = page.waitForEvent('download');
  await page.locator('#export').click();
  const file = info.outputPath('calendar-emphasis.html');
  await (await download).saveAs(file);
  await page.locator('#preview').click();
  const preview = page.frameLocator('.project-preview iframe');
  await expect(preview.locator('.af-calendar')).toHaveCSS('box-shadow', 'none');
  await expect(preview.locator('.af-calendar__actions')).toHaveCount(0);
  const offline = await context.newPage();
  await offline.goto(pathToFileURL(file).href);
  const calendar = offline.locator('.af-calendar');
  await expect(calendar).toHaveCSS('box-shadow', 'none');
  await expect(calendar.locator('.af-calendar__actions')).toHaveCount(0);
  await calendar.locator('[data-date="2026-09-12"]').click();
  await calendar.locator('[data-date="2026-09-16"]').click();
  await expect(calendar.locator('[data-date="2026-09-12"]')).toHaveAttribute('data-range', 'start');
  await expect(calendar.locator('[data-date="2026-09-16"]')).toHaveAttribute('data-range', 'end');
  await expect(calendar.locator('[data-date="2026-09-16"]')).toHaveCSS(
    'background-color',
    'rgb(12, 111, 241)',
  );
});
