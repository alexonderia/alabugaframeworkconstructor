import { test, expect } from '@playwright/test';
import type { Widget } from '@alabuga/framework/schema';
import { openEditor } from './open-editor';
import { chooseOption } from './choose-option';
import { savedDocument } from './project-helper';

for (const width of [1440, 390]) {
  test(`section dropdowns and motion controls fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await openEditor(page);
    await page.locator('#page-settings-open').click();
    const panel = page.locator('#inspector');
    await chooseOption(panel.getByLabel('Высота секции', { exact: true }), 'fixed');
    const select = panel.getByRole('combobox', { name: 'Высота секции', exact: true });
    expect(
      await select
        .locator('.af-select__value')
        .evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
    ).toBe(true);
    await select.click();
    const options = panel.locator('.af-select-list:popover-open [role=option]');
    await expect(options).toHaveCount(2);
    expect(
      await options.evaluateAll((nodes) =>
        nodes.every((node) => node.scrollWidth <= node.clientWidth + 1),
      ),
    ).toBe(true);
    await select.press('Escape');
    const motion = panel.locator('[data-setting=section-motion]');
    await motion.scrollIntoViewIfNeeded();
    await motion.getByRole('button', { name: 'Последовательное раскрытие', exact: true }).click();
    await expect
      .poll(async () =>
        (await savedDocument(page)).pages[0].widgets.map((widget: Widget) => widget.motion?.step),
      )
      .toEqual([0, 1]);
    await motion.getByRole('button', { name: 'Вместе', exact: true }).click();
    await expect
      .poll(async () =>
        (await savedDocument(page)).pages[0].widgets.map((widget: Widget) => widget.motion?.step),
      )
      .toEqual([0, 0]);
    const overflow = await motion.evaluate((node) => {
      const panel = node.closest('#inspector')!.getBoundingClientRect();
      return [...node.querySelectorAll('button,p,.motion-row,.motion-row-title')].some((child) => {
        const rect = child.getBoundingClientRect();
        return (
          rect.width &&
          (rect.left < panel.left ||
            rect.right > panel.right ||
            child.scrollWidth > child.clientWidth + 1)
        );
      });
    });
    expect(overflow).toBe(false);
    await motion.locator('.motion-row').last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `output/section-motion-${width}.png` });
  });
  test(`section settings keep tabs and groups while editing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await openEditor(page);
    await page.locator('#page-settings-open').click();
    const panel = page.locator('#inspector');
    const properties = panel.getByRole('tab', { name: 'Свойства', exact: true });
    const style = panel.getByRole('tab', { name: 'Стиль', exact: true });
    await expect(properties).toHaveAttribute('aria-selected', 'true');
    await expect(panel.getByRole('combobox', { name: 'Высота секции', exact: true })).toBeVisible();
    await style.click();
    await expect(style).toHaveAttribute('aria-selected', 'true');
    await expect(panel.getByRole('combobox', { name: 'Высота секции', exact: true })).toBeHidden();
    await expect(panel.locator('.advanced-grid')).toBeHidden();
    await chooseOption(panel.getByLabel('Фирменная тема', { exact: true }), 'contrast');
    await expect(style).toHaveAttribute('aria-selected', 'true');
    const background = panel.locator('[data-setting=section-background]');
    await background.locator('summary').click();
    await chooseOption(background.getByLabel('Декор', { exact: true }), 'lines');
    await expect(background).toHaveJSProperty('open', true);
    await properties.click();
    await expect(panel.getByRole('combobox', { name: 'Высота секции', exact: true })).toBeVisible();
    await properties.press('ArrowRight');
    await expect(style).toBeFocused();
    await expect(background).toBeVisible();
    const overflow = await panel
      .locator('input,textarea,[role=combobox],summary')
      .evaluateAll((nodes) => {
        const bounds = document.querySelector('#inspector')!.getBoundingClientRect();
        return nodes
          .filter((node) => node.getClientRects().length)
          .some((node) => {
            const rect = node.getBoundingClientRect();
            return rect.width > 0 && (rect.left < bounds.left - 1 || rect.right > bounds.right + 1);
          });
      });
    expect(overflow).toBe(false);
    await style.click();
    await panel.locator('.inspector-body').evaluate((node) => (node.scrollTop = 0));
    await page.screenshot({ path: `output/section-settings-${width}.png` });
  });
}
