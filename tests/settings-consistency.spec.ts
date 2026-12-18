import { test, expect } from '@playwright/test';
import { chooseOption } from './choose-option';
import { savedDocument } from './project-helper';

for (const kind of ['page', 'presentation'] as const) {
  for (const width of [1440, 390]) {
    test(`${kind}: section and element groups share styling at ${width}px`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('/builder/');
      const id = await page.evaluate(async (kind) => {
        const { emptyDocument, createWidget } = await import('/apps/editor/src/model.ts' as string);
        const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
        const doc = emptyDocument(kind);
        const widget = createWidget('button', doc, 0);
        widget.id = 'style-button';
        doc.pages[0].widgets = [widget];
        const id = crypto.randomUUID();
        await saveProject(id, doc);
        return id;
      }, kind);
      await page.evaluate((id) => (location.hash = '/edit/' + id), id);
      await page.locator('#page-settings-open').click();
      const panel = page.locator('#inspector');
      await expect(panel).toHaveAttribute('data-compact-settings', '');
      const summaryStyle = (node: Element) => {
        const title = node.querySelector('.settings-group-title')!;
        const style = getComputedStyle(title);
        return { size: style.fontSize, weight: style.fontWeight, color: style.color };
      };
      const baseline = await panel
        .locator('.section-property-group > summary')
        .first()
        .evaluate(summaryStyle);
      if (kind === 'presentation') {
        await panel.getByRole('tab', { name: 'Оформление', exact: true }).click();
        await panel.locator('[data-setting=slide-background] > summary').click();
        await expect(panel.getByRole('combobox', { name: 'Декор', exact: true })).toBeVisible();
        await page.screenshot({ path: info.outputPath('slide-settings.png') });
      }
      await panel.locator('#close-inspector').click();
      await page.locator('#canvas [data-widget-id=style-button]').press('Enter');
      const geometry = panel.locator('[data-setting=geometry] > summary');
      await expect(geometry).toBeVisible();
      expect(await geometry.evaluate(summaryStyle)).toEqual(baseline);
      await geometry.click();
      await expect(panel.locator('[data-setting=geometry]')).toHaveJSProperty('open', false);
      await panel.locator('[data-setting=content] > summary').click();
      await panel.getByRole('textbox', { name: 'Текст кнопки', exact: true }).fill('Новая подпись');
      await expect
        .poll(async () => (await savedDocument(page)).pages[0].widgets[0].label)
        .toBe('Новая подпись');
      await panel.getByRole('radio', { name: 'Стиль', exact: true }).locator('..').click();
      await expect(panel.locator('.property-group[data-setting=style] > summary')).toBeVisible();
      await chooseOption(panel.getByLabel('Пресет оформления', { exact: true }), 'card');
      await expect(panel.locator('.property-group[data-setting=geometry]')).toHaveJSProperty(
        'open',
        false,
      );
      await panel.locator('summary').filter({ hasText: 'Выделение объекта' }).click();
      await chooseOption(panel.getByLabel('Выделение объекта', { exact: true }), 'outline');
      await expect
        .poll(async () => (await savedDocument(page)).pages[0].widgets[0].style?.emphasis)
        .toBe('outline');
      await panel
        .locator('summary')
        .filter({ hasText: /^Заливка$/ })
        .click();
      await panel.getByRole('checkbox', { name: 'Свой фон блока', exact: true }).check();
      await panel.getByRole('textbox', { name: 'Фон блока', exact: true }).fill('#123456');
      await panel
        .getByRole('spinbutton', { name: 'Непрозрачность фона, %', exact: true })
        .fill('50');
      await expect
        .poll(async () => (await savedDocument(page)).pages[0].widgets[0].style?.background)
        .toBe('#12345680');
      await page.screenshot({ path: info.outputPath('fill-settings.png') });
      await panel.getByRole('button', { name: 'Сбросить фон', exact: true }).click();
      await expect
        .poll(async () => (await savedDocument(page)).pages[0].widgets[0].style?.background)
        .toBeUndefined();
      await expect(panel.getByRole('textbox', { name: 'Фон блока', exact: true })).toBeDisabled();
      const bounds = (await panel.boundingBox())!;
      const overflow = await panel.locator('input,textarea,[role=combobox],summary').evaluateAll(
        (nodes, bounds) =>
          nodes
            .filter((node) => node.getClientRects().length)
            .some((node) => {
              const rect = node.getBoundingClientRect();
              return rect.left < bounds.x - 1 || rect.right > bounds.x + bounds.width + 1;
            }),
        bounds,
      );
      expect(overflow).toBe(false);
      await page.screenshot({ path: info.outputPath('element-settings.png') });
    });
  }
}
