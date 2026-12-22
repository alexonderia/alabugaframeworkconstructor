import type { AFDocument, Section } from '@alabuga/framework/schema';
import { copyCardStyles } from './card-styles';
import { copyFontVariants } from './brand-fonts';
import { checked } from './document-validation';
import { copySection, findSpace, retargetSection, uid } from './model';
import {
  editTemplateInfo,
  markWidgetResized,
  sectionTemplateRef,
  templateInfo,
  copyLayerNames,
} from './template-metadata';
import { sectionSlots, setSectionTemplate, type SectionTemplate } from './templates';
import { hasSectionGrid, documentGrid } from './document-grid';
import { planGridChange } from './grid-change';
import { alabugaGrid } from './framework-grid-adapter';

export function planComposition(
  source: Section,
  template: SectionTemplate,
): { section: Section; unplaced: Section['widgets'] } {
  const target = template.create();
  retargetSection(target, source.id);
  const sourceSlots = sectionSlots(source);
  const remaining = new Set(source.widgets);
  const widgets = sectionSlots(target).map(({ role, type }, index) => {
    const incoming = target.widgets[index];
    const compatible = source.widgets.find(
      (widget, i) => remaining.has(widget) && sourceSlots[i].role === role && widget.type === type,
    );
    if (!compatible) return incoming;
    remaining.delete(compatible);
    return { ...structuredClone(compatible), position: incoming.position };
  });
  return {
    section: {
      ...target,
      title: source.title,
      appearance: source.appearance ?? target.appearance,
      transition: source.transition ?? target.transition,
      ...(source.chrome ? { chrome: source.chrome } : {}),
      widgets,
    },
    unplaced: [...remaining],
  };
}

export function replaceComposition(
  document: AFDocument,
  sectionId: string,
  template: SectionTemplate,
  saveUnplaced = false,
) {
  if (document.kind !== template.kind) throw new Error('Шаблон недоступен для этого документа.');
  const index = document.pages.findIndex(({ id }) => id === sectionId);
  const source = document.pages[index];
  if (!source) throw new Error('Раздел уже удалён.');
  const { section, unplaced } = planComposition(source, template);
  if (unplaced.length && !saveUnplaced)
    throw new Error('В этой композиции другие места для содержимого.');

  document.pages[index] = planGridChange(section, source.grid, document.kind);
  setSectionTemplate(document, sectionId, template);
  if (unplaced.length) {
    const info = editTemplateInfo(document);
    (info.unplaced ??= []).push({
      id: uid('unplaced'),
      title:
        'Неразмещённые блоки' +
        (source.title.trim() ? ': ' + source.title.trim().slice(0, 175) : ''),
      grid: structuredClone(source.grid),
      ...(source.appearance ? { appearance: structuredClone(source.appearance) } : {}),
      widgets: structuredClone(unplaced),
    });
  }
}

export function restoreUnplaced(document: AFDocument, id: string, after: string) {
  const list = templateInfo(document)?.unplaced;
  const index = list?.findIndex((section) => section.id === id) ?? -1;
  if (index < 0 || !list) throw new Error('Неразмещённые блоки уже восстановлены.');
  const [section] = list.splice(index, 1);
  const anchor = document.pages.findIndex((page) => page.id === after);
  document.pages.splice(anchor < 0 ? document.pages.length : anchor + 1, 0, section);
  if (JSON.stringify(section.grid) !== JSON.stringify(documentGrid(document)))
    (editTemplateInfo(document).gridOverrides ??= []).push(section.id);
}

export function placeUnplacedWidget(
  document: AFDocument,
  groupId: string,
  widgetId: string,
  targetId: string,
) {
  const groups = templateInfo(document)?.unplaced;
  const group = groups?.find(({ id }) => id === groupId);
  const widgetIndex = group?.widgets.findIndex(({ id }) => id === widgetId) ?? -1;
  const targetIndex = document.pages.findIndex(({ id }) => id === targetId);
  if (!group || widgetIndex < 0) throw new Error('Блок уже размещён.');
  if (targetIndex < 0) throw new Error('Выбранный раздел уже удалён.');
  const widget = structuredClone(group.widgets[widgetIndex]);
  widget.position = findSpace(document, targetIndex, widget.position.width, widget.position.height);
  document.pages[targetIndex].widgets.push(widget);
  group.widgets.splice(widgetIndex, 1);
  if (!group.widgets.length) groups!.splice(groups!.indexOf(group), 1);
}

export function duplicateSection(document: AFDocument, index: number) {
  const source = document.pages[index];
  const copy = copySection(source);
  copyCardStyles(document, new Map(source.widgets.map((w, i) => [w.id, copy.widgets[i].id])));
  copyFontVariants(document, new Map(source.widgets.map((w, i) => [w.id, copy.widgets[i].id])));
  copyLayerNames(
    document,
    new Map([
      [source.id, copy.id],
      ...source.widgets.map((widget, i): [string, string] => [widget.id, copy.widgets[i].id]),
    ]),
  );
  const resized = new Set(templateInfo(document)?.resizedWidgets);
  source.widgets.forEach((widget, i) => {
    if (resized.has(widget.id)) markWidgetResized(document, copy.widgets[i].id);
  });
  const style = templateInfo(document)?.sectionStyles?.[source.id];
  const adaptive = templateInfo(document)?.adaptiveLayouts?.[source.id];
  if (adaptive) {
    const layouts = structuredClone(adaptive);
    for (const frame of Object.values(layouts))
      if (frame)
        frame.widgets = Object.fromEntries(
          source.widgets.flatMap((widget, i) =>
            frame.widgets[widget.id] ? [[copy.widgets[i].id, frame.widgets[widget.id]]] : [],
          ),
        );
    (editTemplateInfo(document).adaptiveLayouts ??= {})[copy.id] = layouts;
  }
  if (style) (editTemplateInfo(document).sectionStyles ??= {})[copy.id] = structuredClone(style);
  const guides = templateInfo(document)?.layoutGuides?.sections[source.id];
  if (guides) editTemplateInfo(document).layoutGuides!.sections[copy.id] = structuredClone(guides);
  const origin = sectionTemplateRef(document, source.id);
  if (origin) setSectionTemplate(document, copy.id, origin);
  document.pages.splice(index + 1, 0, copy);
  if (hasSectionGrid(document, source.id)) editTemplateInfo(document).gridOverrides!.push(copy.id);
}

export function reusableSection(kind: AFDocument['kind'], section: Section): Section {
  const copy = planGridChange(section, alabugaGrid(), kind);
  for (const widget of copy.widgets) {
    if (widget.type === 'button') widget.action = { type: 'link', href: '#' };
    if (widget.type === 'text')
      for (const block of widget.content) if (block.type === 'link') block.href = '#';
  }
  const result = checked({ schemaVersion: 3, kind, title: 'Композиция', pages: [copy] }).pages[0];
  // The catalog stores empty targets. Framework instances use its supported placeholder.
  for (const widget of result.widgets) {
    if (widget.type === 'button') widget.action = { type: 'link', href: '' };
    if (widget.type === 'text')
      for (const block of widget.content) if (block.type === 'link') block.href = '';
  }
  return result;
}
