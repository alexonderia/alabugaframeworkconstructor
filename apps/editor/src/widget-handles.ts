import { sectionSnapLines, keyboardGuideDelta } from './guide-geometry';
import { sectionGuideSettings } from './layout-guides';
import { type AFDocument, type Widget } from '@alabuga/framework/schema';
import { frameworkDocument, markWidgetResized } from './template-metadata';
import { holdBlockCursor } from './canvas-cursors';
import { adaptiveDevice } from './adaptive-layout';
import { adaptiveKeyboard, adaptivePointer } from './adaptive-handles';
import { resizePosition, type ResizeDirection } from './block-geometry';
import { gridRows, gridFrame, positionBounds } from '@alabuga/document-core';
import { validateDocument, widgetRegistry } from '@alabuga/framework/schema';
import { manipulateRect, positionFromRect, type SnapPreferences, type Rect } from './snap-geometry';
import {
  widgetLayout,
  layoutNote,
  orderedWidgets,
  reorderWidget,
  responsiveSize,
  setResponsiveSize,
  responsiveKey,
} from './widget-layout';
type Options = {
  surface?: boolean;
  direction: ResizeDirection;
  step: () => SnapPreferences;
  canvas: HTMLElement;
  signal: AbortSignal;
  document: () => AFDocument;
  flush: () => boolean;
  select: (id: string, index: number) => void;
  change: (edit: (doc: AFDocument) => void, message: string) => boolean;
  keyboardChange?: (edit: (doc: AFDocument) => void, message: string, group: string) => boolean;
  keyboardGroup?: (event: KeyboardEvent) => string;
  status: (message: string) => void;
};
/** Grid handles edit geometry; responsive handles edit the layout actually shown. */
export function bindWidgetHandle(
  handle: HTMLElement,
  id: string,
  index: number,
  resizing: boolean,
  options: Options,
) {
  let lastTextClick: { field: HTMLElement; time: number } | undefined;
  const boxNow = () =>
    options.canvas.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(id)}"]`)!;
  const current = () => options.document().pages[index].widgets.find((widget) => widget.id === id)!;
  const locked = () =>
    !!boxNow().closest('[data-template-geometry]') &&
    !!boxNow().closest('[data-editor-mode="standard"]');
  const focus = (deferred = true) => {
    if (options.signal.aborted) return;
    // Framework layout can reinsert the focused node after the synchronous render.
    // Restore only an otherwise lost focus, without taking it from a text field or dialog.
    if (deferred)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (
            document.activeElement === document.body &&
            boxNow()?.classList.contains('is-selected')
          )
            focus(false);
        }),
      );
    if (options.surface) {
      boxNow()?.focus({ preventScroll: true });
      return;
    }
    boxNow()
      ?.querySelector<HTMLElement>(
        handle.dataset.resizeDirection
          ? '[data-resize-direction="' + options.direction + '"]'
          : resizing
            ? '.resize-handle'
            : '.move-handle',
      )
      ?.focus({ preventScroll: true });
  };
  let keyboardGroup: string | undefined;
  const change = (edit: (doc: AFDocument) => void, message: string) =>
    keyboardGroup && options.keyboardChange
      ? options.keyboardChange(edit, message, keyboardGroup)
      : options.change(edit, message);
  const update = (position: Widget['position'], resized = resizing) =>
    change(
      (doc) => {
        const widget = doc.pages[index].widgets.find((widget) => widget.id === id)!;
        if (
          resized &&
          (widget.position.width !== position.width || widget.position.height !== position.height)
        )
          markWidgetResized(doc, id);
        widget.position = position;
      },
      resized ? 'Размер блока изменён.' : 'Блок перемещён.',
    );
  const order = (mode: ReturnType<typeof widgetLayout>, target: number) =>
    change((doc) => reorderWidget(doc.pages[index], mode, id, target), 'Порядок блоков изменён.');
  const resizeResponsive = (
    mode: ReturnType<typeof widgetLayout>,
    size: ReturnType<typeof responsiveSize>,
  ) =>
    change((doc) => {
      const widget = doc.pages[index].widgets.find((widget) => widget.id === id)!;
      setResponsiveSize(widget, mode, size);
      markWidgetResized(doc, id);
    }, 'Адаптивный размер блока изменён.');
  const keydown = (event: KeyboardEvent, direct = false) => {
    if (options.signal.aborted || event.defaultPrevented) return;
    if (options.surface && !direct && event.target !== handle) return;
    if (event.ctrlKey || event.metaKey || event.isComposing) return;
    const keyboardResize = resizing || Boolean(options.surface && event.altKey),
      multiplier = event.shiftKey ? 10 : 1;
    const delta = (
      { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<
        string,
        number[]
      >
    )[event.key];
    if (!delta) return;
    event.preventDefault();
    if (locked()) {
      options.status('Чтобы перемещать блоки шаблона, включите расширенный режим редактора.');
      return;
    }
    if (!options.flush()) return;
    options.select(id, index);
    keyboardGroup = options.keyboardGroup?.(event);
    if (adaptiveDevice(boxNow())) {
      adaptiveKeyboard(boxNow(), index, id, delta, keyboardResize, multiplier, {
        ...options,
        change,
      });
      focus();
      return;
    }
    const mode = widgetLayout(boxNow());
    if (mode !== 'grid' && handle.classList.contains('edge-handle')) return;
    if (mode === 'auto') {
      options.status(layoutNote(mode));
      return;
    }
    if (mode !== 'grid') {
      if (keyboardResize) {
        const size = responsiveSize(current(), mode, options.document().pages[index].grid.columns);
        size.width = Math.max(1, Math.min(100, size.width + delta[0] * (5 * multiplier)));
        if (delta[1])
          size.minHeight = Math.max(
            0,
            Math.min(3200, (size.minHeight || boxNow().offsetHeight) + delta[1] * 16 * multiplier),
          );
        resizeResponsive(mode, size);
      } else {
        const widgets = orderedWidgets(options.document().pages[index], mode);
        order(
          mode,
          widgets.findIndex((widget) => widget.id === id) + (delta[1] || delta[0]) * multiplier,
        );
      }
    } else {
      const doc = options.document(),
        page = doc.pages[index],
        widget = page.widgets.find((item) => item.id === id)!,
        guides = sectionGuideSettings(doc, page.id),
        step = options.step();
      // Integer grid positions must not depend on fractional CSS zoom or frame margins.
      if (
        step.mode === 'strict' &&
        !widget.position.free &&
        guides.source === 'framework' &&
        guides.layers.every((guide) => guide.snap)
      ) {
        const position = { ...widget.position },
          x = delta[0] * step.x * multiplier,
          y = delta[1] * step.y * multiplier;
        if (keyboardResize)
          update(
            resizePosition(
              position,
              widget.type,
              page.grid,
              options.direction,
              x,
              y,
              doc.kind === 'presentation' ? gridRows(page.grid) : 1000,
            ),
            true,
          );
        else
          update(
            {
              ...position,
              col: Math.max(1, Math.min(page.grid.columns - position.width + 1, position.col + x)),
              row: Math.max(
                1,
                Math.min(
                  (doc.kind === 'presentation' ? gridRows(page.grid) : 1000) - position.height + 1,
                  position.row + y,
                ),
              ),
            },
            false,
          );
        focus();
        return;
      }
      const box = boxNow(),
        panel = box.parentElement!,
        bounds = panel.getBoundingClientRect(),
        rect = box.getBoundingClientRect(),
        scale = bounds.width / panel.offsetWidth;
      const initial = widget.position.free
        ? positionBounds(page.grid, widget.position, panel.clientWidth)
        : {
            x: (rect.left - bounds.left) / scale,
            y: (rect.top - bounds.top) / scale,
            width: rect.width / scale,
            height: rect.height / scale,
          };
      const f = gridFrame(page.grid),
        strict = step.mode === 'strict';
      const lines = sectionSnapLines(doc, index, panel, step);
      const edgeX =
        keyboardResize && options.direction.includes('e') ? initial.x + initial.width : initial.x;
      const edgeY =
        keyboardResize && options.direction.includes('s') ? initial.y + initial.height : initial.y;
      const minimum = widgetRegistry[widget.type];
      const nativeStrict = strict && guides.source === 'framework';
      const result = manipulateRect(
        initial,
        strict
          ? keyboardGuideDelta(
              doc,
              index,
              panel,
              edgeX,
              delta[0],
              'x',
              keyboardResize && options.direction.includes('e'),
              step.x * multiplier,
            )
          : delta[0] * multiplier,
        strict
          ? keyboardGuideDelta(
              doc,
              index,
              panel,
              edgeY,
              delta[1],
              'y',
              keyboardResize && options.direction.includes('s'),
              step.y * multiplier,
            )
          : delta[1] * multiplier,
        keyboardResize ? options.direction : 'move',
        {
          x: -f.left,
          y: -f.top,
          width: panel.clientWidth + f.left + f.right,
          height:
            doc.kind === 'presentation' ? f.height : 1000 * (page.grid.rowHeight + page.grid.gap),
        },
        nativeStrict
          ? {
              width: Math.min(
                initial.width,
                (minimum.minWidth * (panel.clientWidth + page.grid.gap)) / page.grid.columns -
                  page.grid.gap,
              ),
              height: Math.min(
                initial.height,
                minimum.minHeight * (page.grid.rowHeight + page.grid.gap) - page.grid.gap,
              ),
            }
          : { width: 16, height: 16 },
        strict ? lines : { x: [], y: [] },
        strict ? 'strict' : 'off',
        0,
        delta[0] ? 'x' : 'y',
      );
      update(
        positionFromRect(
          result.rect,
          page.grid,
          panel.clientWidth,
          !nativeStrict || !!widget.position.free,
        ),
        keyboardResize,
      );
    }
    focus();
  };
  handle.addEventListener('keydown', keydown);
  handle.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) return;
      keyboardGroup = undefined;
      const target = event.target as HTMLElement;
      const editing = target.closest<HTMLElement>('[contenteditable]');
      if (options.surface) {
        const box = boxNow();
        if (
          target.closest('.widget-handle,button,input,select,textarea') ||
          (editing && box.dataset.textEditing === 'true')
        )
          return;
        if (!box.classList.contains('is-selected')) lastTextClick = undefined;
        if (locked()) {
          if (!options.flush()) return;
          options.select(id, index);
          return;
        }
        if (
          editing &&
          lastTextClick?.field === editing &&
          performance.now() - lastTextClick.time < 500
        ) {
          box.dataset.textEditing = 'true';
          editing.focus({ preventScroll: true });
          lastTextClick = undefined;
          return;
        }
      }
      if (handle.classList.contains('edge-handle') && widgetLayout(boxNow()) === 'auto') return;
      event.preventDefault();
      event.stopPropagation();
      const cursor = getComputedStyle(handle).cursor;
      // Firefox can cancel a pointer whose pressed target is removed by flush.
      // Capture on the stable canvas before a pending property edit redraws it.
      options.canvas.setPointerCapture(event.pointerId);
      if (!options.flush()) {
        options.canvas.releasePointerCapture(event.pointerId);
        return;
      }
      options.select(id, index);
      // A pending property edit can replace the original handle during flush.
      const box = boxNow(),
        panel = box.parentElement!,
        mode = widgetLayout(box);
      if (adaptiveDevice(box)) {
        adaptivePointer(event, box, index, id, resizing, options, () => {
          if (options.surface && editing?.isConnected)
            lastTextClick = { field: editing, time: performance.now() };
        });
        return;
      }
      if (mode === 'auto') {
        options.canvas.releasePointerCapture(event.pointerId);
        options.status(layoutNote(mode));
        return;
      }
      const doc = options.document(),
        page = doc.pages[index],
        widget = page.widgets.find((item) => item.id === id)!,
        initial = { ...widget.position },
        g = page.grid,
        panelWidth = panel.clientWidth,
        bounds = panel.getBoundingClientRect(),
        scale = bounds.width / panel.offsetWidth,
        start = { x: event.clientX, y: event.clientY },
        rect = box.getBoundingClientRect(),
        snap = options.step(),
        direction = options.direction;
      const stepX = (panelWidth + g.gap) / g.columns,
        stepY = g.rowHeight + g.gap;
      const tracks = getComputedStyle(panel)
        .gridTemplateRows.split(' ')
        .map(parseFloat)
        .filter(Number.isFinite);
      const lines = sectionSnapLines(doc, index, panel, snap);
      const initialRect: Rect = initial.free
          ? positionBounds(g, initial, panelWidth)
          : {
              x: (rect.left - bounds.left) / scale,
              y: (rect.top - bounds.top) / scale,
              width: rect.width / scale,
              height: rect.height / scale,
            },
        frame = gridFrame(g);
      const canvasBounds = {
        x: -frame.left,
        y: -frame.top,
        width: panelWidth + frame.left + frame.right,
        height: doc.kind === 'presentation' ? frame.height : 1000 * stepY,
      };
      const min = widgetRegistry[widget.type],
        minimum =
          snap.mode === 'strict' && sectionGuideSettings(doc, page.id).source === 'framework'
            ? {
                width: Math.min(initialRect.width, min.minWidth * stepX - g.gap),
                height: Math.min(initialRect.height, min.minHeight * stepY - g.gap),
              }
            : { width: 16, height: 16 };
      const ordered = orderedWidgets(page, mode),
        initialOrder = ordered.findIndex((widget) => widget.id === id);
      let targetOrder = initialOrder,
        position = { ...initial },
        moved = false,
        gestureStarted = false;
      const initialSize = responsiveSize(widget, mode, g.columns),
        size = { ...initialSize },
        device = responsiveKey(mode);
      const properties = [
        'grid-column',
        'grid-row',
        '--constructor-widget-column',
        '--constructor-widget-row',
        '--af-precise-x',
        '--af-precise-y',
        '--af-precise-width',
        '--af-precise-height',
        `--af-${device}-width`,
        `--af-${device}-height`,
      ];
      const original = properties.map((name) => ({
        name,
        value: box.style.getPropertyValue(name),
        priority: box.style.getPropertyPriority(name),
      }));
      const wasPrecise = box.hasAttribute('data-free-position'),
        wasPrecisePanel = panel.classList.contains('af-precise-panel'),
        panelMinHeight = panel.style.minHeight;
      const guides = document.createElement('div');
      guides.className = 'canvas-snap-guides';
      guides.setAttribute('aria-hidden', 'true');
      panel.append(guides);
      panel.classList.add('af-precise-panel');
      if (doc.kind === 'page') panel.style.minHeight = panel.clientHeight + 'px';
      const siblings = Array.from(panel.children).filter(
          (node): node is HTMLElement => node instanceof HTMLElement && node.matches('.af-widget'),
        ),
        orders = siblings.map((node) => ({ node, value: node.style.order }));
      const abort = new AbortController();
      const releaseCursor = holdBlockCursor(cursor);
      const onExit = () => finish(false);
      options.signal.addEventListener('abort', onExit, { once: true });
      // The gesture owns this snapshot. The final update still validates the live document.
      let validationFrame = 0;
      const validatePreview = () => {
        validationFrame = 0;
        widget.position = position;
        box.classList.toggle('invalid-position', !validateDocument(frameworkDocument(doc)).success);
      };
      const finish = (save: boolean) => {
        cancelAnimationFrame(validationFrame);
        if (abort.signal.aborted) return;
        abort.abort();
        releaseCursor();
        options.signal.removeEventListener('abort', onExit);
        panel.classList.remove('is-positioning');
        box.removeAttribute('data-block-resizing');
        guides.remove();
        panel.classList.toggle('af-precise-panel', wasPrecisePanel);
        panel.style.minHeight = panelMinHeight;
        box.toggleAttribute('data-free-position', wasPrecise);
        box.classList.remove('invalid-position');
        for (const { name, value, priority } of original)
          if (value) box.style.setProperty(name, value, priority);
          else box.style.removeProperty(name);
        for (const { node, value } of orders) node.style.order = value;
        if (options.canvas.hasPointerCapture(event.pointerId))
          options.canvas.releasePointerCapture(event.pointerId);
        if (save && moved) {
          if (mode !== 'grid') {
            if (resizing) resizeResponsive(mode, size);
            else order(mode, targetOrder);
          } else update(position);
        }
        if (options.surface && save && !gestureStarted && editing?.isConnected) {
          lastTextClick = { field: editing, time: performance.now() };
          focus();
        } else {
          lastTextClick = undefined;
          focus();
        }
      };
      if (box.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
      // Capture on the stable canvas: responsive reordering reinserts widget nodes.
      panel.classList.toggle('is-positioning', mode === 'grid');
      options.canvas.setPointerCapture(event.pointerId);
      options.canvas.addEventListener(
        'pointermove',
        (move) => {
          const dx = move.clientX - start.x,
            dy = move.clientY - start.y;
          if (!gestureStarted) {
            if (Math.hypot(dx, dy) < 4) return;
            gestureStarted = true;
            if (resizing) box.setAttribute('data-block-resizing', '');
          }
          if (mode !== 'grid') {
            if (resizing) {
              const horizontal = direction.includes('e') ? dx : 0;
              const vertical = direction.includes('s') ? dy : 0;
              size.width = Math.max(
                1,
                Math.min(
                  100,
                  initialSize.width +
                    Math.round((horizontal / (bounds.width + g.gap * scale)) * 100),
                ),
              );
              size.minHeight =
                Math.abs(vertical) > 2
                  ? Math.max(
                      0,
                      Math.min(
                        3200,
                        Math.round(
                          (initialSize.minHeight || rect.height / scale) + vertical / scale,
                        ),
                      ),
                    )
                  : initialSize.minHeight;
              box.style.setProperty(`--af-${device}-width`, String(size.width));
              box.style.setProperty(`--af-${device}-height`, size.minHeight + 'px');
            } else {
              const delta =
                Math.round(dy / Math.max(48, rect.height / 2)) ||
                Math.round(dx / Math.max(48, bounds.width / 2));
              targetOrder = Math.max(0, Math.min(ordered.length - 1, initialOrder + delta));
              const preview = [...ordered];
              const [widget] = preview.splice(initialOrder, 1);
              preview.splice(targetOrder, 0, widget);
              preview.forEach(
                (widget, i) =>
                  (siblings.find((node) => node.dataset.widgetId === widget.id)!.style.order =
                    String(i)),
              );
            }
            moved = resizing
              ? JSON.stringify(size) !== JSON.stringify(initialSize)
              : targetOrder !== initialOrder;
            return;
          }
          const result = manipulateRect(
            initialRect,
            dx / scale,
            dy / scale,
            resizing ? direction : 'move',
            canvasBounds,
            minimum,
            lines,
            snap.mode,
            6 / scale,
            !resizing && move.shiftKey ? (Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y') : undefined,
          );
          position = positionFromRect(
            result.rect,
            g,
            panelWidth,
            sectionGuideSettings(doc, page.id).source === 'custom' ||
              snap.mode !== 'strict' ||
              !!initial.free ||
              (doc.kind === 'page' &&
                tracks.some((height) => Math.abs(height - g.rowHeight) > 0.1)),
          );
          moved = JSON.stringify(position) !== JSON.stringify(initial);
          box.setAttribute('data-free-position', '');
          for (const [key, value] of Object.entries({
            x: position.col - 1,
            y: position.row - 1,
            width: position.width,
            height: position.height,
          }))
            box.style.setProperty('--af-precise-' + key, String(value));
          guides.replaceChildren();
          for (const axis of ['x', 'y'] as const)
            if (result.guides[axis] !== undefined) {
              const line = document.createElement('div');
              line.className = 'canvas-snap-line';
              line.dataset.axis = axis;
              line.style.setProperty(axis === 'x' ? 'left' : 'top', result.guides[axis] + 'px');
              guides.append(line);
            }
          if (doc.kind === 'page')
            panel.style.minHeight =
              Math.max(bounds.height / scale, result.rect.y + result.rect.height) + 'px';
          if (!validationFrame) validationFrame = requestAnimationFrame(validatePreview);
        },
        { signal: abort.signal },
      );
      options.canvas.addEventListener('pointerup', () => finish(true), { signal: abort.signal });
      options.canvas.addEventListener('pointercancel', () => finish(false), {
        signal: abort.signal,
      });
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
        { capture: true, signal: abort.signal },
      );
    },
    { capture: options.surface, signal: options.signal },
  );
  return (event: KeyboardEvent) => keydown(event, true);
}
