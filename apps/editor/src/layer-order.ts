import type { AFDocument } from '@alabuga/framework/schema';
import type { LayerNode } from './layer-tree';
import { templateInfo, editTemplateInfo } from './template-metadata';

export function canReorderLayers(from: LayerNode, to: LayerNode) {
  return (
    !!from.order &&
    !!to.order &&
    from.id !== to.id &&
    from.order.kind === to.order.kind &&
    from.order.parent === to.order.parent &&
    from.order.block === to.order.block
  );
}

/** Move siblings in their document array and carry positional layer names with them. */
export function reorderLayer(
  doc: AFDocument,
  from: LayerNode,
  to: LayerNode,
  after: boolean,
): string | undefined {
  if (!canReorderLayers(from, to)) return;
  const order = from.order!;
  const page = doc.pages.find((page) => page.id === order.parent);
  const widget = doc.pages
    .flatMap((page) => page.widgets)
    .find((widget) => widget.id === order.parent);
  const block =
    widget?.type === 'text' && order.block !== undefined ? widget.content[order.block] : undefined;
  const items: unknown[] | undefined =
    order.kind === 'sections'
      ? doc.pages
      : order.kind === 'widgets'
        ? page?.widgets
        : order.kind === 'content' && widget?.type === 'text'
          ? widget.content
          : order.kind === 'cards' && widget?.type === 'cards'
            ? widget.items
            : order.kind === 'gallery' && widget?.type === 'gallery'
              ? widget.items
              : order.kind === 'list' && block?.type === 'list'
                ? block.items
                : undefined;
  if (!items || order.index >= items.length || to.order!.index >= items.length) return;
  let destination = to.order!.index + (after ? 1 : 0);
  if (order.index < destination) destination--;
  if (destination === order.index) return;
  const permutation = items.map((_, index) => index);
  const [oldIndex] = permutation.splice(order.index, 1);
  permutation.splice(destination, 0, oldIndex);
  const positions = new Map(permutation.map((old, index) => [old, index]));
  const rename = (id: string) => {
    const parts = id.split(':');
    if (parts[1] !== order.parent) return id;
    let index: number | undefined;
    if (order.kind === 'content') {
      if (parts[0] === 'list') index = 2;
      else if (parts[0] === 'field' && ['text', 'list'].includes(parts[2])) index = 3;
    } else if (order.kind === 'cards') {
      if (parts[0] === 'card') index = 2;
      else if (parts[0] === 'field' && ['card-title', 'card-text'].includes(parts[2])) index = 3;
    } else if (order.kind === 'gallery') {
      if (parts[0] === 'image') index = 2;
      else if (parts[0] === 'field' && parts[2] === 'caption') index = 3;
    } else if (
      order.kind === 'list' &&
      parts[0] === 'field' &&
      parts[2] === 'list' &&
      +parts[3] === order.block
    )
      index = 4;
    if (index !== undefined && positions.has(+parts[index]))
      parts[index] = String(positions.get(+parts[index]));
    return parts.join(':');
  };
  const names = templateInfo(doc)?.layerNames;
  if (names)
    editTemplateInfo(doc).layerNames = Object.fromEntries(
      Object.entries(names).map(([id, name]) => [rename(id), name]),
    );
  const [item] = items.splice(order.index, 1);
  items.splice(destination, 0, item);
  return rename(from.id);
}
