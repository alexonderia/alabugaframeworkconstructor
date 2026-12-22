// node scripts/build-goal-template-grid-report.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { marked } from 'marked';
import { chromium } from '@playwright/test';
const source = resolve('docs/goal-template-grid-report.ru.md');
const output = resolve('artifacts/goal-template-grid-report');
let body = await marked.parse(await readFile(source, 'utf8'));
let images = 0;
for (const match of [...body.matchAll(/<img src="([^"]+)" alt="([^"]*)"\s*\/?\s*>/g)]) {
  const bytes = await readFile(resolve(dirname(source), match[1]));
  const type = extname(match[1]).slice(1);
  body = body.replace(
    match[0],
    `<img src="data:image/${type};base64,${bytes.toString('base64')}" alt="${match[2]}"><span class="caption">${match[2]}</span>`,
  );
  images++;
}
for (const match of [...body.matchAll(/href="([^"]+)"/g)]) {
  if (!/^(https?:|#)/.test(match[1]))
    body = body.replace(
      match[0],
      `href="${pathToFileURL(resolve(dirname(source), match[1])).href}"`,
    );
}
const html = `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Отчёт — шаблоны и сетка Alabuga Framework</title><style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f9;color:#182034;font:16px/1.55 Arial,sans-serif}main{max-width:1120px;margin:32px auto;padding:48px 60px;background:white;border-top:7px solid #0c6ff1}h1{font-size:30px;line-height:1.2;color:#000d3c;margin:0 0 28px}p{margin:16px 0}p:has(>strong:only-child){margin-top:32px;font-size:21px;color:#000d3c}table{border-collapse:collapse;width:100%;font-size:14px;margin:20px 0}td,th{padding:12px;border:1px solid #d9e1ee;vertical-align:top;text-align:left}th{background:#edf4ff}li{margin:8px 0}img{width:100%;height:auto;border:1px solid #dce3ee}.caption{display:block;font-size:13px;color:#51617b;margin-top:7px}p:has(img){break-inside:avoid;margin:24px 0}a{color:#0956bb}code{font-size:13px;overflow-wrap:anywhere}@page{size:A4;margin:15mm}@media print{body{background:white;font-size:11px;line-height:1.4}main{max-width:none;margin:0;padding:0;border-top:4px solid #0c6ff1}h1{font-size:23px}p:has(>strong:only-child){font-size:16px;margin-top:20px}table{font-size:10px}td,th{padding:7px}img{max-height:120mm;object-fit:contain}.caption{font-size:10px}p:has(img){margin:12px 0}tr{break-inside:avoid}}
</style><main>${body}</main></html>`;
await writeFile(resolve(output, 'report.html'), html);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.route(/^https?:\/\//, (route) => route.abort());
  await page.goto(pathToFileURL(resolve(output, 'report.html')).href);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode()));
  });
  const stats = await page.evaluate(() => ({
    images: document.images.length,
    missing: [...document.images].filter((image) => !image.naturalWidth).length,
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
  }));
  if (stats.images !== 6 || stats.missing || stats.horizontalOverflow)
    throw Error(JSON.stringify(stats));
  await page.pdf({
    path: resolve(output, 'report.pdf'),
    printBackground: true,
    preferCSSPageSize: true,
  });
  await page.screenshot({ path: resolve(output, 'report-preview.png'), animations: 'disabled' });
  console.log(JSON.stringify({ output, embeddedScreenshots: images, ...stats }));
} finally {
  await browser.close();
}
