import type { AFDocument } from '@alabuga/framework/schema';
import {
  adaptiveDevice,
  adaptiveFrameCSS,
  adaptiveGrid,
  captureAdaptive,
  saveAdaptive,
} from './adaptive-layout';
import { manipulateRect, type SnapPreferences } from './snap-geometry';
import type { ResizeDirection } from './block-geometry';
import { sectionSnapLines } from './guide-geometry';
import { holdBlockCursor } from './canvas-cursors';

type Actions = {
  canvas: HTMLElement;
  signal: AbortSignal;
  direction: ResizeDirection;
  document: () => AFDocument;
  step: () => SnapPreferences;
  change: (edit: (doc: AFDocument) => void, message: string) => boolean;
};

export function adaptiveKeyboard(
  box: HTMLElement,
  index: number,
  id: string,
  delta: number[],
  resizing: boolean,
  multiplier: number,
  options: Actions,
) {
  const device = adaptiveDevice(box)!;
  const panel = box.parentElement!;
  const frame = captureAdaptive(panel),
    doc = options.document(),
    section = doc.pages[index];
  const preferences = options.step();
  const columns = adaptiveGrid(section, device, frame.width).columns;
  const sx =
    preferences.mode === 'strict'
      ? ((panel.clientWidth + section.grid.gap) / columns) * preferences.x
      : 1;
  const sy =
    preferences.mode === 'strict' ? (section.grid.rowHeight + section.grid.gap) * preferences.y : 1;
  const result = manipulateRect(
    frame.widgets[id],
    delta[0] * sx * multiplier,
    delta[1] * sy * multiplier,
    resizing ? options.direction : 'move',
    { x: 0, y: 0, width: frame.width, height: 1000000 },
    { width: 16, height: 16 },
    sectionSnapLines(doc, index, panel, preferences),
    preferences.mode,
    0,
  );
  options.change(
    (d) => saveAdaptive(d, section.id, device, frame, id, result.rect),
    'Адаптивное расположение изменено.',
  );
}

export function adaptivePointer(
  event: PointerEvent,
  box: HTMLElement,
  index: number,
  id: string,
  resizing: boolean,
  options: Actions,
  clicked: () => void,
) {
  const device = adaptiveDevice(box)!;
  const panel = box.parentElement!,
    frame = captureAdaptive(panel);
  const doc = options.document(),
    section = doc.pages[index],
    preferences = options.step();
  const bounds = panel.getBoundingClientRect(),
    scale = bounds.width / panel.clientWidth || 1;
  const initial = frame.widgets[id];
  const lines = sectionSnapLines(doc, index, panel, preferences);
  let current = initial,
    moved = false;
  const frozen = structuredClone(frame);
  const style = document.createElement('style');
  const scope = '#' + CSS.escape(options.canvas.id);
  style.textContent = adaptiveFrameCSS(section, device, frozen, scope);
  options.canvas.append(style);
  const guides = document.createElement('div');
  guides.className = 'canvas-snap-guides';
  guides.setAttribute('aria-hidden', 'true');
  panel.append(guides);
  const abort = new AbortController();
  const releaseCursor = holdBlockCursor(getComputedStyle(event.target as Element).cursor);
  const onAbort = () => finish(false);
  const finish = (save: boolean) => {
    if (abort.signal.aborted) return;
    abort.abort();
    options.signal.removeEventListener('abort', onAbort);
    releaseCursor();
    style.remove();
    guides.remove();
    box.removeAttribute('data-block-resizing');
    panel.classList.remove('is-positioning');
    if (options.canvas.hasPointerCapture(event.pointerId))
      options.canvas.releasePointerCapture(event.pointerId);
    if (save && moved)
      options.change(
        (d) => saveAdaptive(d, section.id, device, frame, id, current),
        'Адаптивное расположение изменено.',
      );
    if (save && !moved) clicked();
    const live = options.canvas.querySelector<HTMLElement>(
      '[data-widget-id="' + CSS.escape(id) + '"]',
    );
    live?.focus({ preventScroll: true });
  };
  options.signal.addEventListener('abort', onAbort, { once: true });
  options.canvas.setPointerCapture(event.pointerId);
  options.canvas.addEventListener(
    'pointermove',
    (move) => {
      const dx = (move.clientX - event.clientX) / scale,
        dy = (move.clientY - event.clientY) / scale;
      if (!moved && Math.hypot(dx * scale, dy * scale) < 4) return;
      const result = manipulateRect(
        initial,
        dx,
        dy,
        resizing ? options.direction : 'move',
        { x: 0, y: 0, width: frame.width, height: 1000000 },
        { width: 16, height: 16 },
        lines,
        preferences.mode,
        6 / scale,
        !resizing && move.shiftKey ? (Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y') : undefined,
      );
      current = result.rect;
      moved = true;
      if (resizing) box.setAttribute('data-block-resizing', '');
      panel.classList.add('is-positioning');
      frozen.widgets[id] = current;
      style.textContent = adaptiveFrameCSS(section, device, frozen, scope);
      guides.replaceChildren();
      for (const axis of ['x', 'y'] as const) {
        const value = result.guides[axis];
        if (value === undefined) continue;
        const line = document.createElement('div');
        line.className = 'canvas-snap-line';
        line.dataset.axis = axis;
        line.style.setProperty(axis === 'x' ? 'left' : 'top', value + 'px');
        guides.append(line);
      }
    },
    { signal: abort.signal },
  );
  options.canvas.addEventListener('pointerup', () => finish(true), { signal: abort.signal });
  options.canvas.addEventListener('pointercancel', () => finish(false), { signal: abort.signal });
  options.canvas.addEventListener('lostpointercapture', () => finish(false), {
    signal: abort.signal,
  });
  window.addEventListener(
    'keydown',
    (key) => {
      if (key.key === 'Escape') {
        key.preventDefault();
        key.stopImmediatePropagation();
        finish(false);
      }
    },
    { signal: abort.signal, capture: true },
  );
}
