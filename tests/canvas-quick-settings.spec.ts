import { test, expect } from '@playwright/test';
import { openEditor } from './open-editor';

for (const [type, content] of [
  ['text', '.inline-editable'],
  ['image', '.af-image'],
] as const) {
  test(`double clicking ${type} opens its inspector`, async ({ page }) => {
    await openEditor(page);
    const block = page.locator(`#canvas .af-widget--${type}`).first();
    await block
      .locator(content)
      .first()
      .dblclick(type === 'image' ? { position: { x: 10, y: 10 } } : {});
    await expect(page.locator('#inspector')).toBeVisible();
    await expect(block).toHaveClass(/is-selected/);
    await expect(page.locator('#inspector')).toHaveAttribute('data-inspector-view', 'block');
  });
}

for (const grid of [false, true]) {
  test(`resizing shows guides and restores grid visibility ${grid}`, async ({ page }) => {
    await page.addInitScript(
      (grid) =>
        localStorage.setItem(
          'alabuga:block-controls',
          JSON.stringify({ x: 1, y: 1, mode: 'strict', grid }),
        ),
      grid,
    );
    await openEditor(page);
    const block = page.locator('#canvas .af-widget--image').first();
    await block.click();
    const handle = block.locator('[data-resize-direction=se]');
    await handle.scrollIntoViewIfNeeded();
    const bounds = (await handle.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width / 2 + 50, bounds.y + bounds.height / 2 + 40, {
      steps: 5,
    });
    await expect(block).toHaveAttribute('data-block-resizing', '');
    const guides = block
      .locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," af-page ")]')
      .locator(':scope > .canvas-grid-guides');
    await expect(guides).toBeVisible();
    await expect(block).toHaveCSS('outline-style', 'solid');
    await expect(block).not.toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
    await page.mouse.up();
    await expect(block).not.toHaveAttribute('data-block-resizing');
    if (grid) await expect(guides).toBeVisible();
    else await expect(guides).toBeHidden();
  });
}
