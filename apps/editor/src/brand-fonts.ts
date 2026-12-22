import type { AFDocument } from '@alabuga/framework/schema';
import { editTemplateInfo, templateInfo } from './template-metadata';
import { fonts, isFont, isBrandFont, type FontId } from './font-catalog';
import { brandFontData } from './brand-font-data';
import { googleFontAssets } from './google-font-assets';

export function setWidgetFont(document: AFDocument, id: string, value: string) {
  const widget = document.pages.flatMap((s) => s.widgets).find((w) => w.id === id);
  if (widget?.type !== 'text') return;
  const variants = (editTemplateInfo(document).fontVariants ??= {});
  delete variants[id];
  const style = { ...widget.textStyle };
  if (isFont(value)) {
    variants[id] = value;
    style.family = fonts[value].family;
    delete style.face;
  } else if (['body', 'heading', 'arial', 'georgia', 'monospace'].includes(value)) {
    style.family = value as NonNullable<typeof widget.textStyle>['family'];
  } else delete style.family;
  if (Object.keys(style).length) widget.textStyle = style;
  else delete widget.textStyle;
}

export function copyFontVariants(document: AFDocument, ids: ReadonlyMap<string, string>) {
  const variants = templateInfo(document)?.fontVariants;
  if (!variants) return;
  for (const [from, to] of ids) if (variants[from]) variants[to] = variants[from];
}

/** Embed only the faces used by this document, including standalone HTML exports. */
export function brandFontsCSS(document: AFDocument, host = '') {
  const rules: string[] = [];
  const used = new Set<FontId>();
  const info = templateInfo(document);
  for (const section of document.pages) {
    if (!/^[a-zA-Z][\w-]{0,63}$/.test(section.id)) continue;
    for (const widget of section.widgets) {
      const manual = info?.fontVariants?.[widget.id];
      const text = widget.type === 'text' ? widget.textStyle : undefined;
      const fontId =
        manual ?? (!text?.family ? info?.sectionStyles?.[section.id]?.fontVariant : undefined);
      if (!fontId || !isFont(fontId) || !/^[a-zA-Z][\w-]{0,63}$/.test(widget.id)) continue;
      used.add(fontId);
      const font = fonts[fontId];
      const face = manual ? text?.face : (text?.face ?? info?.sectionStyles?.[section.id]?.face);
      const weight = face ? (face === 'bold' ? 700 : 400) : font.weight;
      const scope =
        `${host} .af :is(.af-page,.af-slide,.af-composition)[data-section-id="${section.id}"] [data-widget-id="${widget.id}"]`.trim();
      const fallback =
        fontId === 'google-noto-serif' || fontId === 'google-pt-serif' ? 'serif' : 'sans-serif';
      rules.push(
        `${scope} :is(.af-prose,.af-prose>*,.af-feature__text,.af-caption,.af-quote__text,.af-quote__author,.af-metric__note){font-family:"${font.label}",${fallback};font-weight:${weight}}`,
      );
    }
  }
  return (
    [...used]
      .map((id) => {
        if (isBrandFont(id))
          return `@font-face{font-family:"${fonts[id].label}";src:url("${brandFontData[id]}") format("woff2");font-weight:${fonts[id].weight};font-style:normal;font-display:swap}`;
        const assets = googleFontAssets[id];
        return (
          `/*! Google Fonts: ${fonts[id].label}\n${assets.license.replaceAll('*/', '* /')}\n*/\n` +
          assets.faces
            .map(
              (face) =>
                `@font-face{font-family:"${fonts[id].label}";src:url("${face.src}") format("woff2");font-weight:${face.weight};font-style:${face.style};font-display:swap;unicode-range:${face.range}}`,
            )
            .join('\n')
        );
      })
      .join('\n') +
    '\n' +
    rules.join('\n')
  );
}
