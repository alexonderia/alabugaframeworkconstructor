import { frameworkDom } from './framework-adapter';
import type { AFDocument } from '@alabuga/framework/schema';
import {
  guideTracks,
  sectionGuideSettings,
  trackEdges,
  type Guide,
  type Track,
} from './layout-guides';
import type { SnapPreferences } from './snap-geometry';

export type GuideGeometry = { guide: Guide; x: Track[]; y: Track[] };

/** Shared input for persistent bands, transient snap lines and all editing gestures. */
export function guideGeometry(
  document: AFDocument,
  index: number,
  panel: HTMLElement,
): GuideGeometry[] {
  const section = document.pages[index],
    settings = sectionGuideSettings(document, section.id);
  const width = panel.clientWidth,
    height = panel.clientHeight;
  if (settings.source === 'custom') {
    const shell = panel.parentElement!,
      scale = shell.getBoundingClientRect().width / shell.offsetWidth || 1;
    const bounds = panel.getBoundingClientRect(),
      outer = shell.getBoundingClientRect();
    const left = (bounds.left - outer.left) / scale,
      top = (bounds.top - outer.top) / scale;
    return settings.layers.map((guide) => ({
      guide,
      x:
        guide.type === 'rows'
          ? []
          : guideTracks(guide, shell.clientWidth, {
              start: left,
              end: Math.max(0, shell.clientWidth - left - width),
            }).map((track) => ({
              ...track,
              start: track.start - left,
            })),
      y:
        guide.type === 'columns'
          ? []
          : guideTracks(guide, shell.clientHeight, {
              start: top,
              end: Math.max(0, shell.clientHeight - top - height),
            }).map((track) => ({
              ...track,
              start: track.start - top,
            })),
    }));
  }
  const style = getComputedStyle(panel);
  const columns = style.gridTemplateColumns
    .split(' ')
    .map(Number.parseFloat)
    .filter(Number.isFinite);
  const rows = style.gridTemplateRows.split(' ').map(Number.parseFloat).filter(Number.isFinite);
  const g = section.grid;
  const tracks = (sizes: number[], count: number, fallback: number) => {
    let start = 0;
    return Array.from({ length: count }, (_, i) => {
      const size = sizes[i] ?? fallback,
        track = { start, size };
      start += size + g.gap;
      return track;
    });
  };
  const base: Guide = {
    id: 'framework-columns',
    type: 'columns',
    count: g.columns,
    size: 64,
    alignment: 'stretch',
    margin: 0,
    offset: 0,
    gutter: g.gap,
    color: '#aeb6c2',
    opacity: 0.15,
    visible: true,
    snap: true,
  };
  const columnGuide = settings.layers.find((layer) => layer.id === 'framework-columns') ?? base;
  const rowGuide = settings.layers.find((layer) => layer.id === 'framework-rows') ?? {
    ...base,
    id: 'framework-rows',
    type: 'rows' as const,
  };
  return [
    {
      guide: columnGuide,
      x: tracks(columns, columns.length || g.columns, (width + g.gap) / g.columns - g.gap),
      y: [],
    },
    {
      guide: rowGuide,
      x: [],
      y: tracks(
        rows,
        document.kind === 'page'
          ? 1000
          : Math.max(rows.length, Math.floor((height + g.gap) / (g.rowHeight + g.gap))),
        g.rowHeight,
      ),
    },
  ];
}

export function sectionSnapLines(
  document: AFDocument,
  index: number,
  panel: HTMLElement,
  preferences: SnapPreferences,
) {
  const geometry = guideGeometry(document, index, panel);
  const stride = preferences.mode === 'strict' ? preferences : { x: 1, y: 1 };
  return {
    x: [
      ...new Set(
        geometry.filter((item) => item.guide.snap).flatMap((item) => trackEdges(item.x, stride.x)),
      ),
    ].sort((a, b) => a - b),
    y: [
      ...new Set(
        geometry.filter((item) => item.guide.snap).flatMap((item) => trackEdges(item.y, stride.y)),
      ),
    ].sort((a, b) => a - b),
  };
}

