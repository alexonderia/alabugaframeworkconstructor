import { test, expect } from '@playwright/test';
import { savedDocument } from './project-helper';

for (const width of [1440, 390]) {
  test(`section settings edit independent device layouts at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/builder/');
    const id = await page.evaluate(async () => {
      const { emptyDocument } = await import('/apps/editor/src/model.ts' as string);
      const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
      const doc = emptyDocument('page');
      doc.pages[0].widgets = [1, 13].map((col, i) => ({
        id: `text-${i}`,
        type: 'text',
        title: `Блок ${i + 1}`,
        position: { col, row: 1, width: 12, height: 2 },
        content: [{ type: 'paragraph', text: 'Текст блока', dropCap: false }],
      }));
      const id = crypto.randomUUID();
      await saveProject(id, doc);
      return id;
    });
    await page.evaluate((id) => (location.hash = '/edit/' + id), id);
    await expect(page.locator('#project-name')).toBeVisible();
    const original = await savedDocument(page);
    await page.locator('#page-settings-open').click();
    const inspector = page.locator('#inspector');
    const screens = inspector.getByRole('group', { name: 'Экран секции', exact: true });
    await expect
      .poll(() =>
        screens
          .locator('button')
          .evaluateAll((buttons) =>
            buttons.every((button) => button.scrollWidth <= button.clientWidth + 1),
          ),
      )
      .toBe(true);
    for (const [device, title, columns, percent, height] of [
      ['tablet', 'Планшет', 6, 75, 240],
      ['mobile', 'Телефон', 2, 50, 180],
    ] as const) {
      await screens.getByRole('button', { name: title, exact: true }).click();
      await expect(screens.getByRole('button', { name: title, exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      const count = inspector.getByLabel('Колонки для этого экрана', { exact: true });
      await count.fill(String(columns));
      await count.press('Tab');
      const block = inspector.locator('[data-responsive-widget=text-0]');
      if (!(await block.evaluate((node) => (node as HTMLDetailsElement).open)))
        await block.locator('summary').click();
      for (const [label, value] of [
        ['Ширина блока, %', percent],
        ['Минимальная высота блока, px', height],
        ['Порядок блока', 2],
      ] as const) {
        const field = block.getByLabel(label, { exact: true });
        await field.fill(String(value));
        await field.press('Tab');
      }
      await expect
        .poll(async () => (await savedDocument(page)).pages[0].widgets[0].responsive[device])
        .toEqual({ width: percent, minHeight: height });
      await expect
        .poll(() =>
          page
            .locator('#canvas .af-panel')
            .evaluate((panel) => getComputedStyle(panel).gridTemplateColumns.split(' ').length),
        )
        .toBe(columns);
      await expect
        .poll(() =>
          page
            .locator('#canvas [data-widget-id=text-0]')
            .evaluate((box) => parseFloat(getComputedStyle(box).minHeight)),
        )
        .toBe(height);
      if (device === 'tablet') {
        await count.fill('0');
        await count.press('Tab');
        await screens.getByRole('button', { name: 'Телефон', exact: true }).click();
        await expect(page.locator('#device')).toHaveValue('tablet');
        await count.fill(String(columns));
        await count.press('Tab');
      }
    }
    await screens.getByRole('button', { name: 'Компьютер', exact: true }).click();
    const saved = await savedDocument(page);
    expect(saved.pages[0].widgets.map((w: { position: unknown }) => w.position)).toEqual(
      original.pages[0].widgets.map((w: { position: unknown }) => w.position),
    );
    expect(saved.pages[0].widgets[0].tabletOrder).toBe(1);
    expect(saved.pages[0].widgets[0].mobileOrder).toBe(1);
    await page.reload();
    await page.locator('#page-settings-open').click();
    await screens.getByRole('button', { name: 'Планшет', exact: true }).click();
    await expect(inspector.getByLabel('Колонки для этого экрана', { exact: true })).toHaveValue(
      '6',
    );
    await page.screenshot({ path: `output/section-responsive-${width}.png` });
    await expect
      .poll(async () => (await savedDocument(page)).pages[0].widgets[0].responsive.mobile)
      .toEqual({ width: 50, minHeight: 180 });
  });
}
