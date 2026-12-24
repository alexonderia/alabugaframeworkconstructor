import { initComponents } from '@alabuga/framework/components';
import { enhanceFilePicker } from './file-picker';
import { fitSelectWidth } from './select-width';
import { resolveTypographySelect } from './typography-values';
import { actionIcon, type ActionIcon } from './action-icons';

function iconOptions(select: HTMLSelectElement) {
  if (select.dataset.iconOptions !== 'alignment') return () => {};
  const list = select.parentElement?.querySelector<HTMLElement>('.af-select-list');
  if (!list) return () => {};
  list.classList.add('quick-alignment-options');
  const sync = () => {
    list.querySelectorAll<HTMLElement>('[role="option"]').forEach((row, index) => {
      const option = select.options[index];
      if (!option || row.querySelector('svg')) return;
      row.setAttribute('aria-label', option.label);
      row.title = option.label;
      row.textContent = '';
      row.append(actionIcon(option.value ? (`align-${option.value}` as ActionIcon) : 'reset'));
    });
  };
  const observer = new MutationObserver(sync);
  observer.observe(list, { childList: true, subtree: true });
  sync();
  return () => observer.disconnect();
}
const mounted = new WeakMap<HTMLElement, () => void>();
/** Enhance only editor controls. Never walk the author-controlled canvas. */
export function mountControls(root: HTMLElement) {
  disposeControls(root);
  // Options inside a wrapping label must not activate the backing native select.
  const suppressNativeSelect = (event: MouseEvent) => {
    if (
      event.target instanceof Element &&
      event.target.closest('select.af-select--enhanced, .af-select-list [role="option"]')
    )
      event.preventDefault();
  };
  root.addEventListener('click', suppressNativeSelect);
  const controls = new Map<HTMLElement, () => void>();
  const sync = () => {
    for (const control of root.querySelectorAll<HTMLElement>(
      '.editor-inspector .af-btn:not(.af-btn--sm,.af-btn--lg)',
    ))
      control.classList.add('af-btn--sm');
    for (const field of root.querySelectorAll<HTMLElement>(
      '.editor-inspector input.af-input:not(.af-input--sm,[type=color],[type=file]), .editor-header input.af-input:not(.af-input--sm)',
    ))
      field.classList.add('af-input--sm');
    for (const select of root.querySelectorAll<HTMLElement>(
      '.editor-inspector select.af-select:not(.af-select--sm)',
    ))
      select.classList.add('af-select--sm');
    for (const [control, cleanup] of controls)
      if (!root.contains(control)) {
        cleanup();
        controls.delete(control);
      }
    for (const control of root.querySelectorAll<HTMLElement>(
      'select.af-select,input.af-datepicker[type=date],.af-field input[type=file]',
    )) {
      if (
        controls.has(control) ||
        control.closest('.widget-tools[hidden]') ||
        control.closest('.af-document--page,.af-document--presentation')
      )
        continue;
      // Framework observes option/value changes itself, including dynamic lists.
      const dispose =
        control instanceof HTMLInputElement && control.type === 'file'
          ? enhanceFilePicker(control)
          : initComponents(control);
      const disposeWidth =
        control instanceof HTMLSelectElement ? fitSelectWidth(control) : () => {};
      const disposeTypography =
        control instanceof HTMLSelectElement ? resolveTypographySelect(control) : () => {};
      const disposeIcons = control instanceof HTMLSelectElement ? iconOptions(control) : () => {};
      controls.set(control, () => {
        disposeIcons();
        disposeTypography();
        disposeWidth();
        dispose();
      });
    }
  };
  const observer = new MutationObserver((records) => {
    if (
      records.some(({ type, target, addedNodes, removedNodes }) => {
        if (!(target instanceof Element)) return false;
        if (target.closest('.af-document--page,.af-document--presentation')) return false;
        if (type === 'attributes') return target.matches('.widget-tools:not([hidden])');
        // Text changes never introduce editor controls.
        return [...addedNodes, ...removedNodes].some((node) => node instanceof Element);
      })
    )
      sync();
  });
  observer.observe(root, { childList: true, subtree: true, attributeFilter: ['hidden'] });
  sync();
  const cleanup = () => {
    observer.disconnect();
    root.removeEventListener('click', suppressNativeSelect);
    for (const dispose of controls.values()) dispose();
    controls.clear();
  };
  mounted.set(root, cleanup);
  return () => disposeControls(root);
}
export function disposeControls(root: HTMLElement) {
  for (const node of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
    mounted.get(node)?.();
    mounted.delete(node);
  }
}
