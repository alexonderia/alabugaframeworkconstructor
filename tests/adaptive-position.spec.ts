import { test, expect, type Locator } from '@playwright/test';
import { openEditor } from './open-editor';
import { chooseOption } from './choose-option';
import { savedDocument } from './project-helper';

async function geometry(block: Locator) {
  return block.evaluate((node) => {
    const panel = node.parentElement!,
      p = panel.getBoundingClientRect(),
      r = node.getBoundingClientRect();
    const scale = p.width / panel.clientWidth;
    return {
      x: Math.round((r.left - p.left) / scale),
      y: Math.round((r.top - p.top) / scale),
      width: Math.round(r.width / scale),
      height: Math.round(r.height / scale),
    };
  });
}

test('legacy sections support adaptive movement, cancellation and returning to automatic layout', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'alabuga:block-controls',
      JSON.stringify({ x: 1, y: 1, mode: 'off', grid: false }),
    ),
  );
  await page.goto('/builder/');
  const id = await page.evaluate(async () => {
    const { emptyDocument, createWidget } = await import('/apps/editor/src/model.ts' as string);
    const { saveProject } = await import('/apps/editor/src/storage.ts' as string);
    const document = emptyDocument('page');
    delete document.pages[0].grid.frame;
    delete document.pages[0].grid.responsive;
    document.pages[0].widgets = [createWidget('image', document, 0)];
    const id = crypto.randomUUID();
    await saveProject(id, document);
    return id;
  });
  await page.evaluate((id) => (location.hash = '/edit/' + id), id);
  await chooseOption(page.getByLabel('Размер экрана', { exact: true }), 'mobile');
  const block = page.locator('#canvas .af-widget--image');
  const initial = await geometry(block);
  await block.click({ position: { x: 10, y: 10 } });
  const corner = (await block.locator('[data-resize-direction=se]').boundingBox())!;
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x - 30, corner.y + 30, { steps: 3 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await geometry(block)).toEqual(initial);
  expect((await savedDocument(page)).templateInfo?.adaptiveLayouts).toBeUndefined();
  await block.focus();
  await block.press('ArrowDown');
  await expect.poll(async () => (await geometry(block)).y).toBe(initial.y + 1);
  await block.press('Enter');
  await page.locator('#inspector [data-setting=adaptive] > summary').click();
  await page.getByRole('button', { name: 'Вернуть автокомпоновку секции', exact: true }).click();
  await expect.poll(() => geometry(block)).toEqual(initial);
});

test('adaptive positions are independent and survive undo, reload, preview and HTML', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() =>
    localStorage.setItem(
      'alabuga:block-controls',
      JSON.stringify({ x: 1, y: 1, mode: 'off', grid: false }),
    ),
  );
  await openEditor(page);
  const block = page.locator('#canvas .af-widget--image').first();
  const id = await block.getAttribute('data-widget-id');
  const desktop = await geometry(block);
  const original = (await savedDocument(page)).pages[0].widgets.find(
    (w: { id: string }) => w.id === id,
  ).position;
  await chooseOption(page.getByLabel('Размер экрана', { exact: true }), 'tablet');
  await expect(page.locator('#canvas .af-document--page')).toHaveJSProperty('clientWidth', 768);
  const tablet = await geometry(block);
  await chooseOption(page.getByLabel('Размер экрана', { exact: true }), 'mobile');
  await block.click({ position: { x: 10, y: 10 } });
  const before = await geometry(block);
  const handle = block.locator('[data-resize-direction=se]');
  await handle.scrollIntoViewIfNeeded();
  const corner = (await handle.boundingBox())!;
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + corner.width / 2 - 90, corner.y + corner.height / 2 + 20, {
    steps: 5,
  });
  await page.mouse.up();
  await expect.poll(async () => (await geometry(block)).width).toBeLessThan(before.width - 60);
  const resized = await geometry(block);
  const body = (await block.boundingBox())!;
  await page.mouse.move(body.x + body.width * 0.2, body.y + body.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(body.x + body.width * 0.2 + 20, body.y + body.height * 0.2 + 15, {
    steps: 5,
  });
  await page.mouse.up();
  const dragged = await geometry(block);
  expect(dragged.x).toBe(20);
  expect(dragged.y).toBe(resized.y + 15);
  await block.focus();
  await block.press('ArrowRight');
  const mobile = await geometry(block);
  expect(mobile.x).toBe(21);
  expect(
    (await savedDocument(page)).pages[0].widgets.find((w: { id: string }) => w.id === id).position,
  ).toEqual(original);
  await page.locator('#undo').click();
  await expect.poll(async () => (await geometry(block)).x).toBe(20);
  await page.locator('#redo').click();
  await expect.poll(() => geometry(block)).toEqual(mobile);
  await chooseOption(page.getByLabel('Размер экрана', { exact: true }), 'desktop');
  expect(await geometry(block)).toEqual(desktop);
  await chooseOption(page.getByLabel('Размер экрана', { exact: true }), 'tablet');
  expect(await geometry(block)).toEqual(tablet);
  await block.focus();
  await block.press('ArrowLeft');
  const movedTablet = await geometry(block);
  expect(movedTablet.x).toBe(tablet.x - 1);
  await chooseOption(page.getByLabel('Размер экрана', { exact: true }), 'mobile');
  expect(await geometry(block)).toEqual(mobile);
  await page.reload();
  await expect.poll(() => geometry(block)).toEqual(mobile);
  await block.press('Enter');
  const x = page.getByLabel('X, px', { exact: true });
  await expect(x).toHaveValue('21');
  await x.fill('15');
  await x.press('Tab');
  await expect.poll(async () => (await geometry(block)).x).toBe(15);
  await page.locator('#close-inspector').click();
  const html = await page.evaluate(async () => {
    const storage = await import('/apps/editor/src/storage.ts' as string);
    const { exportHTML } = await import('/apps/editor/src/export.ts' as string);
    const project = await storage.currentProject();
    return exportHTML(project.document);
  });
  const finalMobile = await geometry(block);
  await page.locator('#preview').click();
  const preview = page.frameLocator('.project-preview iframe').locator(`[data-widget-id="${id}"]`);
  await expect(preview).toBeVisible();
  await expect.poll(() => geometry(preview)).toEqual(finalMobile);
  await page.getByRole('button', { name: 'Планшет', exact: true }).click();
  await expect.poll(() => geometry(preview)).toEqual(movedTablet);
  await page.setViewportSize({ width: 500, height: 1000 });
  await expect
    .poll(() =>
      page
        .frameLocator('.project-preview iframe')
        .locator('body')
        .evaluate(() => innerWidth),
    )
    .toBe(768);
  await expect.poll(() => geometry(preview)).toEqual(movedTablet);
  const exported = await context.newPage();
  await exported.setViewportSize({ width: 390, height: 1000 });
  const url = new URL('/adaptive-export.html', page.url()).href;
  await exported.route(url, (route) => route.fulfill({ body: html, contentType: 'text/html' }));
  await exported.goto(url);
  const output = exported.locator(`[data-widget-id="${id}"]`);
  await expect.poll(() => geometry(output)).toEqual(finalMobile);
  await exported.setViewportSize({ width: 768, height: 1000 });
  await expect.poll(() => geometry(output)).toEqual(movedTablet);
  await exported.close();
});
