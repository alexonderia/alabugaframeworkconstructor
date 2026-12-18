import type { Grid } from '@alabuga/document-core';
import type { AFDocument, Section } from '@alabuga/framework/schema';

export type TemplateRef = { id: string; version: number };
export type TemplateInfo = {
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
