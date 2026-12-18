import { validateDocument, type AFDocument, type Section } from '@alabuga/framework/schema';
import { planGridChange as corePlanGridChange } from '@alabuga/document-core';
import { frameworkGrid, frameworkWidgetMinimum } from './framework-grid-adapter';
import { frameworkDocument } from './template-metadata';

export function planGridChange(
  source: Section,
  requested: Section['grid'],
  kind: AFDocument['kind'],
): Section {
  // Brand slide layouts retain canvas proportions when inheriting another frame.
  // Whole-cell rounding is appropriate for flowing layouts, but shrinks fixed cards.
  const input =
    kind === 'presentation' && source.composition?.startsWith('ds-')
      ? {
          ...source,
          widgets: source.widgets.map((w) => ({
            ...w,
            position: { ...w.position, free: true as const },
          })),
        }
      : source;
  return corePlanGridChange(input, frameworkGrid(requested, kind), kind, frameworkWidgetMinimum);
}

export function applyGridChange(document: AFDocument, index: number, grid: Section['grid']) {
  const section = planGridChange(document.pages[index], grid, document.kind);
  const candidate = structuredClone(document);
  candidate.pages[index] = section;
  const result = validateDocument(frameworkDocument(candidate));
  if (!result.success) throw new Error(result.issues.map((issue) => issue.message).join('; '));
  document.pages[index] = section;
}
