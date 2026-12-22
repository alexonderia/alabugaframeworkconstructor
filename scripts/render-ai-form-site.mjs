// node --import tsx scripts/render-ai-form-site.mjs
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { templateRegistry, instantiateSection } from '../apps/editor/src/templates.ts';
import { validateDocument } from '@alabuga/framework/schema';
import { exportHTML } from '@alabuga/framework/export';

const output = resolve('artifacts/ai-template-form-site');
await mkdir(output, { recursive: true });
const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'));
const datasetPath = 'tests/fixtures/ai-control-20261130.json';
const dataset = await readJSON(datasetPath);
const request = dataset.cases[5];
const response = await readJSON(resolve(output, 'response.json'));
const catalog = await readJSON('docs/ai-template-forms/catalog.json');
const mappings = await readJSON('docs/ai-template-forms/editor-bindings.json');
assert.equal(request.target, 'page');
assert.equal(response.kind, 'page');
assert.equal(response.status, 'ok');
assert.equal(response.sections.length, request.count);
assert.deepEqual(
  response.sections.map((section) => section.sectionRole),
  ['structure', 'preview', 'export'],
);

// Author/editor settings are kept outside the model's text response.
const editorSettings = {
  structure: { preset: 'contrast', anchor: 'structure', buttonHref: '#preview' },
  preview: { preset: 'light', anchor: 'preview' },
  export: { preset: 'accent', anchor: 'export' },
};
const selectionReasons = {
  structure:
    'Начало сайта знакомит с предложением. Форма hero даёт заголовок, пояснение и переход к проверке плана.',
  preview:
    'Нужно объяснить один вопрос точными командами «Просмотр» и «Телефон». Форма text подходит для заголовка и инструкции без дополнительных шагов.',
  export:
    'Последняя секция закрепляет одну мысль об экспорте. Форма thesis даёт вывод с пояснением без кнопки на несуществующий сервис.',
};
const at = (object, path) => path.reduce((node, key) => node[key], object);
const fieldChecks = [];
const selectedForms = [];
const pages = response.sections.map((fill) => {
  const form = catalog.templates.find((template) => template.id === fill.id);
  const binding = mappings.templates.find((template) => template.id === fill.id);
  const template = templateRegistry.sections.find((template) => template.id === fill.id);
  assert.ok(form && binding && template, fill.id);
  assert.equal(form.kind, 'page');
  assert.equal(form.level, 'section');
  assert.equal(fill.status, 'ok');
  assert.equal(fill.version, form.version);
  assert.equal(fill.version, template.version);
  assert.equal(fill.formVersion, form.formVersion);
  assert.equal(binding.version, fill.version);
  assert.equal(binding.formVersion, fill.formVersion);
  selectedForms.push({
    sectionRole: fill.sectionRole,
    reason: selectionReasons[fill.sectionRole],
    form,
  });
  const fields = form.slots.flatMap((slot) => slot.fields);
  assert.ok(Object.keys(fill.values).every((key) => fields.some((field) => field.key === key)));
  for (const field of fields) {
    const value = fill.values[field.key];
    assert.ok(!field.required || (typeof value === 'string' && value.trim()), field.key);
    assert.ok(value === undefined || typeof value === 'string', field.key);
    assert.ok(value === undefined || Array.from(value).length <= field.maxChars, field.key);
    fieldChecks.push({
      sectionRole: fill.sectionRole,
      key: field.key,
      length: Array.from(value ?? '').length,
      maxChars: field.maxChars,
      passed: true,
    });
  }
  const settings = editorSettings[fill.sectionRole];
  const section = instantiateSection(template, settings.preset);
  section.id = settings.anchor;
  const widgetMap = new Map(
    binding.sections[0].widgets.map((widget) => [widget.role, section.widgets[widget.sourceIndex]]),
  );
  if (settings.buttonHref) {
    const button = widgetMap.get('button-0');
    assert.equal(button.type, 'button');
    button.action = { type: 'link', href: settings.buttonHref };
  }
  const before = structuredClone(section);
  for (const target of binding.fields) {
    const field = fields.find((field) => field.key === target.key);
    const widget = widgetMap.get(target.widgetRole);
    assert.equal(typeof at(widget, target.path), 'string');
    at(widget, target.path.slice(0, -1))[target.path.at(-1)] =
      fill.values[field.key] ?? (field.onMissing === 'clear' ? '' : undefined);
  }
  const restored = structuredClone(section);
  for (const target of binding.fields) {
    const index = binding.sections[0].widgets.find(
      (widget) => widget.role === target.widgetRole,
    ).sourceIndex;
    at(restored.widgets[index], target.path.slice(0, -1))[target.path.at(-1)] = at(
      before.widgets[index],
      target.path,
    );
  }
  assert.deepEqual(restored, before, 'Only declared text fields may change during filling');
  return section;
});
const document = { schemaVersion: 3, kind: 'page', title: response.title, pages };
const validation = validateDocument(document);
assert.ok(validation.success, JSON.stringify(validation.issues));
await writeFile(resolve(output, 'document.json'), JSON.stringify(document, null, 2) + '\n');
await writeFile(
  resolve(output, 'generation-input.json'),
  JSON.stringify(
    {
      dataset: datasetPath,
      label: dataset.label,
      caseNumber: 6,
      request,
      sources: dataset.sources,
      policy: catalog.policy,
      selectedForms,
      editorSettings,
      generatedBy: 'Codex in this conversation',
      responseEnvelope:
        'sections groups three ordinary form responses in dataset order. Each section preserves the form contract and adds sectionRole for document assembly.',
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
      await Promise.all([...document.images].map((image) => image.decode()));
    });
    await page.locator('.af-page').last().waitFor({ state: 'visible' });
    const diagnostics = await page.evaluate(() => ({
      sections: [...document.querySelectorAll('.af-page')].map((section) => ({
        id: section.id,
        text: section.innerText,
        height: section.getBoundingClientRect().height,
      })),
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 2,
      overflow: [...document.querySelectorAll('.af-widget__content')]
        .filter(
          (node) =>
            node.scrollWidth > node.clientWidth + 2 || node.scrollHeight > node.clientHeight + 2,
        )
        .map((node) => ({
          text: node.textContent,
          client: [node.clientWidth, node.clientHeight],
          scroll: [node.scrollWidth, node.scrollHeight],
        })),
      fonts: [...document.fonts]
        .filter((font) => font.status === 'loaded')
        .map((font) => font.family),
    }));
    assert.equal(diagnostics.sections.length, 3);
    assert.equal(diagnostics.horizontalOverflow, false, name);
    assert.deepEqual(diagnostics.overflow, [], name);
    assert.deepEqual(errors, []);
    for (let index = 0; index < response.sections.length; index++)
      for (const value of Object.values(response.sections[index].values))
        assert.ok(diagnostics.sections[index].text.includes(value), `Missing text in ${name}`);
    const link = page.getByRole('link', {
      name: response.sections[0].values['button-0.label'],
      exact: true,
    });
    await link.click();
    assert.equal(new URL(page.url()).hash, '#preview');
    const target = await page.locator('#preview').boundingBox();
    assert.ok(
      target && target.y >= -2 && target.y < height,
      `Anchor must reach preview in ${name}`,
    );
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({
      path: resolve(output, `${name}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    if (name === 'desktop') {
      for (let index = 0; index < response.sections.length; index++)
        await page
          .locator('.af-page')
          .nth(index)
          .screenshot({
            path: resolve(output, `section-${index + 1}.png`),
            animations: 'disabled',
          });
      await page.pdf({
        path: resolve(output, 'site.pdf'),
        printBackground: true,
        preferCSSPageSize: true,
      });
    }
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
      prompt: request.prompt,
      criterion: request.criterion,
      generatedBy: 'Codex in this conversation',
      documentValid: validation.success,
      sectionCount: pages.length,
      fieldChecks,
      checks,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  JSON.stringify({
    output,
    sectionCount: pages.length,
    fieldCount: fieldChecks.length,
    viewports: checks.map((check) => ({
      name: check.name,
      overflow: check.overflow,
      navigationPassed: check.navigationPassed,
    })),
  }),
);
