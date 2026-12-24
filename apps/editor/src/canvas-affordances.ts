import { frameworkDom } from './framework-adapter';
import { widgetLayout, layoutNote } from './widget-layout';
import { controlHints } from './control-hints';
import { adaptiveDevice } from './adaptive-layout';

function fitBlockFrame(box: HTMLElement, bounds: DOMRect) {
  const adaptive =
    getComputedStyle(box).getPropertyValue('--constructor-adaptive-item').trim() === '1';
  box.toggleAttribute('data-adaptive-position', adaptive);
  const surfaces =
    box.hasAttribute('data-block-resized') || adaptive || !bounds.width || !bounds.height
      ? []
      : [...box.querySelectorAll<HTMLElement>('[data-widget-frame]:not([hidden])')]
          .map((node) => node.getBoundingClientRect())
          .filter(({ width, height }) => width > 0 && height > 0);
  box.toggleAttribute('data-fitted-frame', surfaces.length > 0);
  if (!surfaces.length) return;
  const insets = {
    top: (Math.min(...surfaces.map((rect) => rect.top)) - bounds.top) / bounds.height,
    right: (bounds.right - Math.max(...surfaces.map((rect) => rect.right))) / bounds.width,
    bottom: (bounds.bottom - Math.max(...surfaces.map((rect) => rect.bottom))) / bounds.height,
    left: (Math.min(...surfaces.map((rect) => rect.left)) - bounds.left) / bounds.width,
  };
  for (const [side, inset] of Object.entries(insets)) {
    const property = '--fit-frame-' + side;
    const value = Math.max(0, inset * 100).toFixed(3) + '%';
    if (box.style.getPropertyValue(property) !== value) box.style.setProperty(property, value);
  }
}

