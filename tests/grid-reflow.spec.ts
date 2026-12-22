import { test, expect } from '@playwright/test';
import { chooseOption } from './choose-option';
import { savedDocument } from './project-helper';
import { pathToFileURL } from 'node:url';

for (const framed of [false, true]) {
  test(`all blocks reflow inside the selected device (frame: ${framed})`, async ({
    page,
  }, info) => {
    await page.goto('/builder/');
    const id = await page.evaluate(async (framed) => {
      const { emptyDocument } = await import('/apps/editor/src/model.ts' as string);
      const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
      const doc = emptyDocument('page');
      const section = doc.pages[0];
      delete section.appearance;
      if (!framed) {
        delete section.grid.frame;
        delete section.grid.responsive;
      }
      section.widgets = [1, 9, 17].map((col, index) => ({
        id: `block-${index}`,
        type: 'text',
        title: '',
        position: { col, row: 1, width: 8, height: 2 },
        content: [{ type: 'paragraph', text: `Block ${index}`, dropCap: false }],
      }));
      const id = crypto.randomUUID();
      await saveProject(id, doc);
      return id;
    }, framed);
    await page.evaluate((id) => (location.hash = '/edit/' + id), id);
    await expect(page.locator('#project-name')).toBeVisible();
    const original = await savedDocument(page);
    for (const device of ['tablet', 'mobile', 'desktop'] as const) {
      await chooseOption(page.locator('#device'), device);
      if (framed) {
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 1000 });
          await expect
            .poll(() =>
              page
                .locator('#canvas .af-panel')
                .evaluate((panel) => getComputedStyle(panel).gridTemplateColumns.split(' ').length),
            )
            .toBe(device === 'desktop' ? 24 : device === 'tablet' ? 12 : 4);
          await expect
            .poll(() =>
              page.locator('#canvas .af-panel').evaluate((panel) => {
                const columns = getComputedStyle(panel)
                  .gridTemplateColumns.split(' ')
                  .map(parseFloat);
                return Math.max(...columns) - Math.min(...columns);
              }),
            )
            .toBeLessThan(1);
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
      }
      await expect
        .poll(() =>
          page.locator('#canvas .af-panel').evaluate((panel) => {
            const bounds = panel.getBoundingClientRect();
            return Array.from(panel.querySelectorAll<HTMLElement>(':scope > .af-widget')).every(
              (box) => {
                const rect = box.getBoundingClientRect();
                return (
                  rect.width > 0 && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1
                );
              },
            );
          }),
        )
        .toBe(true);
      if (device !== 'desktop') {
        await expect
          .poll(() =>
            page.locator('#canvas .af-panel').evaluate((panel) => {
              const boxes = panel.querySelectorAll('.af-widget');
              return boxes[2].getBoundingClientRect().top > boxes[0].getBoundingClientRect().top;
            }),
          )
          .toBe(true);
      }
    }
    expect(await savedDocument(page)).toEqual(original);
    const download = page.waitForEvent('download');
    await page.locator('#export').click();
    const output = info.outputPath('reflow.html');
    await (await download).saveAs(output);
    await page.goto(pathToFileURL(output).href);
    for (const [width, columns] of [
      [768, 12],
      [390, 4],
      [1440, 24],
    ]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect
        .poll(() =>
          page.locator('.af-page > .af-panel').evaluate((panel) => {
            const bounds = panel.getBoundingClientRect();
            const boxes = Array.from(panel.querySelectorAll(':scope > .af-widget'));
            return {
              columns: getComputedStyle(panel).gridTemplateColumns.split(' ').length,
              contained: boxes.every((box) => {
                const rect = box.getBoundingClientRect();
                return (
                  rect.width > 0 && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1
                );
              }),
              wrapped: boxes[2].getBoundingClientRect().top > boxes[0].getBoundingClientRect().top,
            };
          }),
        )
        .toEqual({ columns, contained: true, wrapped: width < 1024 });
    }
  });
}
