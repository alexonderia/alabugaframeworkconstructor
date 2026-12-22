import type { Grid } from '@alabuga/document-core';
import type { AFDocument, Section } from '@alabuga/framework/schema';

export type TemplateRef = { id: string; version: number };
export type AdaptiveRect = { x: number; y: number; width: number; height: number };
export type AdaptiveFrame = {
  width: number;
  height: number;
  widgets: Record<string, AdaptiveRect>;
};
export type AdaptiveLayouts = Record<string, Partial<Record<'tablet' | 'mobile', AdaptiveFrame>>>;
export type TemplateInfo = {
  tableTextStyles?: Record<
    string,
    Record<
      string,
      {
        size?: number;
        color?: string;
        align?: 'left' | 'center' | 'right' | 'justify';
        face?: 'regular' | 'bold' | 'italic';
      }
    >
  >;
  fontVariants?: Record<string, import('./font-catalog').FontId>;
  cardStyles?: Record<string, 'default' | 'numbered-blue'>;
  layerNames?: Record<string, string>;
  adaptiveLayouts?: AdaptiveLayouts;
  layoutGuides?: import('./layout-guides').LayoutGuides;
  sectionStyles?: Record<string, import('./section-theme-schema').SectionStyle>;
  document?: TemplateRef;
  sections?: Record<string, TemplateRef>;
  unplaced?: Section[];
  documentGrid?: Grid;
  gridOverrides?: string[];
  resizedWidgets?: string[];
};

export type EditorDocument = AFDocument & { templateInfo?: TemplateInfo };

export function templateInfo(document: AFDocument) {
  return (document as EditorDocument).templateInfo;
}

export function editTemplateInfo(document: AFDocument) {
  return ((document as EditorDocument).templateInfo ??= {});
}

export function copyLayerNames(document: AFDocument, ids: ReadonlyMap<string, string>) {
  const names = templateInfo(document)?.layerNames;
  if (!names) return;
  for (const [key, name] of Object.entries(names)) {
    const parts = key.split(':');
    const target = ids.get(parts[1]);
    if (!target) continue;
    parts[1] = target;
    names[parts.join(':')] = name;
  }
}

export function markWidgetResized(document: AFDocument, id: string) {
  const ids = (editTemplateInfo(document).resizedWidgets ??= []);
  if (!ids.includes(id)) ids.push(id);
}

export function sectionTemplateRef(document: AFDocument, id: string) {
  const sections = templateInfo(document)?.sections;
  return sections && Object.hasOwn(sections, id) ? sections[id] : undefined;
}

export function frameworkDocument(document: EditorDocument): AFDocument {
  const { templateInfo: _metadata, ...framework } = document;
  return framework;
}

export function documentSections(document: AFDocument): readonly Section[] {
  const unplaced = templateInfo(document)?.unplaced;
  return unplaced?.length ? [...document.pages, ...unplaced] : document.pages;
}
