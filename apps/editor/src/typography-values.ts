import { el } from '@alabuga/framework/dom';

export type TypographyValue = 'font' | 'face' | 'size' | 'lineHeight' | 'letterSpacing';

/** Read unscaled CSS values from the text that the author sees on the canvas. */
export function typographyValue(id: string, key: TypographyValue): string | undefined {
  const box = document.querySelector(`#canvas [data-widget-id="${CSS.escape(id)}"]`);
  const sample =
    box?.querySelector<HTMLElement>('.af-prose .inline-editable') ??
    box?.querySelector<HTMLElement>('.af-prose > :is(p,h1,h2,h3,h4,h5,h6,ul,ol,a,.af-alert)') ??
    box?.querySelector<HTMLElement>('.af-prose');
  if (!sample) return;
  const style = getComputedStyle(sample);
  const size = parseFloat(style.fontSize);
  const rounded = (n: number) => String(Math.round(n * 100) / 100);
  switch (key) {
    case 'font':
      return style.fontFamily
        .split(',')[0]
        .trim()
        .replace(/^["']|["']$/g, '');
    case 'face':
      return style.fontStyle === 'italic'
        ? 'Курсив'
        : Number(style.fontWeight) >= 600
          ? 'Полужирный'
          : 'Обычный';
    case 'size':
      return rounded(size);
    case 'lineHeight':
      return style.lineHeight === 'normal'
        ? 'normal'
        : rounded(parseFloat(style.lineHeight) / size);
    case 'letterSpacing':
      return style.letterSpacing === 'normal' ? '0' : rounded(parseFloat(style.letterSpacing));
  }
}

/** Keep inherited display values in sync without writing them into the document. */
export function resolveTypographySelect(select: HTMLSelectElement) {
  const key = select.dataset.typographyValue as TypographyValue | undefined;
  const id = select.dataset.typographyWidget;
  const box = select.closest('.af-select-box');
  if (!key || !id || !box) return () => {};
  const input = select.dataset.typographyInput
    ? (document.getElementById(select.dataset.typographyInput) as HTMLInputElement | null)
    : null;
  const display = !input ? el('span', 'typography-resolved-value') : null;
  if (display) {
    display.setAttribute('aria-hidden', 'true');
    box.append(display);
  }
  let frame = 0;
  const sync = () => {
    frame = 0;
    const inherited = select.value === '';
    const value = typographyValue(id, key);
    if (display) {
      display.hidden = !inherited;
      box.classList.toggle('typography-inherited', inherited);
      if (value) display.textContent = value;
      const control = box.querySelector('.af-select__control');
      if (inherited && value) control?.setAttribute('aria-valuetext', value);
      else control?.removeAttribute('aria-valuetext');
    }
    if (input && inherited && value && document.activeElement !== input) {
      input.step = 'any';
      // CSS normal line height has no numeric multiplier. Show the CSS keyword.
      input.value = value === 'normal' ? '' : value;
      input.placeholder = value === 'normal' ? 'normal' : '';
    }
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(sync);
  };
  const observer = new MutationObserver(schedule);
  const canvas = document.getElementById('canvas');
  if (canvas)
    observer.observe(canvas, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  select.addEventListener('change', schedule);
  input?.addEventListener('blur', schedule);
  sync();
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    select.removeEventListener('change', schedule);
    input?.removeEventListener('blur', schedule);
    display?.remove();
    box.classList.remove('typography-inherited');
  };
}
