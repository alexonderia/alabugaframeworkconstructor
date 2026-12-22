import { el } from './ui';

/** Edit the structural name in its tree row without opening a dialog. */
export function renameLayer(
  label: HTMLElement,
  current: string,
  saveName: (name: string) => boolean,
  restoreFocus: () => void,
) {
  if (!label.isConnected || label.parentElement?.querySelector('.layer-name-input')) return;
  const input = el('input', 'af-input af-input--sm layer-name-input');
  input.setAttribute('aria-label', 'Название в структуре');
  input.maxLength = 200;
  input.value = current;
  input.placeholder = label.textContent ?? '';
  let finishing = false;
  const finish = (save: boolean, focus: boolean) => {
    if (finishing) return;
    finishing = true;
    const name = input.value.trim();
    if (save && input.isConnected && name !== current && !saveName(name)) {
      finishing = false;
      input.focus();
      return;
    }
    label.hidden = false;
    input.remove();
    if (focus) restoreFocus();
  };
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      finish(event.key === 'Enter', true);
    }
  });
  input.addEventListener('blur', () => finish(true, false));
  label.before(input);
  label.hidden = true;
  input.focus();
  input.select();
}
