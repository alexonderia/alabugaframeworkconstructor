import { test, expect } from '@playwright/test';
import { savedDocument } from './project-helper';

for (const width of [1440, 390]) {
  test(`typing keeps inspector information icons and field positions at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 840 });
    await page.goto('/builder/');
    await page
      .locator('.product-header input[type=file]')
      .setInputFiles('tests/fixtures/audit-links.json');
    const block = page.locator('#canvas [data-widget-id="audit-text-a"]');
    await block.press('Enter');
    const panel = page.locator('#inspector');
    await expect(panel.locator('.settings-info').first()).toBeVisible();
    const field =
      width === 390
        ? panel.getByRole('textbox', { name: 'Текст', exact: true }).first()
        : block.locator('[contenteditable]').first();
    await field.focus();
    await field.press('End');
    await panel.locator('.inspector-body').evaluate((body) => (body.scrollTop = 120));
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const tracking = await panel.evaluateHandle((panel) => {
      const body = panel.querySelector('.inspector-body')!;
      const samples: { icons: number; height: number; scroll: number }[] = [];
      let frame = 0;
      const sample = () => {
        samples.push({
          icons: panel.querySelectorAll('.settings-info').length,
          height: body.scrollHeight,
          scroll: body.scrollTop,
        });
        frame = requestAnimationFrame(sample);
      };
      sample();
      return () => {
        cancelAnimationFrame(frame);
        return samples;
      };
    });
    await field.pressSequentially('abc', { delay: 350 });
    await expect
      .poll(async () => (await savedDocument(page)).pages[0].widgets[0].content[0].text)
      .toContain('abc');
    await page.waitForTimeout(400);
    const samples = await tracking.evaluate((stop) => stop());
    expect(Math.min(...samples.map((sample) => sample.icons))).toBe(samples[0].icons);
    expect(
      Math.max(...samples.map((sample) => sample.height)) -
        Math.min(...samples.map((sample) => sample.height)),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.max(...samples.map((sample) => sample.scroll)) -
        Math.min(...samples.map((sample) => sample.scroll)),
    ).toBeLessThanOrEqual(1);
    await expect(field).toBeFocused();
    await panel.locator('.settings-info').first().focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toBeHidden();
    await expect(panel).toBeVisible();
  });
}
