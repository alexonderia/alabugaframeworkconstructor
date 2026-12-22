import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chooseOption } from './choose-option';
import { openBlockCatalog } from './block-catalog-helper';
import { savedDocument } from './project-helper';

const source = JSON.parse(
  await readFile(new URL('./fixtures/audit-links.json', import.meta.url), 'utf8'),
);
async function open(page: Page, document = structuredClone(source)) {
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'qa-bugs.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(document)),
  });
  await expect(page.locator('#project-name')).toHaveValue(document.title);
}

test('BUG-04: the first drag selects and moves a block in one gesture', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await open(page);
  const box = page.locator('#canvas [data-widget-id=audit-text-a]');
  await expect(box).not.toHaveClass(/is-selected/);
  await box.scrollIntoViewIfNeeded();
  const before = (await savedDocument(page)).pages[0].widgets[0].position;
  const bounds = (await box.boundingBox())!;
  await page.mouse.move(bounds.x + 12, bounds.y + 12);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 70, bounds.y + 95, { steps: 10 });
  await page.mouse.up();
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].position)
    .not.toEqual(before);
  await page.locator('#undo').click();
  expect((await savedDocument(page)).pages[0].widgets[0].position).toEqual(before);
});

test('BUG-04: the first resize commits a pending property edit and changes the size', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await open(page);
  const box = page.locator('#canvas [data-widget-id=audit-text-a]');
  await box.press('Enter');
  const before = (await savedDocument(page)).pages[0].widgets[0].position;
  const handle = box.locator('[data-resize-direction=se]');
  await handle.scrollIntoViewIfNeeded();
  const bounds = (await handle.boundingBox())!;
  // Aim before editing: the pending content edit may replace this handle when applied.
  await page.getByLabel('Текст', { exact: true }).first().fill('Изменено перед жестом');
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 80, bounds.y + bounds.height / 2 + 80, {
    steps: 10,
  });
  await page.mouse.up();
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].position)
    .not.toEqual(before);
  expect((await savedDocument(page)).pages[0].widgets[0].content[0].text).toBe(
    'Изменено перед жестом',
  );
});

test('BUG-06: a block with fractional free geometry duplicates independently', async ({ page }) => {
  const doc = structuredClone(source);
  doc.schemaVersion = 7;
  doc.pages[0].widgets[0].position = { col: 1.2, row: 1.1, width: 3.25, height: 2.4, free: true };
  await open(page, doc);
  const box = page.locator('#canvas [data-widget-id=audit-text-a]');
  await box.click({ position: { x: 8, y: 8 } });
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await savedDocument(page)).pages[0].widgets.length).toBe(3);
  const saved = await savedDocument(page),
    copy = saved.pages[0].widgets.at(-1);
  expect(copy.position).toMatchObject({ width: 3.25, height: 2.4, free: true });
  expect(copy.id).not.toBe('audit-text-a');
  expect(copy.content).toEqual(saved.pages[0].widgets[0].content);
  await page.reload();
  await expect(page.locator('#canvas [data-widget-id]')).toHaveCount(4);
});

