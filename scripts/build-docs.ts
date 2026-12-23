import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { marked, Marked, type Tokens } from 'marked';
import { loadEnv } from 'vite';
import { docsExample } from './docs-example';

const require = createRequire(import.meta.url);
const manifest = JSON.parse(await readFile('package.json', 'utf8'));
const env = { ...loadEnv('production', process.cwd(), ''), ...process.env };
const frameworkDocsUrl = new URL(env.VITE_FRAMEWORK_DOCS_URL || 'http://127.0.0.1:4391/').href;
const groups = [
  {
    ru: 'Работа в конструкторе',
    en: 'Using the constructor',
    topics: ['start', 'author', 'projects'],
  },
  { ru: 'ИИ и оформление', en: 'AI and design', topics: ['ai', 'slide-fit'] },
  { ru: 'Разработка', en: 'Development', topics: ['architecture', 'development', 'reference'] },
  {
    ru: 'Эксплуатация и качество',
    en: 'Operations and quality',
    topics: ['operations', 'data', 'quality', 'qa-fixes'],
  },
];
export const topics = groups.flatMap((group) => group.topics);

function escapeHtml(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export async function buildDocs(output = 'dist/site/docs') {
  await mkdir(`${output}/assets`, { recursive: true });
  // Content-addressed assets keep cached CSS/JS in step with each generated page.
  async function asset(name: string, extension: string, data: string | Uint8Array) {
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 12);
    const filename = `${name}-${hash}.${extension}`;
    await writeFile(`${output}/assets/${filename}`, data);
    return `../assets/${filename}`;
  }
  const frameworkCss = await asset(
    'alabuga',
    'css',
    await readFile(require.resolve('@alabuga/framework/standalone.css')),
  );
  const runtimeJs = await asset(
    'alabuga.iife',
    'js',
    await readFile(require.resolve('@alabuga/framework/standalone.js')),
  );
  const docsCss = await asset(
    'constructor-docs',
    'css',
    await readFile('apps/editor/src/documentation.css'),
  );
  const navigation = await build({
    entryPoints: ['apps/editor/src/documentation.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    minify: true,
    target: 'es2022',
  });
  const docsJs = await asset('constructor-docs', 'js', navigation.outputFiles[0].contents);

  for (const lang of ['ru', 'en'] as const) {
    const ru = lang === 'ru';
    const labels = ru
      ? {
          docs: 'Документация',
          contents: 'Разделы документации',
          navigation: 'Верхняя навигация',
          editor: 'Конструктор ↗',
          skip: 'К содержимому',
          search: 'Поиск разделов…',
          searchLabel: 'Поиск разделов документации',
          empty: 'Ничего не найдено',
          onPage: 'На этой странице',
          tagline: 'ДИЗАЙН → КОД',
          footer: 'Руководство конструктора',
          note: 'Соберите проект.<br>Настройте содержимое.<br>Сохраните результат.',
        }
      : {
          docs: 'Documentation',
          contents: 'Documentation topics',
          navigation: 'Top navigation',
          editor: 'Constructor ↗',
          skip: 'Skip to content',
          search: 'Search topics…',
          searchLabel: 'Search documentation topics',
          empty: 'No topics found',
          onPage: 'On this page',
          tagline: 'DESIGN → CODE',
          footer: 'Constructor guide',
          note: 'Build a project.<br>Edit your content.<br>Save the result.',
        };
    const sources = await Promise.all(
      topics.map(async (id) => ({ id, text: await readFile(`docs/${lang}/${id}.md`, 'utf8') })),
    );
    await mkdir(`${output}/${lang}`, { recursive: true });

    for (const source of sources) {
      const { id } = source;
      const group = groups.find((group) => group.topics.includes(id))!;
      const text = source.text
        .replaceAll('{{FRAMEWORK_DOCS_URL}}', frameworkDocsUrl)
        .replaceAll(
          '{{FRAMEWORK_VERSION}}',
          manifest.alabugaFramework.version ?? manifest.dependencies['@alabuga/framework'],
        )
        .replaceAll('{{FRAMEWORK_MINIMUM}}', manifest.alabugaFramework.minimum)
        .replace(/\]\(([a-z-]+)\.md\)/g, ']($1.html)');
      const title = escapeHtml(text.split('\n')[0].replace(/^# /, '').trim());
      const nav = groups
        .map(
          (group, index) => `<section class="docs-nav-section" aria-labelledby="nav-group-${index}">
        <h2 class="af-label af-label--sm docs-nav-group" id="nav-group-${index}">${group[lang]}</h2>
        <div class="docs-nav-items">${group.topics
          .map((topic) => {
            const source = sources.find((source) => source.id === topic)!;
            return `<a class="af-btn${topic === id ? '' : ' af-btn--clear'} docs-topic" ${topic === id ? 'aria-current="page"' : ''} href="${topic}.html">${escapeHtml(source.text.split('\n')[0].replace(/^# /, '').trim())}</a>`;
          })
          .join('\n')}</div>
      </section>`,
        )
        .join('\n');

      const headings: { id: string; title: string; depth: number }[] = [];
      const slugs = new Map<string, number>();
      const parser = new Marked({
        renderer: {
          heading(
            this: { parser: { parseInline(tokens: Tokens.Generic[]): string } },
            token: Tokens.Heading,
          ) {
            const plain = token.text.replace(/[`*_]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
            const base =
              plain
                .toLowerCase()
                .replace(/[^\p{L}\p{N}]+/gu, '-')
                .replace(/^-|-$/g, '') || 'section';
            const count = (slugs.get(base) ?? 0) + 1;
            slugs.set(base, count);
            const anchor = count === 1 ? base : `${base}-${count}`;
            if (token.depth === 2 || token.depth === 3)
              headings.push({ id: anchor, title: plain, depth: token.depth });
            const classes = token.depth === 2 ? ' class="af-heading af-heading--3"' : '';
            return `<h${token.depth} id="${anchor}"${classes}>${this.parser.parseInline(token.tokens)}</h${token.depth}>\n`;
          },
        },
      });
      const tokens = marked.lexer(text);
      const titleIndex = tokens.findIndex((token) => token.type === 'heading' && token.depth === 1);
      if (titleIndex >= 0) tokens.splice(titleIndex, 1);
      const firstContent = tokens.findIndex((token) => token.type !== 'space');
      let intro = '';
      if (tokens[firstContent]?.type === 'paragraph') {
        intro = `<div class="docs-page-intro">${await marked.parse(tokens[firstContent].raw)}</div>`;
        tokens.splice(firstContent, 1);
      }
      const content = parser.parser(tokens).replace(/<(pre|table)>/g, '<$1 tabindex="0">');
      if (id === 'reference')
        headings.push({
          id: 'framework-example',
          title: ru ? 'Живой пример библиотеки' : 'Live framework example',
          depth: 2,
        });
      const toc = headings
        .map(
          (heading) =>
            `<a class="af-link af-link--accessible${heading.depth === 3 ? ' docs-toc-subtopic' : ''}" href="#${heading.id}">${escapeHtml(heading.title)}</a>`,
        )
        .join('\n');
      const previous = sources[sources.indexOf(source) - 1];
      const next = sources[sources.indexOf(source) + 1];
      const html = `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title} — Alabuga Constructor</title>
  <link rel="stylesheet" href="${frameworkCss}">
  <link rel="stylesheet" href="${docsCss}">
  <script src="${docsJs}" defer></script>
</head>
<body class="af docs-shell">
  <a class="docs-skip" href="#content">${labels.skip}</a>
  <header class="docs-header">
    <a class="docs-brand" href="start.html"><span class="docs-brand-mark" aria-hidden="true">A</span><span>alabuga<span class="docs-brand-sub">constructor</span></span></a>
    <span class="af-label af-label--sm docs-header-label">${labels.tagline}</span>
    <nav class="docs-actions" aria-label="${labels.navigation}">
      <a class="af-link af-link--accessible docs-home" href="start.html">${labels.docs}</a>
      <a class="af-btn af-btn--secondary af-btn--sm" href="/builder/">${labels.editor}</a>
      <a class="af-link af-link--accessible" href="${escapeHtml(frameworkDocsUrl)}">Framework ↗</a>
      <a class="af-link af-link--accessible" href="../ru/${id}.html" lang="ru" hreflang="ru"${ru ? ' aria-current="true"' : ''}>RU</a>
      <a class="af-link af-link--accessible" href="../en/${id}.html" lang="en" hreflang="en"${ru ? '' : ' aria-current="true"'}>EN</a>
      <span class="af-chip af-chip--info af-chip--accessible docs-version">v${escapeHtml(manifest.version)}</span>
    </nav>
  </header>
  <aside class="docs-sidebar">
    <label class="docs-search"><span class="af-sr-only">${labels.searchLabel}</span><input class="af-input" id="docs-search" type="search" placeholder="${labels.search}" autocomplete="off" aria-keyshortcuts="/" aria-controls="docs-navigation"><kbd aria-hidden="true">/</kbd></label>
    <p class="docs-search-empty" role="status" hidden>${labels.empty}</p>
    <nav class="docs-topics" id="docs-navigation" aria-label="${labels.contents}">${nav}</nav>
    <div class="docs-sidebar-footer">${labels.footer}<span>${escapeHtml(manifest.version)}</span></div>
  </aside>
  <main class="docs-content" id="content" tabindex="-1">
    <header class="docs-page-header">
      <p class="af-eyebrow docs-breadcrumb">ALABUGA CONSTRUCTOR / ${group[lang].toUpperCase()}</p>
      <h1 class="af-display docs-page-title">${title}</h1>
      ${intro}
    </header>
    <article class="docs-prose">${content}</article>
    ${id === 'reference' ? docsExample(lang, runtimeJs) : ''}
    <footer class="docs-page-footer">
      ${previous ? `<a class="af-link af-link--accessible" href="${previous.id}.html">← ${escapeHtml(previous.text.split('\n')[0].replace(/^# /, '').trim())}</a>` : '<span></span>'}
      ${next ? `<a class="af-link af-link--accessible" href="${next.id}.html">${escapeHtml(next.text.split('\n')[0].replace(/^# /, '').trim())} →</a>` : ''}
    </footer>
  </main>
  <aside class="docs-toc" aria-label="${labels.onPage}"><span>${labels.onPage.toUpperCase()}</span><nav>${toc}</nav><div class="docs-toc-note">${labels.note}</div></aside>
</body>
</html>`;
      await writeFile(`${output}/${lang}/${id}.html`, html);
    }
  }
  await writeFile(
    `${output}/index.html`,
    '<!doctype html><html lang="ru"><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=ru/start.html"><a href="ru/start.html">Русский</a> · <a href="en/start.html">English</a></html>',
  );
  console.log(`Constructor documentation: ${topics.length} topics × RU/EN`);
}
if (process.argv[1]?.replaceAll('\\', '/').endsWith('/build-docs.ts')) await buildDocs();
