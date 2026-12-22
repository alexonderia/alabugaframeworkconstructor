import type { AFDocument } from '@alabuga/framework/schema';
import { frameworkDocument, templateInfo } from './template-metadata';
import { themedWidget } from './section-theme';

/** Section titles name the outline entries; only widgets form the visible content. */
export function documentContent(document: AFDocument): AFDocument {
  return {
    ...frameworkDocument(document),
    pages: document.pages.map((section) => ({
      ...section,
      title: '',
      // Sequence animates children of prose, cards and galleries. Other blocks
      // have no sequence container, so animate the whole block instead.
      widgets: section.widgets
        .map((w) => themedWidget(w, templateInfo(document)?.sectionStyles?.[section.id]))
        .map((widget) => ({ ...widget, title: '' }))
        .map((widget) =>
          widget.motion?.effect === 'sequence' &&
          (!['text', 'cards', 'gallery'].includes(widget.type) ||
            (widget.type === 'text' && !widget.content.length))
            ? { ...widget, motion: { ...widget.motion, effect: 'rise' as const } }
            : widget,
        ),
    })),
  };
}
