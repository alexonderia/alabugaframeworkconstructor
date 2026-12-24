import { test, expect } from '@playwright/test';
import { openEditor } from './open-editor';

test('block hints explain the current layout without clearing selection', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openEditor(page);
  const block = page.locator('#canvas .af-widget--image').first();
  await block.click({ position: { x: 10, y: 10 } });
  const hint = page.locator(
    '.canvas-widget-tools > .widget-tools:not([hidden]) .widget-layout-hint',
  );
  for (const [device, badge, explanation] of [
    ['desktop', '↔ ↕', 'Shift'],
    ['tablet', '↔ ↕', 'Планшет'],
    ['mobile', '↔ ↕', 'Телефон'],
  ]) {
    const button = page.locator(`.editor-device-button[data-device="${device}"]`);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(hint).toContainText(badge);
    await hint.focus();
    await expect(page.locator('.control-hint:popover-open')).toContainText(explanation);
    await hint.press('Escape');
    await expect(page.locator('.control-hint:popover-open')).toHaveCount(0);
    await expect(block).toHaveClass(/is-selected/);
    await expect(block.locator('[data-resize-direction=e]')).toHaveAttribute('data-hint', /ширину/);
    await expect(block.locator('[data-resize-direction=s]')).toHaveAttribute('data-hint', /высоту/);
  }
});

test('resize hints show the live size and return to the movement hint', async ({ page }) => {
  await openEditor(page);
  const block = page.locator('#canvas .af-widget--image').first();
  await block.click({ position: { x: 10, y: 10 } });
  const handle = block.locator('[data-resize-direction=se]');
  await handle.scrollIntoViewIfNeeded();
  const bounds = (await handle.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 40, bounds.y + bounds.height / 2 + 30, {
    steps: 5,
  });
  const hint = page.locator(
    '.canvas-widget-tools > .widget-tools:not([hidden]) .widget-layout-hint',
  );
  await expect(hint).toHaveText(/\d+ × \d+ px/);
  await page.mouse.up();
  await expect(hint).toContainText('↔ ↕');
});
