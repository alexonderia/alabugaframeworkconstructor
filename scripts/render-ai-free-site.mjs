// node --import tsx scripts/render-ai-free-site.mjs
// A free-form Codex response replay. No JSON-form catalog or binding map is read here.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { getSectionTemplate, instantiateSection } from '../apps/editor/src/templates.ts';
import { validateDocument } from '@alabuga/framework/schema';
import { exportHTML } from '@alabuga/framework/export';

const output = resolve('artifacts/ai-template-free-site');
await mkdir(output, { recursive: true });
const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'));
const datasetPath = 'tests/fixtures/ai-control-20261130.json';
const dataset = await readJSON(datasetPath);
const request = dataset.cases[5];
const response = await readJSON(resolve(output, 'response.json'));
const generatedBy = 'Codex in the existing conversation, not a separate isolated model run';
// Use the same presentation settings for comparing the generated content.
const settings = [
  { anchor: 'structure', preset: 'contrast', href: '#preview' },
  { anchor: 'preview', preset: 'light' },
  { anchor: 'export', preset: 'accent' },
];
assert.equal(response.sections.length, request.count);
const pages = response.sections.map((content, index) => {
  const template = getSectionTemplate('page', content.composition);
  const section = instantiateSection(template, settings[index].preset);
  section.id = settings[index].anchor;
  const text = section.widgets.find((widget) => widget.type === 'text');
  assert.ok(text, 'A text widget is needed to render this free-form response');
  text.content = [
    { type: 'heading', text: content.heading },
    { type: 'paragraph', text: content.text, dropCap: false },
  ];
  const button = section.widgets.find((widget) => widget.type === 'button');
  if (button) {
    button.label = content.button;
    button.action = { type: 'link', href: settings[index].href };
  }
  return section;
});
const document = { schemaVersion: 3, kind: 'page', title: response.title, pages };
const validated = validateDocument(document);
assert.ok(validated.success, JSON.stringify(validated.issues));
const semanticChecks = {
  sectionCount: pages.length === 3,
  structure:
    /структур/i.test(response.sections[0].text) && /задач/i.test(response.sections[0].text),
  previewCommands:
    response.sections[1].text.indexOf('«Просмотр»') >= 0 &&
    response.sections[1].text.indexOf('«Телефон»') >
      response.sections[1].text.indexOf('«Просмотр»'),
  independentHTML:
    /HTML/.test(response.sections[2].text) &&
    /открывается без редактора/.test(response.sections[2].text),
};
assert.ok(Object.values(semanticChecks).every(Boolean));
await writeFile(resolve(output, 'document.json'), JSON.stringify(document, null, 2) + '\n');
await writeFile(
  resolve(output, 'generation-input.json'),
  JSON.stringify(
    {
      dataset: datasetPath,
      caseNumber: 6,
      request: request.prompt,
      sources: dataset.sources,
      generatedBy,
      formCatalogUsed: false,
      bindingMapUsed: false,
      note: 'The actual writing took place in the existing conversation. This input records the intended brief and is not an API request log. Earlier form instructions remain in the conversation context.',
      renderingSettings: settings,
    },
    null,
    2,
  ) + '\n',
);

const require = createRequire(import.meta.url);
const framework = dirname(require.resolve('@alabuga/framework/standalone.css'));
let css = await readFile(resolve(framework, 'alabuga.css'), 'utf8');
for (const match of [...css.matchAll(/url\((["']?)([^)'"\s]+\.woff2)\1\)/g)]) {
  if (/^(data:|https?:|#)/.test(match[2])) continue;
  const bytes = await readFile(resolve(framework, match[2]));
  css = css.replace(match[0], `url(data:font/woff2;base64,${bytes.toString('base64')})`);
}
const script = await readFile(resolve(framework, 'alabuga.iife.js'), 'utf8');
const htmlPath = resolve(output, 'site.html');
await writeFile(htmlPath, await exportHTML(document, { runtime: { css, script } }));
const browser = await chromium.launch();
const checks = [];
try {
  for (const [name, width, height] of [
    ['desktop', 1440, 1000],
    ['tablet', 768, 1024],
    ['mobile', 390, 844],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route(/^https?:\/\//, (route) => route.abort());
    await page.goto(pathToFileURL(htmlPath).href);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await page.locator('.af-page').last().waitFor({ state: 'visible' });
    const diagnostics = await page.evaluate(() => ({
      sections: [...document.querySelectorAll('.af-page')].map((section) => section.innerText),
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 2,
      overflow: [...document.querySelectorAll('.af-widget__content')]
        .filter(
          (node) =>
            node.scrollWidth > node.clientWidth + 2 || node.scrollHeight > node.clientHeight + 2,
        )
        .map((node) => node.textContent),
    }));
    assert.equal(diagnostics.sections.length, 3);
    assert.equal(diagnostics.horizontalOverflow, false, name);
    assert.deepEqual(diagnostics.overflow, [], name);
    assert.deepEqual(errors, []);
    for (let index = 0; index < response.sections.length; index++)
      for (const key of ['heading', 'text'])
        assert.ok(
          diagnostics.sections[index].includes(response.sections[index][key]),
          `Missing ${key} in ${name}`,
        );
    await page.getByRole('link', { name: response.sections[0].button, exact: true }).click();
    assert.equal(new URL(page.url()).hash, '#preview');
    const target = await page.locator('#preview').boundingBox();
    assert.ok(target && target.y >= -2 && target.y < height);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({
      path: resolve(output, `${name}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    if (name === 'desktop')
      await page.pdf({
        path: resolve(output, 'site.pdf'),
        printBackground: true,
        preferCSSPageSize: true,
      });
    checks.push({ name, width, height, errors, ...diagnostics, navigationPassed: true });
    await page.close();
  }
} finally {
  await browser.close();
}
await writeFile(
  resolve(output, 'report.json'),
  JSON.stringify(
    {
      generatedBy,
      documentValid: validated.success,
      criterion: request.criterion,
      semanticChecks,
      checks,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  JSON.stringify({
    output,
    semanticChecks,
    viewports: checks.map((check) => ({
      name: check.name,
      overflow: check.overflow,
      navigationPassed: check.navigationPassed,
    })),
  }),
);