test('BUG-10: reopening the catalog resets its scroll position', async ({ page }) => {
  await open(page);
  await openBlockCatalog(page);
  const body = page.locator('#catalog .library-dialog-body');
  await body.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await page.locator('#catalog .palette-button').last().focus();
  expect(await body.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await openBlockCatalog(page);
  await expect.poll(() => body.evaluate((node) => node.scrollTop)).toBe(0);
});

test('BUG-02: centered heading and constrained paragraph share the same center', async ({
  page,
}) => {
  const doc = structuredClone(source),
    section = doc.pages[0],
    text = section.widgets[0];
  section.appearance = {
    theme: 'light',
    spacing: 'normal',
    width: 'wide',
    decoration: 'none',
    focal: 'center',
    shade: 'strong',
    layout: 'fixed',
  };
  section.widgets = [text];
  text.position = { col: 1, row: 1, width: 12, height: 4 };
  text.content = [
    { type: 'heading', text: 'Заголовок' },
    { type: 'paragraph', text: 'Основной текст', dropCap: false },
  ];
  await open(page, doc);
  const box = page.locator('#canvas [data-widget-id=audit-text-a]');
  await box.press('Enter');
  await page.getByRole('radio', { name: 'Стиль', exact: true }).locator('..').click();
  await page
    .getByRole('group', { name: 'Выравнивание текста', exact: true })
    .getByRole('button', { name: 'Центр', exact: true })
    .click();
  const verify = async (target: typeof box) => {
    await expect(target.locator('.af-prose > p')).toHaveCSS('text-align', 'center');
    await expect
      .poll(() =>
        target.evaluate((node) => {
          const prose = node.querySelector('.af-prose')!.getBoundingClientRect();
          const p = node.querySelector('.af-prose > p')!.getBoundingClientRect();
          return Math.abs(p.x + p.width / 2 - prose.x - prose.width / 2);
        }),
      )
      .toBeLessThan(2);
  };
  await verify(box);
  await page.locator('#close-inspector').click();
  await page.locator('#preview').click();
  await verify(
    page.frameLocator('.project-preview iframe').locator('[data-widget-id=audit-text-a]'),
  );
});

test('LINK-01: changing the action exposes a usable target and navigates in preview', async ({
  page,
}) => {
  await open(page);
  const box = page.locator('#canvas [data-widget-id=audit-button]');
  await box.press('Enter');
  await chooseOption(page.getByRole('combobox', { name: 'Действие', exact: true }), 'link');
  await chooseOption(page.getByRole('combobox', { name: 'Действие', exact: true }), 'section');
  await chooseOption(page.getByLabel('Цель действия', { exact: true }), 'audit-b');
  await page.locator('#close-inspector').click();
  await page.locator('#preview').click();
  const url = page.url(),
    frame = page.frameLocator('.project-preview iframe');
  await frame.locator('[data-action-id=audit-button]').click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
  await expect(page).toHaveURL(url);
});

test('BUG-08: sequence animation runs on buttons and tables in preview and export', async ({
  page,
  context,
}, info) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      this.setAttribute('data-qa-animated', 'true');
      return animate.apply(this, args);
    };
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const doc = structuredClone(source);
  doc.pages = [doc.pages[0]];
  doc.pages[0].widgets = [
    doc.pages[0].widgets[1],
    {
      id: 'qa-table',
      type: 'table',
      title: '',
      position: { col: 1, row: 1, width: 4, height: 3 },
      columns: [{ key: 'name', label: 'Название' }],
      rows: [{ name: 'Строка' }],
      pageSize: 5,
    },
  ];
  for (const w of doc.pages[0].widgets)
    w.motion = { effect: 'sequence', speed: 'slow', intensity: 'subtle', step: 0 };
  await open(page, doc);
  await page.locator('#preview').click();
  const frame = page.frameLocator('.project-preview iframe');
  for (const id of ['audit-button', 'qa-table']) {
    await frame.locator(`[data-widget-id=${id}]`).scrollIntoViewIfNeeded();
    await expect(
      frame.locator(
        `[data-widget-id=${id}][data-qa-animated], [data-widget-id=${id}] [data-qa-animated]`,
      ),
    ).not.toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.locator('#export').click();
  const file = info.outputPath('animated.html');
  await (await pending).saveAs(file);
  const offline = await context.newPage();
  await offline.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      this.setAttribute('data-qa-animated', 'true');
      return animate.apply(this, args);
    };
  });
  await offline.emulateMedia({ reducedMotion: 'no-preference' });
  await offline.goto(pathToFileURL(file).href);
  for (const id of ['audit-button', 'qa-table'])
    await expect(
      offline.locator(
        `[data-widget-id=${id}][data-qa-animated], [data-widget-id=${id}] [data-qa-animated]`,
      ),
    ).not.toHaveCount(0);
});

test('BUG-05: a trashed project cannot be opened at its saved preview URL', async ({ page }) => {
  await open(page);
  await page.locator('#preview').click();
  await expect(page.locator('.project-preview iframe')).toBeVisible();
  const url = page.url();
  await page.getByRole('button', { name: '← Проекты', exact: true }).click();
  const card = page
    .locator('.project-card')
    .filter({ has: page.getByRole('heading', { name: source.title, exact: true }) });
  await card.locator('summary').click();
  await card.getByRole('button', { name: 'В корзину', exact: true }).click();
  await expect(page.locator('.product-toast')).toContainText('перемещён в корзину');
  await page.goto(url);
  await expect(page.getByRole('main')).toContainText('Проект в корзине');
  await expect(page.locator('.project-preview iframe')).toHaveCount(0);
});

