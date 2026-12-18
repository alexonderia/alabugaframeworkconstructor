import { el, iconButton } from './ui';

/** Display a title in a compact field without changing stored line breaks on open. */
export const headingFieldValue = (text: string) => text.replace(/[\r\n]+/g, ' ');

/** Labels and controls share the Framework contract in every Constructor form. */
function labelled<T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
  host: HTMLElement,
  title: string,
  control: T,
) {
  const label = el('label', 'af-field');
  control.setAttribute('aria-label', title);
  label.append(el('span', 'af-label', title), control);
  host.append(label);
  return control;
}

export function inputField(
  host: HTMLElement,
  title: string,
  value: string | number,
  update: (value: string) => void,
  type = 'text',
) {
  const control = el('input', 'af-input');
  control.type = type;
  control.value = String(value);
  control.addEventListener('input', () => update(control.value));
  return labelled(host, title, control);
}

export function textareaField(
  host: HTMLElement,
  title: string,
  value: string,
  update: (value: string) => void,
) {
  const control = el('textarea', 'af-textarea');
  control.value = value;
  control.rows = 3;
  control.addEventListener('input', () => update(control.value));
  return labelled(host, title, control);
}

export function selectField(
  host: HTMLElement,
  title: string,
  value: string,
  options: Record<string, string>,
  update: (value: string) => void,
) {
  const control = el('select', 'af-select');
  for (const [key, text] of Object.entries(options)) {
    const option = el('option', '', text);
    option.value = key;
    control.append(option);
  }
  // A valid saved custom value must stay visible even when absent from presets.
  if (value && !Object.hasOwn(options, value)) {
    const option = el('option', '', value);
    option.value = value;
    control.append(option);
  }
  control.value = value;
  control.addEventListener('change', () => update(control.value));
  return labelled(host, title, control);
}

export function checkboxField(
  host: HTMLElement,
  title: string,
  value: boolean,
  update: (value: boolean) => void,
) {
  const label = el('label', 'af-check'),
    control = el('input', 'af-checkbox');
  control.type = 'checkbox';
  control.checked = value;
  control.addEventListener('change', () => update(control.checked));
  label.append(control, document.createTextNode(title));
  host.append(label);
  return control;
}

/** Framework input with its leading color slot and trailing clear action. */
export function colorField(
  host: HTMLElement,
  title: string,
  value: string | undefined,
  inherited: string,
  update: (value: string | undefined) => void,
) {
  const row = el('div', 'settings-color-control');
  const leading = el('span', 'af-placeholder-icon settings-color-leading');
  const swatch = el('input', 'af-input settings-color-picker');
  swatch.type = 'color';
  swatch.value = value ?? inherited;
  swatch.setAttribute('aria-label', 'Выбрать цвет: ' + title);
  const field = inputField(row, title, value ?? '', () => {});
  leading.style.backgroundColor = value ?? inherited;
  field.placeholder = inherited.toUpperCase();
  field.pattern = '#[0-9a-fA-F]{6}';
  field.maxLength = 7;
  const feedback = fieldFeedback(field, 'Цвет в формате #RRGGBB.');
  field.addEventListener('input', () => {
    if (!feedback.validate()) return;
    if (field.value) {
      swatch.value = field.value;
      leading.style.backgroundColor = field.value;
    }
    update(field.value || undefined);
  });
  swatch.addEventListener('change', () => update(swatch.value));
  leading.append(swatch);
  host.append(row);
  const shell = inputReset(field, title, value !== undefined, () => update(undefined));
  shell.prepend(leading);
  shell.closest('.af-field')?.append(feedback.message);
  return field;
}

export function numberField(
  host: HTMLElement,
  title: string,
  value: number | undefined,
  options: { min: number; max: number; step: number },
  update: (value: number | undefined) => void,
) {
  const row = el('div', 'settings-number-control');
  const field = inputField(row, title, value ?? '', () => {}, 'number');
  field.min = String(options.min);
  field.max = String(options.max);
  field.step = String(options.step);
  field.placeholder = 'Авто';
  const feedback = fieldFeedback(
    field,
    `От ${options.min} до ${options.max}; шаг ${options.step}.`,
  );
  field.addEventListener('input', () => {
    if (feedback.validate()) update(field.value === '' ? undefined : Number(field.value));
  });
  host.append(row);
  inputReset(field, title, value !== undefined, () => update(undefined))
    .closest('.af-field')
    ?.append(feedback.message);
  return field;
}

function inputReset(field: HTMLInputElement, title: string, manual: boolean, reset: () => void) {
  const shell = el('span', 'af-input-wrap settings-input-shell');
  const control = iconButton(
    'Сбросить: ' + title,
    reset,
    'close',
    'af-btn af-btn--clear af-btn--sm af-btn--icon af-btn--round settings-input-reset',
  );
  control.querySelector('.af-icon')?.classList.add('af-icon--sm');
  control.removeAttribute('title');
  field.replaceWith(shell);
  shell.append(field, control);
  const original = shell.closest('label.af-field');
  if (original) {
    field.id ||= 'setting-input-' + crypto.randomUUID();
    const container = el('div', 'af-field');
    const caption = el(
      'label',
      'af-label',
      original.querySelector('.af-label')?.textContent ?? title,
    );
    caption.htmlFor = field.id;
    original.replaceWith(container);
    container.append(caption, shell);
  }
  control.hidden = !manual && !field.value;
  field.addEventListener('input', () => {
    control.hidden = !manual && !field.value;
  });
  return shell;
}

function fieldFeedback(field: HTMLInputElement, text: string) {
  const message = el('span', 'af-help settings-field-feedback', text);
  message.id = 'field-error-' + crypto.randomUUID();
  message.hidden = true;
  message.setAttribute('aria-live', 'polite');
  field.setAttribute('aria-describedby', message.id);
  return {
    message,
    validate() {
      const valid = field.validity.valid;
      message.hidden = valid;
      field.setAttribute('aria-invalid', String(!valid));
      return valid;
    },
  };
}
