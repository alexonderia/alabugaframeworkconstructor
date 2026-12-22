import { validateDocument } from '@alabuga/framework/schema';
import { z } from 'zod';
import { frameworkDocument, type EditorDocument, type TemplateInfo } from './template-metadata';
import { validatedGrid } from './document-grid';
import { sectionStyleSchema } from './section-theme';
import { layoutGuidesSchema } from './layout-guides';
import { adaptiveLayoutsSchema } from './adaptive-layout-schema';
import { fontIds } from './font-catalog';

const ref = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]*(\/[a-z0-9-]+)+$/)
    .max(160),
  version: z.number().int().positive(),
});
const metadataSchema = z.strictObject({
  tableTextStyles: z
    .record(
      z.string().regex(/^[a-zA-Z][\w-]{0,63}$/),
      z.record(
        z.string().regex(/^(body|header):\d+:\d+$/),
        z.strictObject({
          size: z.number().int().min(8).max(160).optional(),
          color: z
            .string()
            .regex(/^#[\da-fA-F]{6}$/)
            .optional(),
          align: z.enum(['left', 'center', 'right', 'justify']).optional(),
          face: z.enum(['regular', 'bold', 'italic']).optional(),
        }),
      ),
    )
    .optional(),
  fontVariants: z.record(z.string().regex(/^[a-zA-Z][\w-]{0,63}$/), z.enum(fontIds)).optional(),
  cardStyles: z
    .record(z.string().regex(/^[a-zA-Z][\w-]{0,63}$/), z.enum(['default', 'numbered-blue']))
    .optional(),
  layerNames: z.record(z.string().min(1).max(256), z.string().max(200)).optional(),
  adaptiveLayouts: adaptiveLayoutsSchema.optional(),
  layoutGuides: layoutGuidesSchema.optional(),
  sectionStyles: z.record(z.string().regex(/^[a-zA-Z][\w-]{0,63}$/), sectionStyleSchema).optional(),
  // Accept saved per-fragment widths from older editors. Text now follows the block.
  textWidths: z.record(z.string(), z.array(z.number().min(1).max(100).nullable())).optional(),
  document: ref.optional(),
  sections: z.record(z.string().regex(/^[a-zA-Z][\w-]{0,63}$/), ref).optional(),
  unplaced: z.array(z.unknown()).max(100).optional(),
  documentGrid: z.unknown().optional(),
  resizedWidgets: z.array(z.string()).optional(),
  gridOverrides: z
    .array(z.string().regex(/^[a-zA-Z][\w-]{0,63}$/))
    .max(100)
    .optional(),
});

function checkedFramework(input: unknown) {
  const r = validateDocument(input);
  if (!r.success) throw new Error(r.issues.map((i) => i.message).join('; '));
  return r.data;
}

export function checked(input: unknown): EditorDocument {
  if (!input || typeof input !== 'object' || !Object.hasOwn(input, 'templateInfo'))
    return checkedFramework(input);

  const source = input as EditorDocument;
  const parsed = metadataSchema.safeParse(source.templateInfo);
  if (!parsed.success) throw new Error('Некорректные сведения о шаблонах проекта.');
  const document = checkedFramework(frameworkDocument(source));
  const { document: origin, sections, unplaced, documentGrid, gridOverrides } = parsed.data;
  const info: TemplateInfo = {};
  if (parsed.data.tableTextStyles) info.tableTextStyles = parsed.data.tableTextStyles;
  if (parsed.data.fontVariants) {
    const ids = new Set(
      [...document.pages, ...((unplaced as typeof document.pages) ?? [])].flatMap((s) =>
        s.widgets.filter((w) => w.type === 'text').map((w) => w.id),
      ),
    );
    info.fontVariants = Object.fromEntries(
      Object.entries(parsed.data.fontVariants).filter(([id]) => ids.has(id)),
    );
  }
  if (parsed.data.cardStyles) {
    const ids = new Set(
      [...document.pages, ...((unplaced as typeof document.pages) ?? [])].flatMap((s) =>
        s.widgets.filter((w) => w.type === 'cards').map((w) => w.id),
      ),
    );
    info.cardStyles = Object.fromEntries(
      Object.entries(parsed.data.cardStyles).filter(([id]) => ids.has(id)),
    );
  }
  if (parsed.data.layerNames) info.layerNames = parsed.data.layerNames;
  if (parsed.data.adaptiveLayouts) {
    info.adaptiveLayouts = Object.fromEntries(
      Object.entries(parsed.data.adaptiveLayouts).filter(([id]) =>
        document.pages.some((page) => page.id === id),
      ),
    );
  }
  if (parsed.data.layoutGuides) {
    const ids = new Set(document.pages.map((section) => section.id));
    info.layoutGuides = {
      document: parsed.data.layoutGuides.document,
      sections: Object.fromEntries(
        Object.entries(parsed.data.layoutGuides.sections).filter(([id]) => ids.has(id)),
      ),
    };
  }
  if (parsed.data.sectionStyles) {
    const ids = new Set(
      [...document.pages, ...((unplaced as typeof document.pages) ?? [])].map((s) => s.id),
    );
    info.sectionStyles = Object.fromEntries(
      Object.entries(parsed.data.sectionStyles).filter(([id]) => ids.has(id)),
    );
  }
  if (origin) info.document = origin;
  if (sections) {
    const entries = document.pages.flatMap(({ id }) =>
      Object.hasOwn(sections, id) ? [[id, sections[id]] as const] : [],
    );
    if (entries.length) info.sections = Object.fromEntries(entries);
  }
  if (unplaced?.length)
    info.unplaced = checkedFramework({
      ...document,
      pages: [...document.pages, ...unplaced],
    }).pages.slice(document.pages.length);
  if (documentGrid !== undefined) info.documentGrid = validatedGrid(document, documentGrid);
  if (parsed.data.resizedWidgets?.length) {
    const ids = new Set(parsed.data.resizedWidgets);
    const resized = [...document.pages, ...(info.unplaced ?? [])].flatMap((section) =>
      section.widgets.filter(({ id }) => ids.has(id)).map(({ id }) => id),
    );
    if (resized.length) info.resizedWidgets = resized;
  }
  if (gridOverrides?.length) {
    const ids = new Set(document.pages.map((section) => section.id));
    const overrides = [...new Set(gridOverrides)].filter((id) => ids.has(id));
    if (overrides.length) info.gridOverrides = overrides;
  }
  const result = Object.keys(info).length ? { ...document, templateInfo: info } : document;
  return result;
}
