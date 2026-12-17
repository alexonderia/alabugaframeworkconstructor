export function installTextCaret(canvas: HTMLElement, signal: AbortSignal) {
  const caret = document.createElement('span');
  caret.className = 'canvas-text-caret';
  caret.hidden = true;
  caret.setAttribute('aria-hidden', 'true');
  document.body.append(caret);

  let field: HTMLElement | undefined;
  let frame = 0;
  let composing = false;
  const forcedColors = window.matchMedia('(forced-colors: active)');
  const resize = new ResizeObserver(schedule);
  resize.observe(canvas);

  function paint() {
    frame = 0;
    const active = document.activeElement;
    const next =
      active instanceof HTMLElement && active.matches('.inline-editable') && canvas.contains(active)
        ? active
        : undefined;
    if (field !== next) {
      if (field) {
        field.classList.remove('has-canvas-caret');
        resize.unobserve(field);
      }
      field = next;
      if (field) resize.observe(field);
      composing = false;
    }
    const selection = document.getSelection();
    const rect =
      field &&
      document.hasFocus() &&
      !composing &&
      !forcedColors.matches &&
      selection?.isCollapsed &&
      selection.rangeCount &&
      field.contains(selection.anchorNode)
        ? selection.getRangeAt(0).getClientRects()[0]
        : undefined;
    let visible = false;
    if (field && rect?.height) {
      const bounds = field.getBoundingClientRect();
      const x = Math.max(bounds.left, Math.min(rect.left, bounds.right - 1));
      const y = rect.top + rect.height / 2;
      // A body overlay must also respect the canvas scroll container and dialogs.
      visible = field.contains(document.elementFromPoint(x, y));
      if (visible) {
        const height = Math.max(8, Math.round(rect.height * 0.65));
        caret.style.left = x + 'px';
        caret.style.top = y - height / 2 + 'px';
        caret.style.height = height + 'px';
      }
    }
    caret.hidden = !visible;
    field?.classList.toggle('has-canvas-caret', visible);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  document.addEventListener('selectionchange', schedule, { signal });
  for (const type of ['focusin', 'focusout', 'input'])
    canvas.addEventListener(type, schedule, { signal });
  for (const type of ['blur', 'focus', 'scroll', 'resize'])
    window.addEventListener(type, schedule, { capture: true, passive: true, signal });
  canvas.addEventListener(
    'compositionstart',
    () => {
      composing = true;
      schedule();
    },
    { signal },
  );
  canvas.addEventListener(
    'compositionend',
    () => {
      composing = false;
      schedule();
    },
    { signal },
  );
  forcedColors.addEventListener('change', schedule, { signal });
  signal.addEventListener(
    'abort',
    () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      field?.classList.remove('has-canvas-caret');
      caret.remove();
    },
    { once: true },
  );
}
