import { z } from 'zod';
import type { AFDocument } from '@alabuga/framework/schema';

export const guideSchema = z.strictObject({
  id: z.string().min(1).max(100),
  type: z.enum(['grid', 'columns', 'rows']),
  count: z.number().int().min(1).max(1000).nullable(),
  size: z.number().min(1).max(7680),
  alignment: z.enum(['stretch', 'start', 'center', 'end']),
  margin: z.number().min(0).max(4000),
  offset: z.number().min(0).max(7680),
  gutter: z.number().min(0).max(1000),
  color: z.string().regex(/^#[\da-fA-F]{6}$/),
  opacity: z.number().min(0).max(1),
  visible: z.boolean(),
  snap: z.boolean(),
});
export const guideSettingsSchema = z.strictObject({
  source: z.enum(['framework', 'custom']),
  preset: z.string().max(100),
  layers: z.array(guideSchema).max(20),
});
export const layoutGuidesSchema = z.strictObject({
  document: guideSettingsSchema,
  sections: z.record(z.string(), guideSettingsSchema),
});
export type Guide = z.infer<typeof guideSchema>;
export type GuideSettings = z.infer<typeof guideSettingsSchema>;
export type LayoutGuides = z.infer<typeof layoutGuidesSchema>;
export type Track = { start: number; size: number };

export function newGuide(type: Guide['type']): Guide {
  return {
    id: crypto.randomUUID(),
    type,
    count: type === 'grid' ? null : 12,
    size: type === 'grid' ? 8 : 64,
    alignment: 'stretch',
    margin: 0,
    offset: 0,
    gutter: 8,
    color: '#ff0000',
    opacity: 0.1,
    visible: true,
    snap: true,
  };
}

/** Positions are relative to the actual placement panel, before canvas scaling. */
export function guideTracks(
  guide: Guide,
  length: number,
  insets: { start: number; end: number } = { start: 0, end: 0 },
): Track[] {
  if (length <= 0) return [];
  if (guide.type === 'grid') {
    return Array.from({ length: Math.ceil(length / guide.size) }, (_, i) => ({
      start: i * guide.size,
      size: guide.size,
    }));
  }
  const stretch = guide.alignment === 'stretch';
  const leading = stretch ? insets.start : 0;
  const trailing = stretch ? insets.end : 0;
  const available = length - leading - trailing - 2 * guide.margin;
  if (available <= 0) return [];
  const count =
    guide.count ??
    Math.max(1, Math.floor((available + guide.gutter) / (guide.size + guide.gutter)));
  const size =
    guide.alignment === 'stretch' && guide.count !== null
      ? (available - (count - 1) * guide.gutter) / count
      : guide.size;
  if (size <= 0) return [];
  const total = count * size + (count - 1) * guide.gutter;
  const start =
    guide.alignment === 'stretch'
      ? leading + guide.margin
      : guide.alignment === 'center'
        ? (length - total) / 2
        : guide.alignment === 'end'
          ? length - guide.offset - total
          : guide.offset;
  return Array.from({ length: count }, (_, i) => ({
    start: start + i * (size + guide.gutter),
    size,
  })).filter((track) => track.start < length && track.start + track.size > 0);
}

export function defaultGuideSettings(): GuideSettings {
  return { source: 'framework', preset: 'alabuga/standard@1.4.2', layers: [] };
}

export function sectionGuideSettings(document: AFDocument, id: string): GuideSettings {
  const info = (
    document as AFDocument & {
      templateInfo?: { layoutGuides?: LayoutGuides; gridOverrides?: string[] };
    }
  ).templateInfo;
  if (info?.layoutGuides?.sections[id]) return info.layoutGuides.sections[id];
  if (info?.gridOverrides?.includes(id)) return defaultGuideSettings();
  return info?.layoutGuides?.document ?? defaultGuideSettings();
}

export function trackEdges(tracks: Track[], stride = 1) {
  return tracks.flatMap((track, i) => [
    ...(i % stride === 0 ? [track.start] : []),
    ...((i + 1) % stride === 0 ? [track.start + track.size] : []),
  ]);
}
