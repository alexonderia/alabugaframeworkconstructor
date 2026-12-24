import type { AFDocument } from '@alabuga/framework/schema';
import { gridFrame, gridRows } from '@alabuga/document-core';
import { editTemplateInfo, templateInfo } from './template-metadata';
import {
  defaultGuideSettings,
  guideSettingsSchema,
  guideTracks,
  newGuide,
  sectionGuideSettings,
  type Guide,
  type GuideSettings,
} from './layout-guides';
import {
  hasSectionGrid,
  applyInheritedGrid,
  applyDocumentGrid,
  documentGrid,
  setSectionGrid,
} from './document-grid';
import { alabugaGrid } from './framework-grid-adapter';
import { el, button, iconButton, settingsGroup } from './ui';
import { actionIcon } from './action-icons';
import { settingsInfo } from './control-hints';
import { checkboxField, inputField, selectField } from './ui-fields';

const drafts = new WeakMap<
  HTMLElement,
  { settings: GuideSettings; dirty: boolean; documentScope: boolean; discard: () => void }
>();

export function discardGuideDrafts(host: HTMLElement) {
  for (const element of host.querySelectorAll<HTMLElement>('[data-guide-settings]'))
    drafts.get(element)?.discard();
}

function applyGuideSettings(
  doc: AFDocument,
  index: number,
  draft: GuideSettings,
  documentScope = false,
) {
  const next = guideSettingsSchema.parse(draft),
    section = doc.pages[index],
    f = gridFrame(documentScope ? documentGrid(doc) : section.grid);
  if (!documentScope && !hasSectionGrid(doc, section.id)) setSectionGrid(doc, section.id, true);
  for (const guide of next.layers) {
    const length = guide.type === 'rows' ? f.height : f.width;
    if (
      !guideTracks(
        guide,
        length,
        guide.type === 'rows' ? { start: f.top, end: f.bottom } : { start: f.left, end: f.right },
      ).length
    )
      throw new Error('Поля, размеры и промежутки не оставляют места для направляющих.');
  }
  const previous = documentScope
    ? (templateInfo(doc)?.layoutGuides?.document ?? defaultGuideSettings())
    : sectionGuideSettings(doc, section.id);
  if (next.source === 'framework' && previous.source !== 'framework') {
    if (documentScope) applyDocumentGrid(doc, alabugaGrid());
    else applyInheritedGrid(doc, index, alabugaGrid());
  }
  if (next.source === 'framework' && next.layers.length) {
    const grid = structuredClone(documentScope ? documentGrid(doc) : doc.pages[index].grid);
    const columns = next.layers.find((layer) => layer.type === 'columns');
    const rows = next.layers.find((layer) => layer.type === 'rows');
    if (columns?.count) grid.columns = columns.count;
    if (rows) grid.rowHeight = rows.size;
    grid.gap = columns?.gutter ?? rows?.gutter ?? grid.gap;
    if (documentScope) applyDocumentGrid(doc, grid);
    else applyInheritedGrid(doc, index, grid);
  }
  const info = editTemplateInfo(doc);
  info.layoutGuides ??= { document: defaultGuideSettings(), sections: {} };
  if (!documentScope && hasSectionGrid(doc, section.id))
    info.layoutGuides.sections[section.id] = structuredClone(next);
  else info.layoutGuides.document = structuredClone(next);
}

export function applyGuideDraft(doc: AFDocument, index: number, host: HTMLElement) {
  for (const element of host.querySelectorAll<HTMLElement>('[data-guide-settings]')) {
    const draft = drafts.get(element);
    if (draft?.dirty) applyGuideSettings(doc, index, draft.settings, draft.documentScope);
  }
}

export function hasGuideDraft(host: HTMLElement) {
  return [...host.querySelectorAll<HTMLElement>('[data-guide-settings]')].some(
    (element) => drafts.get(element)?.dirty,
  );
}

