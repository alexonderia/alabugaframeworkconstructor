import type { AFDocument } from '@alabuga/framework/schema';
import { templateInfo, editTemplateInfo } from './template-metadata';

export type CardStyle = 'default' | 'numbered-blue';
export function cardStyle(document: AFDocument, id: string): CardStyle {
  return (
    templateInfo(document)?.cardStyles?.[id] ??
    (document.pages.some((s) => s.composition === 'ds-goals' && s.widgets.some((w) => w.id === id))
      ? 'numbered-blue'
      : 'default')
  );
}
export function copyCardStyles(document: AFDocument, ids: ReadonlyMap<string, string>) {
  for (const [from, to] of ids) {
    const style = cardStyle(document, from);
    if (style === 'numbered-blue' || templateInfo(document)?.cardStyles?.[from] !== undefined)
      (editTemplateInfo(document).cardStyles ??= {})[to] = style;
  }
}
export function cardStylesCSS(document: AFDocument, host = '') {
  return document.pages
    .flatMap((section) =>
      section.widgets
        .filter((w) => w.type === 'cards')
        .map((w) => {
          const s = `${host} .af :is(.af-page,.af-slide) [data-widget-id="${w.id}"]`.trim();
          if (cardStyle(document, w.id) !== 'numbered-blue') {
            if (
              section.composition !== 'ds-goals' ||
              templateInfo(document)?.cardStyles?.[w.id] !== 'default'
            )
              return '';
            return `${s} .af-feature{border:0;border-radius:0;background:transparent}${s} .af-feature__number{display:none}${s} :is(.af-feature__title,.af-feature__text){padding:0;background:transparent;color:inherit}`;
          }
          return `${s} .af-cards{align-items:stretch;gap:var(--af-space-8)}
${s} .af-feature{display:flex;flex-direction:column;padding:0;border:1px solid var(--af-color-brand-blue);border-radius:24px;overflow:hidden;background:transparent}
${s} .af-feature__number{display:block;margin:0;padding:20px 24px 0;background:var(--af-color-brand-blue);color:#65a6f5;font:500 clamp(40px,6cqw,96px)/1 var(--af-font-body)}
${s} .af-feature__title{flex:none;min-height:calc(2.2em + 44px);margin:0;padding:20px 24px 24px;background:var(--af-color-brand-blue);color:var(--af-color-brand-white);font-family:var(--af-font-heading);font-weight:800;font-size:var(--af-fit-cardTitle,clamp(20px,2.4cqw,36px));line-height:1.1;white-space:pre-wrap}
${s} .af-feature__text{flex:1;margin:0;padding:24px;color:var(--af-text-primary,#161616);font-size:var(--af-fit-body,clamp(16px,1.6cqw,26px));line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere}`;
        }),
    )
    .join('\n');
}