/** Keep controls at a usable screen size inside the visible canvas viewport. */
export function canvasAffordances(canvas: HTMLElement, signal: AbortSignal) {
  const viewport = canvas.parentElement!;
  const hints = controlHints(viewport, signal);
  viewport.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target instanceof Element && event.target.closest('.af-widget')) hints.hide();
    },
    { signal },
  );
  let frame = 0;
  const layer = document.createElement('div');
  layer.className = 'canvas-widget-tools';
  viewport.append(layer);
  const bars = new Map<HTMLElement, HTMLElement>();
  let active: HTMLElement | undefined;
  const clearActive = () => {
    if (active) {
      active = undefined;
      schedule();
    }
  };
  // Selection owns the controls; hovering another block never adds a second set.
  document.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      if (canvas.querySelector('.af-widget.is-selected')) return;
      const box =
        event.target instanceof Element ? event.target.closest<HTMLElement>('.af-widget') : null;
      if (box && canvas.contains(box)) {
        if (active !== box) {
          active = box;
          schedule();
        }
        return;
      }
      if (!active) return;
      if (!active.isConnected) {
        clearActive();
        return;
      }
      const block = active.getBoundingClientRect(),
        bar = bars.get(active)?.getBoundingClientRect();
      if (
        !bar ||
        event.clientX < Math.min(block.left, bar.left) ||
        event.clientX > Math.max(block.right, bar.right) ||
        event.clientY < Math.min(block.top, bar.top) ||
        event.clientY > Math.max(block.bottom, bar.bottom)
      )
        clearActive();
    },
    { signal },
  );
  document.addEventListener('pointerleave', clearActive, { signal });
  window.addEventListener('blur', clearActive, { signal });
  signal.addEventListener('abort', clearActive, { once: true });
  document.addEventListener('focusin', () => schedule(), { signal });
  document.addEventListener('focusout', () => schedule(), { signal });
  const position = () => {
    frame = 0;
    const canvasScale = canvas.getBoundingClientRect().width / canvas.offsetWidth || 1;
    const bounds = viewport.getBoundingClientRect(),
      left = Math.max(0, bounds.left) + 4,
      right = Math.min(innerWidth, bounds.right) - 4;
    const footer = canvas.closest('#builder')?.querySelector<HTMLElement>('.mobile-editor-actions'),
      footerTop = footer?.getClientRects().length
        ? footer.getBoundingClientRect().top
        : innerHeight;
    const top = Math.max(0, bounds.top) + 4,
      bottom = Math.min(innerHeight, bounds.bottom, footerTop) - 4;
    for (const [box, bar] of bars)
      if (!canvas.contains(box)) {
        bar.remove();
        bars.delete(box);
      }
    const boxes = Array.from(canvas.querySelectorAll<HTMLElement>('.af-widget'));
    for (const box of boxes) {
      const bar = box.querySelector<HTMLElement>(':scope>.widget-tools');
      if (bar) {
        bar.hidden = true;
        bar.dataset.controlsFor = box.dataset.widgetId;
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', box.getAttribute('aria-label') ?? 'Действия блока');
        bars.set(box, bar);
        layer.append(bar);
      }
    }
    const focus = document.activeElement instanceof Element ? document.activeElement : null,
      focused =
        focus?.closest<HTMLElement>('.af-widget:is(:focus-visible,:has(:focus-visible))') ??
        boxes.find(
          (box) =>
            box.dataset.widgetId ===
            focus?.closest<HTMLElement>('.widget-tools')?.dataset.controlsFor,
        );
    const owner =
      boxes.find((box) => box.classList.contains('is-selected')) ??
      (focused && canvas.contains(focused) ? focused : active?.isConnected ? active : undefined);
    // Read geometry before changing tool visibility. Reading again after every
    // hidden slide's toolbar is removed forces layout hundreds of times.
    // Inactive slides use visibility:hidden, so their boxes still have geometry.
    const slide = canvas.querySelector(frameworkDom.activeSlide);
    const visible = slide ? boxes.filter((box) => slide.contains(box)) : boxes;
    const rectangles = new Map(visible.map((box) => [box, box.getBoundingClientRect()]));
    for (const box of boxes) {
      box.toggleAttribute('data-controls-active', box === owner);
      const rect = rectangles.get(box);
      if (!rect || !rect.width || !rect.height) {
        const hidden = bars.get(box);
        if (hidden && !hidden.hidden) hidden.hidden = true;
        continue;
      }
      if (box.querySelector(':scope > .widget-fit-frame')) fitBlockFrame(box, rect);
      const mode = widgetLayout(box),
        resizeControl = box.querySelector<HTMLButtonElement>(':scope>.resize-handle');
      box.dataset.editorLayout = mode;
      if (resizeControl) {
        resizeControl.disabled = mode === 'auto';
        resizeControl.title = mode === 'grid' ? 'Изменить ширину и высоту блока' : layoutNote(mode);
      }
      for (const handle of box.querySelectorAll<HTMLElement>(':scope > .boundary-handle')) {
        const direction = handle.dataset.resizeDirection ?? 'se';
        const horizontal = /[ew]/.test(direction),
          vertical = /[ns]/.test(direction);
        handle.dataset.hint =
          mode === 'auto'
            ? layoutNote(mode)
            : `${handle.getAttribute('aria-label')}. Потяните, чтобы изменить ${horizontal && vertical ? 'ширину и высоту' : horizontal ? 'ширину' : 'высоту'}${mode === 'grid' ? '.' : ` только для ${mode === 'tablet' ? 'планшета' : 'телефона'}.`}`;
        handle.removeAttribute('title');
      }
      const visibleLeft = Math.max(left, rect.left + 4),
        visibleRight = Math.min(right, rect.right - 4);
      const clipped = visibleRight <= visibleLeft || rect.bottom < top || rect.top > bottom;
      const bar = bars.get(box);
      if (bar) {
        let hint = bar.querySelector<HTMLElement>('.widget-layout-hint');
        if (!hint) {
          hint = document.createElement('span');
          hint.className = 'widget-layout-hint';
          hint.tabIndex = 0;
          hint.setAttribute('role', 'img');
          hint.dataset.info = '';
          bar.prepend(hint);
        }
        const adaptive = adaptiveDevice(box);
        const device =
          adaptive === 'tablet' || mode === 'tablet'
            ? 'Планшет'
            : adaptive === 'mobile' || mode === 'stack'
              ? 'Телефон'
              : 'Компьютер';
        const dimensions = `${Math.round(rect.width / canvasScale)} × ${Math.round(rect.height / canvasScale)} px`;
        const modeLabel = mode === 'grid' ? '↔ ↕' : mode === 'auto' ? '⊞' : '↕';
        const label = box.hasAttribute('data-block-resizing')
          ? dimensions
          : modeLabel + ' · ' + dimensions;
        if (hint.textContent !== label) hint.textContent = label;
        hint.setAttribute('aria-label', `Управление блоком: ${device}`);
        hint.dataset.hint =
          mode === 'grid'
            ? `${device}: перетащите блок, чтобы переместить. Shift удерживает движение по одной оси. Края и углы меняют размер.${adaptive ? ' Расположение сохраняется только для этого формата.' : ''} Двойное нажатие открывает настройки.`
            : mode === 'auto'
              ? layoutNote(mode)
              : `${device}: перетащите блок вверх или вниз, чтобы изменить порядок. Правый край меняет ширину, нижний — высоту. Двойное нажатие открывает настройки.`;
        const hide = box !== owner || clipped;
        if (bar.hidden !== hide) bar.hidden = hide;
        for (const control of bar.querySelectorAll<HTMLButtonElement>('button'))
          control.tabIndex = bar.hidden ? -1 : 0;
      }
      for (const control of box.querySelectorAll<HTMLButtonElement>(':scope>.widget-handle'))
        control.tabIndex = -1;
      box.toggleAttribute('data-controls-clipped', clipped);
      if (clipped) continue;
      if (bar) {
        if (box !== owner) continue;
        const areaLeft = left,
          areaRight = right,
          areaTop = top,
          areaBottom = bottom;
        bar.style.maxWidth = Math.max(1, areaRight - areaLeft) + 'px';
        const fitted = box.querySelector<HTMLElement>(':scope > .widget-fit-frame');
        const anchor =
          box.hasAttribute('data-fitted-frame') && fitted ? fitted.getBoundingClientRect() : rect;
        const width = bar.offsetWidth,
          height = bar.offsetHeight,
          gap = 8,
          clampX = (x: number) => Math.max(areaLeft, Math.min(x, areaRight - width)),
          x = clampX(anchor.left);
        const candidates = [
          { x, y: anchor.top - height - gap },
          { x, y: anchor.bottom + gap },
          { x: anchor.right + gap, y: anchor.top },
          { x: anchor.left - width - gap, y: anchor.top },
        ];
        const target = candidates.find(
          (p) =>
            p.x >= areaLeft &&
            p.x + width <= areaRight &&
            p.y >= areaTop &&
            p.y + height <= areaBottom,
        ) ?? {
          x,
          y: Math.max(areaTop, Math.min(anchor.top, areaBottom - height)),
        };
        bar.style.left = target.x - bounds.left + viewport.scrollLeft + 'px';
        bar.style.right = 'auto';
        bar.style.top = target.y - bounds.top + viewport.scrollTop + 'px';
        bar.style.bottom = 'auto';
      }
    }
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(position);
  };
  const resize = new ResizeObserver(schedule);
  resize.observe(viewport);
  const content = new MutationObserver((records) => {
    if (
      records.some(
        (r) =>
          r.type === 'childList' ||
          r.attributeName === 'class' ||
          (r.target instanceof Element &&
            r.target.matches('.af-widget,.af-panel,.af-page,.af-slide,[data-widget-frame]')),
      )
    )
      schedule();
  });
  content.observe(canvas, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'data-block-resized', 'data-block-resizing'],
  });
  const scale = new MutationObserver(schedule);
  scale.observe(canvas, { attributes: true, attributeFilter: ['style'] });
  window.addEventListener('resize', schedule, { signal });
  window.addEventListener('scroll', schedule, { capture: true, passive: true, signal });
  signal.addEventListener(
    'abort',
    () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      content.disconnect();
      scale.disconnect();
      bars.clear();
      layer.remove();
    },
    { once: true },
  );
  schedule();
}