export function guideControls(
  host: HTMLElement,
  document: AFDocument,
  index: number,
  commit: (edit: (doc: AFDocument) => void, local: boolean) => boolean,
  documentScope = false,
) {
  const section = document.pages[index];
  const local = !documentScope && hasSectionGrid(document, section.id);
  let original = structuredClone(
    documentScope
      ? (templateInfo(document)?.layoutGuides?.document ?? defaultGuideSettings())
      : sectionGuideSettings(document, section.id),
  );
  const draft = structuredClone(original);
  const { group: details, body } = settingsGroup(
    'Направляющие',
    'settings-disclosure guide-settings',
  );
  details.open = true;
  details.classList.toggle('guide-settings-document', documentScope);
  details.dataset.guideSettings = 'true';
  details.querySelector('summary')!.classList.add('guide-disclosure-trigger');
  let active = true;
  const state = {
    settings: draft,
    dirty: false,
    documentScope,
    discard: () => {
      active = false;
      state.dirty = false;
      clearTimeout(liveTimer);
    },
  };
  drafts.set(details, state);
  body.classList.add('guide-settings-body');
  const inherit = button(
    'Применить сетку как во всём документе',
    () => commit((doc) => setSectionGrid(doc, section.id, false), false),
    'af-btn af-btn--secondary af-btn--sm',
  );
  const context = el('p', 'guide-context');
  const updateScope = (own: boolean) => {
    inherit.hidden = !own;
    context.textContent = documentScope
      ? 'Документ · все наследующие разделы'
      : own
        ? document.kind === 'page'
          ? 'Только эта секция'
          : 'Только этот слайд'
        : 'Общая сетка документа';
  };
  updateScope(local);
  body.append(context);
  if (!documentScope) body.append(inherit);
  const scope = documentScope
    ? undefined
    : checkboxField(
        host,
        document.kind === 'page' ? 'Своя сетка для этой секции' : 'Своя сетка для этого слайда',
        local,
        (own) => {
          if (commit((doc) => setSectionGrid(doc, section.id, own), own)) updateScope(own);
          else if (scope) scope.checked = !own;
        },
      );
  if (scope) scope.dataset.guideSettings = '';

  const feedback = el('p', 'af-help guide-feedback');
  feedback.setAttribute('aria-live', 'polite');
  const list = el('div', 'guide-layer-list');
  const editor = el('div', 'guide-layer-editor');
  editor.id = 'guide-editor-' + crypto.randomUUID();
  editor.setAttribute('role', 'group');
  editor.setAttribute('aria-label', 'Параметры выбранного слоя');
  editor.setAttribute('popover', 'auto');
  editor.addEventListener(
    'invalid',
    () => {
      selected = editor.dataset.guideId;
      editor.hidden = false;
      if (!editor.matches(':popover-open')) editor.showPopover();
      renderList();
    },
    true,
  );
  editor.addEventListener('toggle', () => {
    if (!editor.matches(':popover-open')) {
      saveLive();
      if (state.dirty) {
        Object.assign(draft, structuredClone(original));
        state.dirty = false;
        feedback.textContent = '';
      }
      window.removeEventListener('resize', positionEditor);
      selected = undefined;
      editing = undefined;
      restoreSource();
      renderList();
      renderEditor();
    } else {
      window.addEventListener('resize', positionEditor);
      positionEditor();
    }
  });
  function positionEditor() {
    if (!editor.isConnected || !editor.matches(':popover-open')) {
      window.removeEventListener('resize', positionEditor);
      return;
    }
    const bounds = list.getBoundingClientRect();
    const width = Math.min(
      parseFloat(getComputedStyle(details).getPropertyValue('--constructor-settings-width')) || 440,
      window.innerWidth - 24,
    );
    editor.style.width = width + 'px';
    const left = bounds.left - width - 12 >= 12 ? bounds.left - width - 12 : bounds.left;
    editor.style.left = Math.max(12, Math.min(left, window.innerWidth - width - 12)) + 'px';
    editor.style.maxHeight = Math.max(0, window.innerHeight - 24) + 'px';
    const height = editor.getBoundingClientRect().height;
    editor.style.top = Math.max(12, Math.min(bounds.top, window.innerHeight - height - 12)) + 'px';
  }
  let selected: string | undefined;
  let editing: Guide | undefined;
  let pendingSource: GuideSettings['source'] | undefined;
  function customGeometry() {
    if (draft.source !== 'framework') return;
    draft.source = 'custom';
    source.value = 'custom';
  }
  function restoreSource() {
    if (!pendingSource) return;
    draft.source = pendingSource;
    pendingSource = undefined;
    source.value = draft.source;
    source.dispatchEvent(new Event('input'));
  }
  let liveTimer: ReturnType<typeof setTimeout>;
  function mergeEditing() {
    if (!editing || editing.id !== selected) return;
    const index = draft.layers.findIndex((layer) => layer.id === editing!.id);
    if (index < 0) draft.layers.push(structuredClone(editing));
    else draft.layers[index] = structuredClone(editing);
  }
  function saveLive() {
    clearTimeout(liveTimer);
    if (!active || !details.isConnected || !state.dirty) return;
    const invalid = body.querySelector<HTMLInputElement>('input:invalid,select:invalid');
    if (invalid) {
      feedback.textContent = invalid.validationMessage;
      return;
    }
    const parsed = guideSettingsSchema.safeParse(draft);
    if (!parsed.success) return;
    if (commit((doc) => applyGuideSettings(doc, index, parsed.data, documentScope), true)) {
      original = structuredClone(draft);
      state.dirty = false;
      pendingSource = undefined;
      feedback.textContent = '';
      if (scope) {
        scope.checked = true;
        updateScope(true);
      }
      renderList();
    } else feedback.textContent = 'Изменение не применено. Проверьте параметры слоя.';
  }
  function markDirty(immediate = true, fromEditor = false) {
    if (!active) return;
    clearTimeout(liveTimer);
    if (fromEditor) mergeEditing();
    state.dirty = true;
    if (immediate) saveLive();
    else liveTimer = setTimeout(saveLive, 220);
  }
  body.addEventListener('input', (event) =>
    markDirty(false, event.composedPath().includes(editor)),
  );
  body.addEventListener('change', (event) =>
    markDirty(true, event.composedPath().includes(editor)),
  );
  const source = selectField(
    body,
    'Источник сетки',
    draft.source,
    { framework: 'Framework', custom: 'Кастомная' },
    (value) => {
      draft.source = value as GuideSettings['source'];
      draft.layers = frameworkLayers();
      selected = undefined;
      render();
    },
  );
  source.closest('label')!.classList.add('guide-field');
  source.classList.add('af-select--sm');
  function frameworkLayers(): Guide[] {
    const g = documentScope ? documentGrid(document) : section.grid,
      f = gridFrame(g);
    return [
      {
        ...newGuide('columns'),
        id: 'framework-columns',
        count: g.columns,
        gutter: g.gap,
        size: (f.width - f.left - f.right + g.gap) / g.columns - g.gap,
        offset: f.left,
        alignment: 'start',
        color: '#aeb6c2',
        opacity: 0.15,
      },
      {
        ...newGuide('rows'),
        id: 'framework-rows',
        count: gridRows(g),
        size: g.rowHeight,
        offset: f.top,
        alignment: 'start',
        gutter: g.gap,
        color: '#aeb6c2',
        opacity: 0.15,
      },
    ];
  }
  const typeNames = { grid: 'Сетка', columns: 'Колонки', rows: 'Строки' };
  const summary = (guide: Guide) =>
    guide.type === 'grid'
      ? `Сетка · ${guide.size} px`
      : `${typeNames[guide.type]} · ${guide.count ?? 'Auto'}`;
  function renderList() {
    list.replaceChildren();
    for (const guide of draft.layers) {
      const row = el('div', 'guide-layer-row');
      row.classList.toggle('is-active', guide.id === selected);
      row.dataset.guideId = guide.id;
      const open = button(
        summary(guide),
        () => {
          selected = guide.id;
          editing = structuredClone(guide);
          render();
          list
            .querySelector<HTMLButtonElement>('.guide-layer-row.is-active .guide-layer-open')
            ?.focus();
        },
        'af-btn af-btn--clear af-btn--sm guide-layer-open',
      );
      open.setAttribute('aria-expanded', String(guide.id === selected));
      open.setAttribute('aria-controls', editor.id);
      open.prepend(actionIcon(guide.type === 'rows' ? 'rows' : 'columns'));
      const visibility = iconButton(
        `${guide.visible ? 'Скрыть' : 'Показать'} слой ${typeNames[guide.type]}`,
        () => {
          guide.visible = !guide.visible;
          markDirty();
          renderList();
          list
            .querySelectorAll<HTMLButtonElement>('.guide-layer-visibility')
            [draft.layers.indexOf(guide)]?.focus();
        },
        guide.visible ? 'eye' : 'eye-off',
        'af-btn af-btn--clear af-btn--sm guide-layer-visibility',
      );
      visibility.setAttribute('aria-pressed', String(guide.visible));
      visibility.title = guide.visible ? 'Скрыть слой' : 'Показать слой';
      const kind = el('span', 'guide-layer-kind', typeNames[guide.type]);
      row.dataset.guideType = guide.type;
      if (!documentScope && draft.source === 'custom') {
        const move = (delta: number) => {
          const index = draft.layers.indexOf(guide),
            target = index + delta;
          if (target < 0 || target >= draft.layers.length) return;
          draft.layers.splice(index, 1);
          draft.layers.splice(target, 0, guide);
          markDirty();
          renderList();
          list
            .querySelector<HTMLElement>(
              `[data-guide-id="${CSS.escape(guide.id)}"] .guide-layer-open`,
            )
            ?.focus();
        };
        open.draggable = true;
        open.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
        open.addEventListener('dragstart', (event) =>
          event.dataTransfer?.setData(
            'application/x-alabuga-layer',
            String(draft.layers.indexOf(guide)),
          ),
        );
        open.addEventListener('keydown', (event) => {
          if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            event.preventDefault();
            move(event.key === 'ArrowUp' ? -1 : 1);
          }
        });
        row.addEventListener('dragover', (event) => event.preventDefault());
        row.addEventListener('drop', (event) => {
          event.preventDefault();
          const raw = event.dataTransfer?.getData('application/x-alabuga-layer');
          if (!raw) return;
          const from = Number(raw),
            to = draft.layers.indexOf(guide);
          if (!Number.isInteger(from) || from < 0 || from >= draft.layers.length) return;
          const [item] = draft.layers.splice(from, 1);
          draft.layers.splice(to, 0, item);
          markDirty();
          renderList();
        });
      }
      row.append(open, kind, visibility);
      if (draft.source === 'custom') {
        row.append(
          iconButton(
            `Удалить слой ${typeNames[guide.type]}`,
            () => {
              draft.layers.splice(draft.layers.indexOf(guide), 1);
              if (selected === guide.id) selected = undefined;
              markDirty();
              render();
            },
            'delete',
            'af-btn af-btn--clear af-btn--sm',
          ),
        );
      }
      list.append(row);
    }
    if (!draft.layers.length)
      list.append(el('p', 'af-help', 'Добавьте сетку, колонки или строки.'));
  }
  function renderEditor() {
    editor.replaceChildren();
    const guide = editing?.id === selected ? editing : undefined;
    editor.hidden = !guide;
    if (!guide) {
      if (editor.matches(':popover-open')) editor.hidePopover();
      return;
    }
    editor.dataset.guideId = guide.id;
    const header = el('div', 'guide-editor-heading');
    header.append(
      el('strong', '', 'Слой: ' + summary(guide)),
      settingsInfo(
        'О выбранном слое',
        'Изменения применяются сразу. Ctrl+Z отменяет последнее изменение.',
      ),
      iconButton(
        'Закрыть параметры слоя',
        () => {
          selected = undefined;
          editing = undefined;
          restoreSource();
          render();
        },
        'close',
        'af-btn af-btn--clear af-btn--sm',
      ),
    );
    editor.append(header);
    function field(control: HTMLElement) {
      control.closest('label')!.classList.add('guide-field');
      control.classList.add(control.tagName === 'SELECT' ? 'af-select--sm' : 'af-input--sm');
    }
    function number(
      key: 'size' | 'margin' | 'offset' | 'gutter',
      label: string,
      min: number,
      max: number,
    ) {
      const control = inputField(
        editor,
        label,
        guide![key],
        (value) => {
          guide![key] = Number(value);
          if (draft.source === 'framework') {
            if (key === 'gutter') {
              for (const layer of draft.layers) layer.gutter = Number(value);
            } else if (key !== 'size' || guide!.type !== 'rows') customGeometry();
          }
          header.querySelector('strong')!.textContent = 'Слой: ' + summary(guide!);
        },
        'number',
      );
      control.min = String(min);
      control.max = String(max);
      control.required = true;
      control.step = 'any';
      if (draft.source === 'framework') {
        if (key === 'size' && guide!.type === 'rows') {
          control.min = '32';
          control.max = '160';
        }
        if (key === 'gutter') control.max = '48';
      }
      field(control);
      control.closest('label')!.dataset.guideNumber = key;
    }
    {
      field(
        selectField(editor, 'Тип направляющих', guide.type, typeNames, (value) => {
          customGeometry();
          guide.type = value as Guide['type'];
          markDirty(true, true);
          render();
        }),
      );
      if (guide.type !== 'grid') {
        const count = inputField(
          editor,
          'Количество',
          guide.count ?? '',
          (value) => {
            guide.count = value === '' ? null : Number(value);
            if (guide.type !== 'columns' || guide.count === null) customGeometry();
            renderList();
          },
          'number',
        );
        count.placeholder = 'Auto';
        count.min = '1';
        count.max = '1000';
        if (draft.source === 'framework' && guide.type === 'columns') count.max = '24';
        field(count);
        count.addEventListener('change', renderEditor);
        const alignmentControl = selectField(
          editor,
          'Выравнивание',
          guide.alignment,
          {
            stretch: 'Растянуть',
            start: guide.type === 'columns' ? 'Слева' : 'Сверху',
            center: 'По центру',
            end: guide.type === 'columns' ? 'Справа' : 'Снизу',
          },
          (value) => {
            customGeometry();
            guide.alignment = value as Guide['alignment'];
            markDirty(true, true);
            renderEditor();
          },
        );
        field(alignmentControl);
        alignmentControl.closest('label')!.dataset.guideAlignment = 'true';
      }
      if (guide.type === 'grid' || guide.alignment !== 'stretch' || guide.count === null)
        number(
          'size',
          guide.type === 'columns'
            ? 'Ширина, px'
            : guide.type === 'rows'
              ? 'Высота, px'
              : 'Размер ячейки, px',
          1,
          7680,
        );
      else {
        const auto = inputField(
          editor,
          guide.type === 'columns' ? 'Ширина, px' : 'Высота, px',
          'Auto',
          () => {},
        );
        auto.disabled = true;
        field(auto);
        auto.closest('label')!.dataset.guideNumber = 'size';
      }
      if (guide.type !== 'grid') {
        if (guide.alignment === 'stretch') number('margin', 'Поля, px', 0, 4000);
        else if (guide.alignment !== 'center') number('offset', 'Смещение, px', 0, 7680);
        number('gutter', 'Промежуток, px', 0, 1000);
      }
    }
    const dimensions = el('div', 'guide-dimensions');
    const gutter = editor.querySelector<HTMLElement>('[data-guide-number=gutter]');
    dimensions.append(
      ...editor.querySelectorAll<HTMLElement>(
        '[data-guide-number]:not([data-guide-number=gutter])',
      ),
    );
    const alignmentField = editor.querySelector<HTMLElement>('[data-guide-alignment]');
    if (alignmentField) dimensions.append(alignmentField);
    if (dimensions.children.length) editor.append(dimensions);
    if (gutter) editor.append(gutter);
    const colorRow = el('div', 'guide-color-row');
    field(inputField(colorRow, 'Цвет', guide.color, (value) => (guide.color = value), 'color'));
    const opacity = inputField(
      colorRow,
      'Непрозрачность, %',
      guide.opacity * 100,
      (value) => (guide.opacity = Number(value) / 100),
      'number',
    );
    opacity.min = '0';
    opacity.max = '100';
    opacity.required = true;
    opacity.classList.add('af-input--sm');
    editor.append(colorRow);
    checkboxField(editor, 'Привязка к этому слою', guide.snap, (value) => (guide.snap = value));
    if (!editor.matches(':popover-open')) editor.showPopover();
    positionEditor();
  }
  function render() {
    if (draft.source === 'framework' && !draft.layers.length) draft.layers = frameworkLayers();
    renderList();
    renderEditor();
    add.hidden = documentScope && draft.source !== 'custom';
  }
  const add = button(
    'Добавить слой',
    () => {
      if (draft.source === 'framework') {
        pendingSource = 'framework';
        draft.source = 'custom';
        source.value = 'custom';
        source.dispatchEvent(new Event('input'));
      }
      if (draft.layers.length >= 20) {
        feedback.textContent = 'Можно добавить до 20 слоёв.';
        return;
      }
      const guide = newGuide('grid');
      selected = guide.id;
      editing = structuredClone(guide);
      render();
      markDirty(true, true);
    },
    'af-btn af-btn--clear af-btn--sm',
    'add',
  );
  add.setAttribute('aria-label', 'Добавить слой направляющих');
  const layerHeading = el('div', 'guide-editor-heading');
  layerHeading.append(el('strong', '', 'Слои'), add);
  body.append(
    layerHeading,
    list,
    editor,
    el('p', 'af-help guide-effect', 'Изменения применяются сразу. Ctrl+Z — отмена.'),
    feedback,
  );
  details.append(body);
  host.append(details);
  render();
}
