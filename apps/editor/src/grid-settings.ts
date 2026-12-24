import type { AFDocument, Section } from '@alabuga/framework/schema';
import { alabugaGrid } from './framework-grid-adapter';
import { applyInheritedGrid, hasSectionGrid } from './document-grid';
import { el, button } from './ui';
import { inputField } from './ui-fields';
import { guideControls } from './guide-controls';
import { editTemplateInfo } from './template-metadata';
import { defaultGuideSettings } from './layout-guides';

export function applyStandardGrid(document: AFDocument, index: number) {
  applyInheritedGrid(document, index, alabugaGrid());
  const settings = editTemplateInfo(document).layoutGuides;
  if (settings) {
    if (hasSectionGrid(document, document.pages[index].id))
      settings.sections[document.pages[index].id] = defaultGuideSettings();
    else settings.document = defaultGuideSettings();
  }
}

export function gridScopeControl(
  host: HTMLElement,
  document: AFDocument,
  index: number,
  commit: (edit: (doc: AFDocument) => void, local: boolean) => boolean,
) {
  guideControls(host, document, index, commit);
}

/** Optional frame fields share the existing grid form, draft and undo transaction. */
export function gridFrameFields(
  host: HTMLElement,
  draft: Section['grid'],
  kind: AFDocument['kind'],
) {
  if (!draft.frame) return;
  const margins = el('fieldset', 'settings-subsection settings-pair');
  margins.append(el('legend', '', 'Поля холста'));
  host.append(margins);
  margins.append(
    el('p', 'af-help', `${draft.frame.width}×${draft.frame.height} · поля сетки в пикселях`),
  );
  for (const [key, label] of [
    ['left', 'Поле слева, px'],
    ['right', 'Поле справа, px'],
    ['top', 'Поле сверху, px'],
    ['bottom', 'Поле снизу, px'],
  ] as const) {
    const field = inputField(
      margins,
      label,
      draft.frame[key],
      (value) => {
        draft.frame![key] = Number(value);
      },
      'number',
    );
    field.min = '0';
    field.max = '2000';
    field.required = true;
  }
  if (kind === 'page' && draft.responsive) {
    const responsive = el('fieldset', 'settings-subsection settings-pair');
    responsive.append(el('legend', '', 'Планшет и телефон'));
    host.append(responsive);
    for (const [key, label] of [
      ['tabletColumns', 'Колонки на планшете'],
      ['mobileColumns', 'Колонки на телефоне'],
    ] as const) {
      const field = inputField(
        responsive,
        label,
        draft.responsive[key],
        (value) => {
          draft.responsive![key] = Number(value);
        },
        'number',
      );
      field.min = '1';
      field.max = '24';
      field.required = true;
    }
  }
}

export function gridActionButtons(discard: () => void, reset: () => void) {
  const submit = el('button', 'af-btn', 'Применить сетку');
  submit.type = 'submit';
  return [
    submit,
    button('Отменить изменения сетки', discard, 'af-btn af-btn--ghost af-btn--sm'),
    standardGridButton(reset),
  ];
}

function standardGridButton(apply: () => void) {
  return button('Применить стандартную сетку', apply, 'af-btn af-btn--secondary af-btn--sm');
}
