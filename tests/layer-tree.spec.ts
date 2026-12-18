import { test, expect, type Page } from '@playwright/test';
import { emptyDocument, createWidget } from '../apps/editor/src/model';

async function open(page: Page, kind: 'page' | 'presentation' = 'page') {
  const doc = emptyDocument(kind);
  doc.title = 'Главная';
  const first = doc.pages[0];
  first.id = 'hero';
  first.title = 'Первый экран';
  const title = createWidget('text', doc, 0);
  title.id = 'hero-title';
  title.title = '';
  if (title.type === 'text')
    title.content = [{ type: 'heading', text: 'Единая платформа для команды' }];
  first.widgets.push(title);
  const image = createWidget('image', doc, 0);
  image.id = 'hero-image';
  first.widgets.push(image);
  const second = structuredClone(emptyDocument(kind).pages[0]);
  second.id = 'benefits';
  second.title = 'Преимущества';
  doc.pages.push(second);
  const cards = createWidget('cards', doc, 1);
  cards.id = 'benefit-cards';
  cards.title = '';
  if (cards.type === 'cards')
    cards.items = [
      { title: 'Аналитика', text: 'Метрики и отчёты' },
      { title: 'Согласования', text: 'Работа команды' },
    ];
  second.widgets.push(cards);
  await page.goto('/builder/');
  await page.locator('.product-header input[type=file]').setInputFiles({
    name: 'layers.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  await expect(page.locator('#project-name')).toHaveValue('Главная');
}

test('slides and layers share one searchable tree and a single click enters a nested element', async ({
  page,
}, info) => {
  await open(page);
  const tree = page.getByRole('tree', { name: 'Слои документа' });
  await expect(page.getByRole('tab', { name: 'Слои', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    tree.getByRole('treeitem', { name: 'Страница — Главная', exact: true }),
  ).toBeVisible();
  await expect(tree.locator('[data-layer-id="hero-title"]')).toHaveAttribute('aria-level', '3');
  await expect(page.locator('.outline-pages')).toHaveCount(0);
  await expect(tree.locator('.outline-select')).toHaveCount(2);
  await expect(page.locator('.outline-body')).toHaveCount(1);
  await expect(tree.locator('[data-layer-id="hero-image"]')).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Поиск по слоям' });
  await search.fill('Метрики');
  const card = tree.getByRole('treeitem', { name: 'Карточка — Аналитика', exact: true });
  const description = card.getByRole('treeitem', { name: 'Текст — Описание', exact: true });
  await expect(description).toBeVisible();
  await expect(
    tree.getByRole('treeitem', { name: 'Секция — Преимущества', exact: true }),
  ).toBeVisible();
  await expect(tree.locator('[data-layer-id="hero-title"]')).toHaveCount(0);
  await description.locator(':scope > .layer-tree-row').click();
  const field = page
    .locator('#canvas [data-widget-id="benefit-cards"] .af-feature__text .inline-editable')
    .first();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('data-layer-selected', '');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText('Новые метрики');
  await expect(description).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#canvas [data-widget-id="benefit-cards"]')).toHaveClass(/is-selected/);
  await search.fill('несуществующий слой');
  await expect(page.getByRole('status').filter({ hasText: 'Слои не найдены' })).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(card).toBeVisible();
  await page.screenshot({ path: info.outputPath('hierarchical-layers.png') });
});

test('slide commands stay in the unified list and clicking a slide reveals its elements', async ({
  page,
}) => {
  await open(page, 'presentation');
  const tree = page.getByRole('tree', { name: 'Слои документа' });
  await expect(page.locator('.outline-pages')).toHaveCount(0);
  await expect(tree.locator('.outline-row')).toHaveCount(2);
  await tree.locator('[data-outline-index="1"]').click();
  await expect(page.locator('#pages')).toHaveValue('1');
  await expect(page.locator('#canvas .af-slide--active')).toHaveAttribute(
    'data-section-id',
    'benefits',
  );
  const block = tree.locator('[data-layer-id="benefit-cards"] > .layer-tree-row');
  await block.click();
  await expect(page.locator('#canvas [data-widget-id="benefit-cards"]')).toHaveAttribute(
    'data-layer-selected',
    '',
  );
  let menu = tree.locator('.outline-menu:not([hidden])');
  await menu.locator('summary').click();
  await menu.locator('[data-action=rename]').click();
  const dialog = page.getByRole('dialog', { name: 'Название в структуре', exact: true });
  await dialog.getByRole('textbox').fill('Новая подпись');
  await dialog.getByRole('button', { name: 'Сохранить название', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(tree.locator('[data-outline-index="1"]')).toContainText('Новая подпись');
  menu = tree.locator('.outline-menu:not([hidden])');
  await expect(menu.locator('summary')).toBeFocused();
  await menu.locator('summary').click();
  await menu.locator('[data-action=copy]').click();
  await expect(tree.locator('.outline-row')).toHaveCount(3);
  await expect(page.locator('#pages')).toHaveValue('2');
  await menu.locator('summary').click();
  await menu.locator('[data-action=up]').click();
  await expect(page.locator('#pages')).toHaveValue('1');
  await menu.locator('summary').click();
  await menu.locator('[data-action=delete]').click();
  await expect(tree.locator('.outline-row')).toHaveCount(2);
  await page.locator('#undo').click();
  await expect(tree.locator('.outline-row')).toHaveCount(3);
});

test('tree disclosure and keyboard navigation preserve expansion across selection and tabs', async ({
  page,
}) => {
  await open(page);
  const tree = page.getByRole('tree', { name: 'Слои документа' });
  const section = tree.getByRole('treeitem', { name: 'Секция — Первый экран', exact: true });
  await section.locator(':scope > .layer-tree-row').click();
  await section.press('ArrowLeft');
  await expect(section).toHaveAttribute('aria-expanded', 'false');
  await section.press('ArrowRight');
  await expect(section).toHaveAttribute('aria-expanded', 'true');
  await section.press('ArrowRight');
  const title = tree.locator('[data-layer-id="hero-title"]');
  await expect(title).toBeFocused();
  await title.press(' ');
  await expect(title).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#canvas [data-widget-id="hero-title"]')).toHaveClass(/is-selected/);
  await page.getByRole('tab', { name: 'Библиотека', exact: true }).click();
  await expect(tree).toBeHidden();
  await expect(page.getByRole('searchbox', { name: 'Поиск материалов' })).toBeVisible();
  await expect(page.locator('.outline-pages')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Слои', exact: true }).click();
  await expect(section).toHaveAttribute('aria-expanded', 'true');
  await expect(title).toHaveAttribute('aria-selected', 'true');
  await tree
    .getByRole('treeitem', { name: 'Страница — Главная', exact: true })
    .locator(':scope > .layer-tree-row')
    .click();
  await expect(page.locator('#inspector')).toHaveAttribute('data-inspector-view', 'document');
  await expect(
    tree.getByRole('treeitem', { name: 'Страница — Главная', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
});

test('canvas selection reveals its layer and the tree remains usable on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.locator('.mobile-editor-actions .outline-toggle').click();
  const search = page.getByRole('searchbox', { name: 'Поиск по слоям' });
  await expect(search).toBeVisible();
  await search.fill('Единая');
  const title = page
    .getByRole('tree', { name: 'Слои документа' })
    .locator('[data-layer-id="hero-title"]');
  await expect(title).toBeVisible();
  await title.locator(':scope > .layer-tree-row').click();
  await expect(page.locator('#canvas [data-widget-id="hero-title"]')).toHaveClass(/is-selected/);
  await expect(
    page.locator('#canvas [data-widget-id="hero-title"] .inline-editable'),
  ).toBeFocused();
  await expect(page.locator('#inspector')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
