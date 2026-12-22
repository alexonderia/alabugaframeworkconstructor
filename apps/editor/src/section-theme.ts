import type { AFDocument, Widget } from '@alabuga/framework/schema';
import { templateInfo } from './template-metadata';
import { cardStylesCSS } from './card-styles';
import { brandFontsCSS } from './brand-fonts';

import { sectionStyleSchema, type SectionStyle } from './section-theme-schema';
export { sectionStyleSchema, type SectionStyle } from './section-theme-schema';

export function themedWidget(widget: Widget, style?: SectionStyle): Widget {
  if (!style) return widget;
  const result = structuredClone(widget);
  result.style = {
    ...(style.padding ? { padding: style.padding } : {}),
    ...Object.fromEntries(
      Object.entries(widget.style ?? {}).filter(([, value]) => value !== undefined),
    ),
  };
  result.surface = widget.surface ?? style.surface;
  result.align = widget.align ?? style.align;
  return result;
}

/** Only validated values and schema-constrained IDs enter the generated stylesheet. */
export function sectionThemeCSS(document: AFDocument, host = ''): string {
  return (
    document.pages
      .map((section) => {
        const style = templateInfo(document)?.sectionStyles?.[section.id];
        if (!/^[a-zA-Z][\w-]{0,63}$/.test(section.id)) return '';
        const scope = `${host ? host + ' ' : ''}.af .af-composition[data-section-id="${section.id}"]`;
        const rules: string[] = [];
        for (const widget of section.widgets) {
          if (widget.type !== 'table' || !/^[a-zA-Z][\w-]{0,63}$/.test(widget.id)) continue;
          for (const [cell, style] of Object.entries(
            templateInfo(document)?.tableTextStyles?.[widget.id] ?? {},
          )) {
            const [kind, r, c] = cell.split(':');
            const row = Number(r),
              column = Number(c);
            if (!/^(body|header):\d+:\d+$/.test(cell)) continue;
            let physical = column;
            if (kind === 'body') {
              const covered = new Set<number>();
              for (const merge of widget.merges ?? [])
                for (let col = merge.column; col < merge.column + merge.colSpan; col++) {
                  if (
                    row >= merge.row &&
                    row < merge.row + merge.rowSpan &&
                    (row !== merge.row || col !== merge.column)
                  )
                    covered.add(col);
                }
              if (covered.has(column)) continue;
              physical = Array.from({ length: column }, (_, i) => i).filter(
                (i) => !covered.has(i),
              ).length;
            }
            const selector = `${host} [data-section-id="${section.id}"] [data-widget-id="${widget.id}"] ${kind === 'body' ? 'tbody' : 'thead'} tr:nth-child(${row + 1}) > :nth-child(${physical + 1})`;
            const declarations: string[] = [];
            if (
              style.size !== undefined &&
              Number.isInteger(style.size) &&
              style.size >= 8 &&
              style.size <= 160
            )
              declarations.push(`font-size:${style.size}px!important`);
            if (style.color && /^#[\da-fA-F]{6}$/.test(style.color))
              declarations.push(`color:${style.color}!important`);
            if (style.align && ['left', 'center', 'right', 'justify'].includes(style.align))
              declarations.push(`text-align:${style.align}!important`);
            if (style.face)
              declarations.push(
                `font-weight:${style.face === 'bold' ? 700 : 400}!important;font-style:${style.face === 'italic' ? 'italic' : 'normal'}!important`,
              );
            if (declarations.length)
              rules.push(`${selector},${selector} > .inline-editable{${declarations.join(';')}}`);
          }
        }
        for (const widget of section.widgets) {
          if (widget.type !== 'table' || !widget.align || !/^[a-zA-Z][\w-]{0,63}$/.test(widget.id))
            continue;
          const align =
            widget.align === 'center' ? 'center' : widget.align === 'right' ? 'right' : 'left';
          rules.push(
            `${host} [data-section-id="${section.id}"] [data-widget-id="${widget.id}"] :is(th,td,.af-table__sort){text-align:${align}!important}`,
          );
        }
        if (!style) return rules.join('\n');
        const s = sectionStyleSchema.parse(style);
        const palette = [
          ['background', '--af-section-bg'],
          ['color', '--af-section-ink'],
          ['muted', '--af-section-muted'],
        ] as const;
        rules.push(
          `${scope}{${palette
            .filter(([key]) => s[key])
            .map(([key, css]) => `${css}:${s[key]}`)
            .join(';')}}`,
        );
        const fonts = {
          body: 'var(--af-font-body)',
          heading: 'var(--af-font-heading)',
          arial: 'Arial,sans-serif',
          georgia: 'Georgia,serif',
          monospace: 'monospace',
        };
        // Explicit block typography and colors retain priority over section defaults.
        for (const w of section.widgets) {
          if (!/^[a-zA-Z][\w-]{0,63}$/.test(w.id)) continue;
          const block = `${scope} [data-widget-id="${w.id}"]`;
          const text = w.type === 'text' ? w.textStyle : undefined;
          const selectors =
            ':is(.af-prose,.af-prose>*,.af-feature__text,.af-caption,.af-quote__text,.af-quote__author,.af-metric__note)';
          const values: string[] = [];
          if (s.family && !text?.family) values.push(`font-family:${fonts[s.family]}`);
          if (s.face && !text?.face) {
            values.push(`font-weight:${s.face === 'bold' ? 700 : 400}`);
            values.push(`font-style:${s.face === 'italic' ? 'italic' : 'normal'}`);
          }
          if (s.lineHeight !== undefined && text?.lineHeight === undefined)
            values.push(`line-height:${s.lineHeight}`);
          if (s.letterSpacing !== undefined && text?.letterSpacing === undefined)
            values.push(`letter-spacing:${s.letterSpacing}px`);
          if (values.length) rules.push(`${block} ${selectors}{${values.join(';')}}`);
          if (
            s.color &&
            !text?.color &&
            (!w.style?.color || w.style.color === 'inherit') &&
            (w.surface ?? s.surface) !== 'card'
          )
            rules.push(`${block} .af-prose,${block} .af-prose>p{color:var(--af-section-ink)}`);
          if (!text?.size && !w.style?.size) {
            const sizes = [
              ['heading', '.af-title,.af-feature__title,.af-quote__text'],
              ['body', '.af-prose,.af-prose>p,.af-prose>.af-list,.af-feature__text'],
              ['caption', '.af-caption,.af-quote__author,.af-metric__note'],
            ] as const;
            for (const [key, selector] of sizes) {
              if (s[key] !== undefined && !w.typography?.[key])
                rules.push(`${block} :is(${selector}){font-size:${s[key]}px!important}`);
            }
          }
          if (s.accent && w.style?.color === 'blue' && !text?.color)
            rules.push(`${block}{--af-element-color:${s.accent}!important}`);
          if (w.style?.color === 'muted' && !text?.color)
            rules.push(`${block}{--af-element-color:var(--af-section-muted)!important}`);
        }
        return rules.join('\n');
      })
      .join('\n') +
    '\n' +
    cardStylesCSS(document, host) +
    '\n' +
    brandFontsCSS(document, host)
  );
}
