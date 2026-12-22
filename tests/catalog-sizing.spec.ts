import { test, expect } from '@playwright/test';
import { openEditor } from './open-editor';
import { savedDocument } from './project-helper';
import { chooseOption } from './choose-option';
import { pathToFileURL } from 'node:url';

test('dropdowns fit their longest option and remain inside the viewport', async ({ page }) => {
  await openEditor(page);
  await page.locator('.outline-add').click();
  const catalog = page.locator('#catalog');
  const select = catalog.locator('#catalog-category');
  const control = catalog.getByRole('combobox', { name: 'Категория шаблона', exact: true });
  await control.click();
  const list = catalog.locator('.af-select-list:popover-open');
  await expect
    .poll(() =>
      list.evaluate((node) => {
        const r = node.getBoundingClientRect();
        const c = node.parentElement!.querySelector('.af-select__control')!.getBoundingClientRect();
        return r.width > c.width && r.left >= 7 && r.right <= innerWidth - 7;
      }),
    )
    .toBe(true);
  await select.evaluate((node) =>
    (node as HTMLSelectElement).add(
      new Option(
        'Very long dynamically added option that needs more space than the select field',
        'wide',
      ),
    ),
  );
  await expect
    .poll(() => list.evaluate((node) => node.getBoundingClientRect().width))
    .toBeGreaterThan(400);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      list.evaluate((node) => {
        const r = node.getBoundingClientRect();
        return (
          r.width <= 374 &&
          r.left >= 7 &&
          r.right <= innerWidth - 7 &&
          Array.from(node.querySelectorAll<HTMLElement>('[role=option]')).every(
            (option) => option.scrollWidth <= option.clientWidth + 1,
          )
        );
      }),
    )
    .toBe(true);
  await list.getByRole('option', { name: 'Все категории', exact: true }).click();
  await expect(control).toHaveAttribute('aria-expanded', 'false');
});

test('presentation templates insert as editable responsive site sections and retain artwork in HTML', async ({
  page,
}, info) => {
  await openEditor(page);
  await page.locator('.outline-add').click();
  const catalog = page.locator('#catalog');
  const card = catalog.locator('[data-template=ds-cover]');
  await expect(card).toBeVisible();
  await expect(catalog.locator('[data-template^="ds-"]')).toHaveCount(11);
  await card.click();
  await expect(catalog).toBeHidden();
  await expect
    .poll(async () =>
      (await savedDocument(page)).pages.some(
        (s: { composition?: string }) => s.composition === 'ds-cover',
      ),
    )
    .toBe(true);
  const doc = await savedDocument(page);
  expect(doc.kind).toBe('page');
  const section = doc.pages.find((s: { composition?: string }) => s.composition === 'ds-cover');
  expect(section).toBeTruthy();
  const shell = page.locator('#canvas [data-composition=ds-cover]');
  await expect(shell.locator('[data-slot=year]')).toHaveCSS(
    'background-color',
    'rgb(12, 111, 241)',
  );
  const desktop = section.widgets.map((w: { position: unknown }) => w.position);
  for (const [device, columns] of [
    ['tablet', 12],
    ['mobile', 4],
  ] as const) {
    await chooseOption(page.locator('#device'), device);
    await expect
      .poll(() =>
        shell.locator(':scope > .af-panel').evaluate((panel) => {
          const bounds = panel.getBoundingClientRect();
          return {
            columns: getComputedStyle(panel).gridTemplateColumns.split(' ').length,
            contained: Array.from(panel.querySelectorAll(':scope > .af-widget')).every((w) => {
              const r = w.getBoundingClientRect();
              return r.width > 0 && r.left >= bounds.left - 1 && r.right <= bounds.right + 1;
            }),
          };
        }),
      )
      .toEqual({ columns, contained: true });
  }
  expect(
    (await savedDocument(page)).pages
      .find((s: { id: string }) => s.id === section.id)
      .widgets.map((w: { position: unknown }) => w.position),
  ).toEqual(desktop);
  await chooseOption(page.locator('#device'), 'desktop');
  await page.screenshot({ path: info.outputPath('site-presentation-template.png') });
  const download = page.waitForEvent('download');
  await page.locator('#export').click();
  const output = info.outputPath('template.html');
  await (await download).saveAs(output);
  await page.goto(pathToFileURL(output).href);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(page.locator('[data-composition=ds-cover] [data-slot=year]')).toHaveCSS(
    'background-color',
    'rgb(12, 111, 241)',
  );
});

test('all adapted slide layouts fit their content on desktop, tablet and phone', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/builder/');
  const problems = await page.evaluate(async () => {
    const { documentSurface } = await import('/apps/editor/src/document-surface.ts' as string);
    const { sectionTemplates, instantiateSection } = await import(
      '/apps/editor/src/templates.ts' as string
    );
    const { inspectQuality } = await import('/apps/editor/src/quality.ts' as string);
    const host = document.createElement('div');
    host.style.width = '1600px';
    document.body.append(host);
    const found = [];
    try {
      for (const template of sectionTemplates('page').filter((t: { key: string }) =>
        t.key.startsWith('ds-'),
      )) {
        const section = instantiateSection(template);
        const doc = { schemaVersion: 7, kind: 'page', title: template.title, pages: [section] };
        const surface = documentSurface(host, doc, { autoHeight: false });
        try {
          await surface.ready;
          for (const width of [1600, 768, 390]) {
            await surface.setWidth(width);
            for (const issue of inspectQuality(doc, surface.root).filter(
              (i: { blocking: boolean }) => i.blocking,
            ))
              found.push({
                key: template.key,
                width,
                slot: section.widgets.find((w: { id: string }) => w.id === issue.widget)?.slot,
                message: issue.message,
              });
          }
        } finally {
          surface.destroy();
        }
      }
    } finally {
      host.remove();
    }
    return found;
  });
  expect(problems).toEqual([]);
});
