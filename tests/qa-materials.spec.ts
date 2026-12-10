import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { openBlockCatalog } from './block-catalog-helper';
import { savedDocument } from './project-helper';

const manifest = JSON.parse(
  await readFile(
    new URL('../node_modules/@alabuga/framework/dist/assets/brand/manifest.json', import.meta.url),
    'utf8',
  ),
);
const materials = manifest.assets.filter((asset: { url?: string }) => asset.url) as {
  id: string;
  name: string;
  url: string;
}[];

for (const material of materials) {
  test(`BUG-16: ${material.name} renders completely after insertion, reload and HTML export`, async ({
    page,
    context,
  }, info) => {
    await page.goto('/builder/');
    await page.locator('.product-header input[type=file]').setInputFiles({
      name: 'qa-material.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          schemaVersion: 3,
          kind: 'page',
          title: 'Проверка материала',
          pages: [
            {
              id: 'material-page',
              title: '',
              grid: { columns: 12, rowHeight: 64, gap: 16 },
              widgets: [],
            },
          ],
        }),
      ),
    });
    await expect(page.locator('#project-name')).toHaveValue('Проверка материала');
    await openBlockCatalog(page);
    const catalog = page.locator('#catalog');
    await catalog.locator('#catalog-materials').click();
    await expect(catalog.locator('.asset-picker [role=status]')).toHaveText('Материалы загружены.');
    await expect(catalog.locator('.asset-card')).toHaveCount(materials.length);
    await catalog
      .getByRole('searchbox', { name: 'Поиск материалов', exact: true })
      .fill(material.name);
    const card = catalog.locator(`[data-asset-id="${material.id}"]`);
    await expect
      .poll(() =>
        card
          .locator('img')
          .evaluate(
            (img) =>
              (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
          ),
      )
      .toBe(true);
    await card.click();
    await catalog.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
    await expect(catalog).toBeHidden();
    const image = page.locator('#canvas img.af-image');
    await expect(image).toHaveCSS('object-fit', 'contain');
    await expect(image).toHaveAttribute('alt', material.name);
    await expect
      .poll(() =>
        image.evaluate(
          (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
        ),
      )
      .toBe(true);
    const stored = await savedDocument(page);
    expect(stored.pages[0].widgets[0]).toMatchObject({
      type: 'image',
      fit: 'contain',
      alt: material.name,
    });
    expect(stored.pages[0].widgets[0].src).toMatch(/^asset:/);
    await page.reload();
    await expect(image).toHaveCSS('object-fit', 'contain');
    await expect
      .poll(() =>
        image.evaluate(
          (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
        ),
      )
      .toBe(true);
    const pending = page.waitForEvent('download');
    await page.locator('#export').click();
    const file = info.outputPath('material.html');
    await (await pending).saveAs(file);
    const offline = await context.newPage();
    await offline.route(/^https?:\/\//, (route) => route.abort());
    await offline.goto(pathToFileURL(file).href);
    const exported = offline.locator('img.af-image');
    await expect(exported).toHaveCSS('object-fit', 'contain');
    await expect(exported).toHaveAttribute('alt', material.name);
    await expect
      .poll(() =>
        exported.evaluate(
          (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
        ),
      )
      .toBe(true);
    await offline.close();
  });
}

test('BUG-16: an older project with an oversized embedded PNG opens without changing the stored asset', async ({
  page,
}) => {
  await page.goto('/builder/');
  const material = materials.find((asset) => asset.name === 'Промышленное производство')!;
  const record = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = new URL(src, location.href).href;
    await image.decode();
    const ratio = Math.min(1, 1600 / image.naturalWidth, 1600 / image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * ratio);
    canvas.height = Math.round(image.naturalHeight * ratio);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/png');
    const id = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data))),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('');
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('alabuga-workspace', 3);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(['assets', 'projects', 'summaries'], 'readwrite');
      tx.objectStore('assets').put({ id, data });
      const document = {
        schemaVersion: 3,
        kind: 'page',
        title: 'Старый материал',
        pages: [
          {
            id: 'legacy-material',
            title: '',
            grid: { columns: 12, rowHeight: 64, gap: 16 },
            widgets: [
              {
                id: 'legacy-image',
                type: 'image',
                title: '',
                src: 'asset:' + id,
                alt: 'Старый материал',
                fit: 'contain',
                position: { col: 1, row: 1, width: 4, height: 4 },
              },
            ],
          },
        ],
      };
      tx.objectStore('projects').put({
        id: 'legacy-material-project',
        title: document.title,
        kind: 'page',
        version: 1,
        updated: Date.now(),
        document,
      });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    database.close();
    return { id, length: data.length };
  }, material.url);
  expect(record.length).toBeGreaterThan(3000000);
  await page.goto('/builder/#/edit/legacy-material-project');
  await expect(page.locator('#project-name')).toHaveValue('Старый материал');
  const image = page.locator('#canvas img.af-image');
  await expect
    .poll(() =>
      image.evaluate(
        (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
      ),
    )
    .toBe(true);
  expect(await image.evaluate((img) => img.getAttribute('src')!.length)).toBeLessThan(3000000);
  const length = await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('alabuga-workspace', 3);
      request.onsuccess = () => resolve(request.result);
    });
    const value = await new Promise<number>((resolve) => {
      const request = db.transaction('assets').objectStore('assets').get(id);
      request.onsuccess = () => resolve(request.result.data.length);
    });
    db.close();
    return value;
  }, record.id);
  expect(length).toBe(record.length);
});
