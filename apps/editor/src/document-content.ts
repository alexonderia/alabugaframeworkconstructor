import type { AFDocument } from '@alabuga/framework/schema';
import { frameworkDocument } from './template-metadata';

/** Section titles name the outline entries; only widgets form the visible content. */
export function documentContent(document: AFDocument): AFDocument {
  return {
    ...frameworkDocument(document),
    pages: document.pages.map((section) => ({
      ...section,
      title: '',
      // Sequence animates children of prose, cards and galleries. Other blocks
      // have no sequence container, so animate the whole block instead.
      widgets: section.widgets.map((widget) =>
        widget.motion?.effect === 'sequence' &&
        (!['text', 'cards', 'gallery'].includes(widget.type) ||
          (widget.type === 'text' && !widget.content.length))
          ? { ...widget, motion: { ...widget.motion, effect: 'rise' as const } }
          : widget,
      ),
    })),
  };
}