export function keyboardGuideDelta(
  document: AFDocument,
  index: number,
  panel: HTMLElement,
  value: number,
  direction: number,
  axis: 'x' | 'y',
  end: boolean,
  count: number,
) {
  if (!direction) return 0;
  const targets = [
    ...new Set(
      guideGeometry(document, index, panel)
        .filter((item) => item.guide.snap)
        .flatMap((item) =>
          item[axis].map((track) => (end ? track.start + track.size : track.start)),
        ),
    ),
  ].sort((a, b) => a - b);
  // Fractional zoom rounds grid tracks and DOM bounds independently.
  // A subpixel difference must not count as another keyboard step.
  const candidates = targets.filter((line) =>
    direction > 0 ? line > value + 0.5 : line < value - 0.5,
  );
  if (direction < 0) candidates.reverse();
  return (candidates[Math.min(count, candidates.length) - 1] ?? value + direction) - value;
}

export function mountGuideOverlay(
  shell: HTMLElement,
  panel: HTMLElement,
  document: AFDocument,
  index: number,
) {
  const host = shell.ownerDocument.createElement('div');
  host.className = 'canvas-grid-guides';
  host.setAttribute('aria-hidden', 'true');
  shell.append(host);
  const paint = () => {
    if (document.kind === 'presentation' && !shell.matches(frameworkDom.activeSlide)) return;
    const scale = shell.getBoundingClientRect().width / shell.offsetWidth || 1;
    const bounds = panel.getBoundingClientRect(),
      outer = shell.getBoundingClientRect();
    const left = (bounds.left - outer.left) / scale,
      top = (bounds.top - outer.top) / scale;
    host.replaceChildren();
    for (const item of guideGeometry(document, index, panel)) {
      if (!item.guide.visible) continue;
      const layer = shell.ownerDocument.createElement('div');
      layer.className = item.guide.type === 'columns' ? 'canvas-grid-columns' : 'canvas-grid-rows';
      layer.dataset.guideId = item.guide.id;
      const columns = item.guide.type === 'columns',
        rows = item.guide.type === 'rows';
      if (item.guide.type === 'grid') {
        Object.assign(layer.style, {
          inset: '0',
          width: '100%',
          height: '100%',
          opacity: String(item.guide.opacity),
          color: item.guide.color,
          backgroundImage:
            'linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)',
          backgroundSize: `${item.guide.size}px ${item.guide.size}px`,
        });
        host.append(layer);
        continue;
      }
      Object.assign(layer.style, {
        inset: 'auto',
        left: (rows ? 0 : left) + 'px',
        top: (columns ? 0 : top) + 'px',
        width: (rows ? shell.clientWidth : panel.clientWidth) + 'px',
        height: (columns ? shell.clientHeight : panel.clientHeight) + 'px',
        backgroundImage: 'none',
        backgroundSize: columns
          ? `${(panel.clientWidth + document.pages[index].grid.gap) / (item.x.length || 1)}px 100%`
          : `100% ${document.pages[index].grid.rowHeight + document.pages[index].grid.gap}px`,
        opacity: String(item.guide.opacity),
        color: item.guide.color,
      });
      for (const [axis, tracks] of [
        ['x', item.x],
        ['y', item.y],
      ] as const) {
        for (const track of tracks) {
          if (
            axis === 'y' &&
            track.start >= panel.clientHeight &&
            sectionGuideSettings(document, document.pages[index].id).source === 'framework'
          )
            continue;
          const band = shell.ownerDocument.createElement('div');
          Object.assign(band.style, {
            position: 'absolute',
            background: 'currentColor',
            left: axis === 'x' ? track.start + 'px' : '0',
            top: axis === 'y' ? track.start + 'px' : '0',
            width: axis === 'x' ? track.size + 'px' : '100%',
            height: axis === 'y' ? track.size + 'px' : '100%',
          });
          layer.append(band);
        }
      }
      host.append(layer);
    }
  };
  const observer = new ResizeObserver(paint);
  observer.observe(panel);
  // Slide changes affect visibility without resizing the panel.
  const visibility = document.kind === 'presentation' ? new MutationObserver(paint) : undefined;
  visibility?.observe(shell, { attributes: true, attributeFilter: ['class'] });
  return () => {
    visibility?.disconnect();
    observer.disconnect();
    host.remove();
  };
}
