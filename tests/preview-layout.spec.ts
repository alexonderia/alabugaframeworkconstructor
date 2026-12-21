import { test, expect } from '@playwright/test';
import { openEditor } from './open-editor';

test('desktop preview preserves the authoring frame and text wrapping when the window resizes', async ({
  page,
}) => {
  await openEditor(page);
  const id = await page.evaluate(async () => {
    const storage = await import('/apps/editor/src/storage.ts' as string);
    const templates = await import('/apps/editor/src/templates.ts' as string);
    const id = crypto.randomUUID();
    await storage.saveProject(
      id,
      templates.createDocumentFromTemplate('page', 'document/page/showcase'),
    );
    return id;
  });
  await page.evaluate((id) => {
    location.hash = '/edit/' + id;
  }, id);
  const heading = page.locator('#canvas .af-page').nth(1).locator('.af-title').first();
  await expect(heading).toBeVisible();
  await expect(heading).toContainText('Сильная идея.');
  await expect(heading.locator('.inline-editable')).toBeVisible();
  await heading.evaluate(async (node) => {
    const text = node.querySelector('.inline-editable')!;
    const style = getComputedStyle(text);
    await document.fonts.load(`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`);
    await document.fonts.ready;
  });
  const original = await heading.evaluate((node) => ({
    width: (node as HTMLElement).offsetWidth,
    height: (node as HTMLElement).offsetHeight,
  }));
  await page.locator('#preview').click();
  const frame = page.frameLocator('.project-preview iframe');
  const previewHeading = frame.locator('.af-page').nth(1).locator('.af-title').first();
  await expect(previewHeading).toBeVisible();
  for (const width of [1440, 1100]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect
      .poll(() =>
        previewHeading.evaluate(async (node) => {
          await document.fonts.ready;
          return {
            width: (node as HTMLElement).offsetWidth,
            height: (node as HTMLElement).offsetHeight,
          };
        }),
      )
      .toEqual(original);
    const overflow = await page
      .locator('.project-preview iframe')
      .evaluate(
        (node) => node.getBoundingClientRect().right > document.documentElement.clientWidth,
      );
    expect(overflow).toBe(false);
    for (const section of await frame.locator('.af-page').all()) {
      await expect(section).toHaveCSS('border-top-width', '0px');
      await expect(section).toHaveCSS('border-bottom-width', '0px');
    }
    const footer = frame.locator('.af-section--footer');
    await expect(footer).toHaveCSS('border-top-width', '0px');
    expect(
      await footer.evaluate((node) => {
        const previous = node.previousElementSibling!;
        return Math.abs(node.getBoundingClientRect().top - previous.getBoundingClientRect().bottom);
      }),
    ).toBeLessThan(1);
  }
  for (const [label, width] of [
    ['Планшет', 768],
    ['Телефон', 390],
  ] as const) {
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect.poll(() => frame.locator('body').evaluate(() => innerWidth)).toBe(width);
  }
  await page.getByRole('button', { name: 'Компьютер', exact: true }).click();
  await expect
    .poll(() =>
      previewHeading.evaluate((node) => ({
        width: (node as HTMLElement).offsetWidth,
        height: (node as HTMLElement).offsetHeight,
      })),
    )
    .toEqual(original);
});