test('BUG-05: moving a project to trash revokes an already open preview in another tab', async ({
  page,
  context,
}) => {
  await open(page);
  await page.locator('#preview').click();
  await expect(page.locator('.project-preview iframe')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/builder/');
  const card = other
    .locator('.project-card')
    .filter({ has: other.getByRole('heading', { name: source.title, exact: true }) });
  await card.locator('summary').click();
  await card.getByRole('button', { name: 'В корзину', exact: true }).click();
  await expect(page.getByRole('main')).toContainText('Проект в корзине');
  await expect(page.locator('.project-preview iframe')).toHaveCount(0);
  await other.close();
});

test('quick actions update text and preserve geometry', async ({ page }) => {
  await open(page);
  const box = page.locator('#canvas [data-widget-id=audit-text-a]');
  await box.click({ position: { x: 8, y: 8 } });
  const bar = page.locator('.widget-tools[data-controls-for=audit-text-a]');
  await expect(bar.getByRole('button', { name: 'Настройки блока' })).toHaveCount(1);
  const size = bar.getByRole('spinbutton');
  await size.fill('32');
  await size.press('Enter');
  await chooseOption(bar.getByRole('combobox'), 'center');
  await bar.locator('input[type=color]').fill('#123456');
  const widget = (await savedDocument(page)).pages[0].widgets[0];
  expect(widget.textStyle).toMatchObject({ size: 32, align: 'center', color: '#123456' });
  expect(widget.position).toEqual(source.pages[0].widgets[0].position);
});

test('quick actions extend a table without losing its header or merges', async ({ page }) => {
  const doc = structuredClone(source);
  const { id, position } = doc.pages[0].widgets[0];
  doc.pages[0].widgets[0] = {
    id,
    position,
    type: 'table',
    columns: [
      { key: 'a', label: 'A' },
      { key: 'b', label: 'B' },
    ],
    rows: [{ a: 'One', b: '' }],
    headerRows: [[{ label: 'Group', colSpan: 2 }]],
    merges: [{ row: 0, column: 0, rowSpan: 1, colSpan: 2 }],
    pageSize: 10,
  };
  await open(page, doc);
  await page.locator('#canvas [data-widget-id=audit-text-a]').focus();
  const bar = page.locator('.widget-tools[data-controls-for=audit-text-a]');
  await bar.getByRole('button', { name: 'Добавить строку' }).click();
  await bar.getByRole('button', { name: 'Добавить столбец' }).click();
  await chooseOption(bar.getByRole('combobox'), 'right');
  await expect(page.locator('#canvas [data-widget-id=audit-text-a] td').first()).toHaveCSS(
    'text-align',
    'right',
  );
  const table = (await savedDocument(page)).pages[0].widgets[0];
  expect(table.rows).toHaveLength(2);
  expect(table.columns).toHaveLength(3);
  expect(table.headerRows[0]).toHaveLength(2);
  expect(table.merges).toEqual(doc.pages[0].widgets[0].merges);
  expect(table.align).toBe('right');
  await page.locator('#canvas [data-widget-id=audit-text-a] [data-table-cell="body:0:0"]').click();
  const cellPanel = page.locator('#properties');
  await expect(cellPanel.getByRole('textbox', { name: 'Текст ячейки', exact: true })).toBeVisible();
  expect((await page.locator('.editor-inspector').boundingBox())!.width).toBeLessThanOrEqual(300);
  await cellPanel.getByRole('textbox', { name: 'Текст ячейки', exact: true }).fill('Cell only');
  await cellPanel
    .getByRole('spinbutton', { name: 'Размер текста ячейки, px', exact: true })
    .fill('28');
  await expect(
    page.locator('#canvas [data-widget-id=audit-text-a] [data-table-cell="body:0:0"]'),
  ).toHaveCSS('font-size', '28px');
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].rows[0].a)
    .toBe('Cell only');
  await bar.getByRole('button', { name: 'Настройки блока' }).click();
  const inspector = page.locator('#properties');
  await inspector.getByRole('spinbutton', { name: 'Строки таблицы', exact: true }).fill('3');
  await inspector.getByRole('spinbutton', { name: 'Строки таблицы', exact: true }).press('Tab');
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].rows.length)
    .toBe(3);
  await inspector
    .getByRole('group', { name: 'Выбрать размер таблицы', exact: true })
    .getByRole('button', { name: '3 × 2', exact: true })
    .click();
  await expect
    .poll(async () => (await savedDocument(page)).pages[0].widgets[0].rows.length)
    .toBe(2);
  await page.reload();
  await expect(page.locator('#canvas [data-widget-id=audit-text-a] tbody td').first()).toHaveCSS(
    'font-size',
    '28px',
  );
  await expect(
    page.locator('#canvas [data-widget-id=audit-text-a] tbody td').first(),
  ).toContainText('Cell only');
});

test('card controls swap and remove individual cards', async ({ page }) => {
  const doc = structuredClone(source);
  const { id, position } = doc.pages[0].widgets[0];
  const items = ['A', 'B', 'C'].map((title) => ({ title, text: 'Body ' + title }));
  doc.pages[0].widgets[0] = { id, position, type: 'cards', items };
  await open(page, doc);
  const box = page.locator('#canvas [data-widget-id=audit-text-a]');
  const cards = box.locator('.af-feature');
  await cards.first().hover();
  await box.locator('.card-grip').first().dragTo(cards.last());
  await expect(cards.first()).toContainText('Body C');
  await cards.nth(1).hover();
  await box.getByRole('button', { name: 'Удалить карточку 2' }).click();
  await expect(cards).toHaveCount(2);
  const widget = (await savedDocument(page)).pages[0].widgets[0];
  expect(widget.items).toEqual([items[2], items[0]]);
  expect(widget.position).toEqual(position);
  await cards.first().hover();
  await box.getByRole('button', { name: 'Удалить карточку 1' }).click();
  await expect(cards).toHaveCount(1);
  await expect(box.locator('.card-actions')).toHaveCount(0);
});
