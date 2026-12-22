// Replay a Codex-generated form response against the actual editor template and renderer.
// node --import tsx scripts/render-ai-form-example.mjs
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';
import { templateRegistry } from '../apps/editor/src/templates.ts';
import { validateDocument } from '@alabuga/framework/schema';
import { exportHTML } from '@alabuga/framework/export';

const require = createRequire(import.meta.url);
const output = resolve('artifacts/ai-template-form-demo');
await mkdir(output, { recursive: true });
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const datasetPath = 'tests/fixtures/ai-control-20261130.json';
const dataset = await json(datasetPath);
const request = dataset.cases[1];
const response = await json(resolve(output, 'response.json'));
const catalog = await json('docs/ai-template-forms/catalog.json');
const form = catalog.templates.find((form) => form.id === response.id);
const bindings = (await json('docs/ai-template-forms/editor-bindings.json')).templates.find(
  (binding) => binding.id === response.id,
);
assert.equal(request.target, 'slide');
assert.equal(form.kind, 'presentation');
assert.equal(response.status, 'ok');
assert.equal(response.version, form.version);
assert.equal(response.formVersion, form.formVersion);
assert.equal(bindings.version, form.version);
assert.equal(bindings.formVersion, form.formVersion);
const fields = form.slots.flatMap((slot) => slot.fields);
assert.ok(
  Object.keys(response.values).every((key) => fields.some((field) => field.key === key)),
  'Unknown response key',
);
const fieldChecks = fields.map((field) => {
  const value = response.values[field.key];
  assert.ok(!field.required || (typeof value === 'string' && value.trim()), field.key);
  assert.ok(value === undefined || typeof value === 'string', field.key);
  assert.ok(value === undefined || Array.from(value).length <= field.maxChars, field.key);
  return {
    key: field.key,
    length: value === undefined ? 0 : Array.from(value).length,
    maxChars: field.maxChars,
    passed: true,
  };
});
const template = templateRegistry.sections.find((template) => template.id === response.id);
assert.equal(template.version, response.version);
const section = template.create();
const before = structuredClone(section);
const widgets = new Map(
  bindings.sections[0].widgets.map((binding) => [
    binding.role,
    section.widgets[binding.sourceIndex],
  ]),
);
const at = (object, path) => path.reduce((value, key) => value[key], object);
for (const binding of bindings.fields) {
  const field = fields.find((field) => field.key === binding.key);
  const widget = widgets.get(binding.widgetRole);
  assert.equal(typeof at(widget, binding.path), 'string');
  at(widget, binding.path.slice(0, -1))[binding.path.at(-1)] =
    response.values[binding.key] ?? (field.onMissing === 'clear' ? '' : undefined);
}
// Verify that the response changed only its declared text fields.
const restored = structuredClone(section);
for (const binding of bindings.fields) {
  const index = bindings.sections[0].widgets.find(
    (widget) => widget.role === binding.widgetRole,
  ).sourceIndex;
  at(restored.widgets[index], binding.path.slice(0, -1))[binding.path.at(-1)] = at(
    before.widgets[index],
    binding.path,
  );
}
assert.deepEqual(restored, before);
const document = {
  schemaVersion: 3,
  kind: 'presentation',
  title: 'Маяк — от структуры занятия к готовому HTML',
  pages: [section],
};
const validated = validateDocument(document);
assert.ok(validated.success, JSON.stringify(validated.issues));
await writeFile(
  resolve(output, 'generation-input.json'),
  JSON.stringify(
    {
      dataset: datasetPath,
      label: dataset.label,
      caseIndex: 1,
      caseNumber: 2,
      request,
      sources: dataset.sources,
      policy: catalog.policy,
      selectedForm: form,
      generatedBy: 'Codex in this conversation',
      selectionReason:
        'Запрошены три последовательных действия на одном слайде. Форма steps содержит ровно три карточки с названиями и пояснениями.',
    },
    null,
    2,
  ) + '\n',
);
await writeFile(resolve(output, 'document.json'), JSON.stringify(document, null, 2) + '\n');

const framework = dirname(require.resolve('@alabuga/framework/standalone.css'));
let css = await readFile(resolve(framework, 'alabuga.css'), 'utf8');
// Inline framework fonts so the exported result opens without a running server.
for (const match of [...css.matchAll(/url\((["']?)([^)'"\s]+\.woff2)\1\)/g)]) {
  const url = match[2];
  if (/^(data:|https?:|#)/.test(url)) continue;
  const bytes = await readFile(resolve(framework, url));
  assert.ok(url.endsWith('.woff2'), `Unexpected resource ${url}`);
  css = css.replace(match[0], `url(data:font/woff2;base64,${bytes.toString('base64')})`);
}
const script = await readFile(resolve(framework, 'alabuga.iife.js'), 'utf8');
const html = await exportHTML(document, { runtime: { css, script } });
const htmlPath = resolve(output, 'result.html');
await writeFile(htmlPath, html);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route(/^https?:\/\//, (route) => route.abort());
  await page.goto(pathToFileURL(htmlPath).href);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode()));
  });
  await page.locator('.af-slide').waitFor({ state: 'visible' });
  const diagnostics = await page.evaluate(() => {
    const texts = [...document.querySelectorAll('.af-widget__content, .af-card')];
    return {
      overflow: texts
        .filter(
          (node) =>
            node.scrollWidth > node.clientWidth + 2 || node.scrollHeight > node.clientHeight + 2,
        )
        .map((node) => ({ className: node.className, text: node.textContent })),
      fonts: [...document.fonts]
        .filter((font) => font.status === 'loaded')
        .map((font) => ({ family: font.family, status: font.status })),
      text: document.querySelector('.af-slide').innerText,
    };
  });
  for (const value of Object.values(response.values))
    assert.ok(diagnostics.text.includes(value), `Missing rendered text ${value}`);
  assert.deepEqual(errors, []);
  assert.deepEqual(diagnostics.overflow, []);
  await page
    .locator('.af-slide')
    .screenshot({ path: resolve(output, 'result.png'), animations: 'disabled' });
  await page.pdf({
    path: resolve(output, 'result.pdf'),
    printBackground: true,
    preferCSSPageSize: true,
  });
  await writeFile(
    resolve(output, 'report.json'),
    JSON.stringify(
      {
        dataset: datasetPath,
        caseNumber: 2,
        prompt: request.prompt,
        template: response.id,
        generatedBy: 'Codex in this conversation',
        fieldChecks,
        documentValid: validated.success,
        layoutUnchanged: true,
        renderer: '@alabuga/framework',
        errors,
        diagnostics,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    JSON.stringify({
      output,
      template: response.id,
      fieldChecks: fieldChecks.length,
      overflow: diagnostics.overflow,
      errors,
      fonts: diagnostics.fonts,
    }),
  );
} finally {
  await browser.close();
}
