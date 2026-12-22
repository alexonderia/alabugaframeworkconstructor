/** Framework owns selection; the editor fits its popup to all option labels. */
export function fitSelectWidth(select: HTMLSelectElement) {
  const control = select.parentElement?.querySelector<HTMLElement>('.af-select__control');
  const list = select.parentElement?.querySelector<HTMLElement>('.af-select-list');
  if (!control || !list) return () => {};
  const win = select.ownerDocument.defaultView!;
  const lifetime = new AbortController();
  let frame = 0;
  const set = (name: string, value: string) => {
    if (list.style.getPropertyValue(name) !== value) list.style.setProperty(name, value);
  };
  const position = () => {
    frame = 0;
    if (list.hidden || !list.isConnected) return;
    const rect = control.getBoundingClientRect();
    const viewport = win.visualViewport;
    const x = viewport?.offsetLeft ?? 0,
      y = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? select.ownerDocument.documentElement.clientWidth;
    const height = viewport?.height ?? win.innerHeight;
    const available = Math.max(0, width - 16);
    set('--constructor-select-min-width', Math.min(rect.width, available) + 'px');
    set('--constructor-select-max-width', available + 'px');
    const menuWidth = list.getBoundingClientRect().width;
    set('left', Math.max(x + 8, Math.min(rect.left, x + width - 8 - menuWidth)) + 'px');
    const below = Math.max(0, y + height - rect.bottom - 10);
    const above = Math.max(0, rect.top - y - 10);
    const naturalHeight = list.scrollHeight + list.offsetHeight - list.clientHeight;
    const upwards = below < Math.min(naturalHeight, 160) && above > below;
    const menuHeight = Math.min(naturalHeight, 320, upwards ? above : below);
    set('max-height', menuHeight + 'px');
    set('top', (upwards ? rect.top - 2 - menuHeight : rect.bottom + 2) + 'px');
  };
  const schedule = () => {
    if (!frame) frame = win.requestAnimationFrame(position);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(list, {
    attributes: true,
    attributeFilter: ['hidden', 'style'],
    childList: true,
    subtree: true,
    characterData: true,
  });
  const resize = new ResizeObserver(schedule);
  resize.observe(control);
  resize.observe(list);
  list.addEventListener('toggle', schedule, { signal: lifetime.signal });
  win.addEventListener('resize', schedule, { signal: lifetime.signal });
  win.addEventListener('scroll', schedule, {
    signal: lifetime.signal,
    capture: true,
    passive: true,
  });
  void select.ownerDocument.fonts.ready.then(() => {
    if (!lifetime.signal.aborted) schedule();
  });
  return () => {
    lifetime.abort();
    observer.disconnect();
    resize.disconnect();
    win.cancelAnimationFrame(frame);
  };
}
