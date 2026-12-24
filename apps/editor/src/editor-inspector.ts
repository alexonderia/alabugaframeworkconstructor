import { tableCellProperties } from './table-cell-properties';
import type { AFDocument } from '@alabuga/framework/schema';
import { frameworkDom as dom } from './framework-adapter';
import { properties } from './properties';
import { sectionDesign, modalSettings } from './design';
import { widgetLayout } from './widget-layout';
import { headingFieldValue, selectField } from './ui-fields';
import { inspectorLayout } from './inspector-layout';
import { responsiveDrawer } from './responsive-drawer';
import { disposeControls, mountControls } from './component-lifecycle';
import { el, button, invocationTarget, settingsGroup } from './ui';
import { saveCompositionDialog } from './composition-library';
import { restoreUnplaced, placeUnplacedWidget } from './sections';
import { widgetRegistry } from '@alabuga/framework/schema';
import { sectionDisplayName } from './section-name';
import { markWidgetResized, templateInfo, editTemplateInfo } from './template-metadata';
import {
  adaptiveDevice,
  adaptiveGrid,
  adaptivePosition,
  captureAdaptive,
  saveAdaptive,
} from './adaptive-layout';
import { positionBounds } from '@alabuga/document-core';
import {
  applyStandardGrid,
  gridFrameFields,
  gridScopeControl,
  gridActionButtons,
} from './grid-settings';
import { applyInheritedGrid } from './document-grid';
import {
  applyGuideDraft,
  hasGuideDraft,
  guideControls,
  discardGuideDrafts,
} from './guide-controls';
import { controlHints, settingsInfo } from './control-hints';
import { inspectorHelp } from './settings-help';

export type InspectorDraftState = 'valid' | 'pending' | 'invalid';
export interface InspectorContext {
  selected: string;
  section: number;
  documentMode: boolean;
  preview: boolean;
}
interface InspectorActions {
  context: () => InspectorContext;
  document: () => AFDocument;
  change: (
    edit: (document: AFDocument) => void,
    message?: string,
    keepProperties?: boolean,
  ) => boolean;
  select: (id: string, index: number) => void;
  selectDocument: () => void;
  redraw: () => void;
  preserveViewport: (work: () => void) => void;
  fit: (all: boolean) => void;
  openInspector: (id: string, index: number) => void;
  openCatalog: (mode: 'section' | 'widget', index: number) => void;
  preview: () => void;
  removeWidget: () => void;
  duplicateWidget: () => void;
  status: (message: string, error?: boolean) => void;
  errorMessage: () => string;
  isSaved: () => boolean;
  stateChanged: () => void;
}
/** Owns inspector drafts, panel focus and controls without owning the document. */
export class EditorInspector {
  private cellSelection:
    | {
        id: string;
        cell: string;
        range?: { row: number; column: number; bottom: number; right: number };
      }
    | undefined;
  private readonly lifetime = new AbortController();
  private readonly access: ReturnType<typeof responsiveDrawer>;
  private flushDraft = () => true;
  private draftState: InspectorDraftState = 'valid';
  private trigger: HTMLElement | undefined;
  private refreshFrame = 0;
  private closeFocusFrame = 0;
  private releaseCloseFocus = () => {};
  private readonly sectionExtras = el('div', 'settings-group-body section-extra-settings');
  private readonly sectionAdvanced = el('details', 'advanced-grid section-property-group');
  private gridDraft: AFDocument['pages'][number]['grid'] | undefined;
  private readonly gridExtras = el('div', 'af-stack');
  private readonly gridFeedback = el('p', 'af-help');
  private gridTimer: ReturnType<typeof setTimeout> | undefined;
  private titleTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly gridPanel = el('div', 'section-grid-settings');
  private readonly documentBackdrop = el('div', 'document-settings-backdrop');
  constructor(
    private readonly root: HTMLElement,
    private readonly drawer: HTMLElement,
    private readonly host: HTMLElement,
    private readonly canvas: HTMLElement,
    private readonly actions: InspectorActions,
    signal: AbortSignal,
  ) {
    this.canvas.addEventListener(
      'table-cell-settings',
      (event) => {
        const detail = (event as CustomEvent<NonNullable<EditorInspector['cellSelection']>>).detail;
        if (JSON.stringify(this.cellSelection) === JSON.stringify(detail)) return;
        if (!this.flushPendingForms()) return;
        this.cellSelection = detail.cell ? detail : undefined;
        this.drawer.hidden = false;
        this.render(
          this.actions.document(),
          this.actions.document().pages[this.actions.context().section],
        );
      },
      { signal: this.lifetime.signal },
    );
    const headerActions = el('div', 'settings-header-actions');
    const close = this.get('close-inspector');
    close.before(headerActions);
    headerActions.append(
      settingsInfo(
        'О настройках',
        'Изменения сохраняются автоматически в этом браузере. Для сетки используйте «Применить сетку». Действия можно отменить. Для переноса проекта скачайте копию JSON.',
      ),
      close,
    );
    const hints = controlHints(this.drawer, this.lifetime.signal);
    this.documentBackdrop.hidden = true;
    this.documentBackdrop.setAttribute('aria-hidden', 'true');
    root.append(this.documentBackdrop);
    this.documentBackdrop.addEventListener('click', () => this.close(), {
      signal: this.lifetime.signal,
    });
    const visibility = new MutationObserver(() => {
      this.documentBackdrop.hidden =
        this.drawer.hidden || this.drawer.dataset.inspectorView !== 'document';
      if (this.drawer.hidden) hints.hide();
    });
    visibility.observe(this.drawer, {
      attributes: true,
      attributeFilter: ['hidden', 'data-inspector-view'],
    });
    this.lifetime.signal.addEventListener(
      'abort',
      () => {
        visibility.disconnect();
        this.documentBackdrop.remove();
      },
      { once: true },
    );
    this.access = responsiveDrawer(root, drawer, () => this.close(), this.lifetime.signal);
    inspectorLayout(drawer, this.lifetime.signal);
    inspectorHelp(drawer, this.lifetime.signal);
    const settings = this.get<HTMLFormElement>('settings');
    settings.dataset.gridDraft = 'true';
    this.gridFeedback.setAttribute('role', 'status');
    this.gridFeedback.setAttribute('aria-live', 'polite');
    const advancedTitle = el('summary', 'af-btn af-btn--clear');
    const chevron = el('span', 'af-icon af-icon--expand');
    chevron.setAttribute('aria-hidden', 'true');
    advancedTitle.append(el('span', 'settings-group-title', 'Сетка'), chevron);
    this.sectionAdvanced.append(advancedTitle, settings);
    this.get('design-settings').after(this.sectionExtras);
    this.get('design-settings').after(this.sectionAdvanced);
    const gridActions = el('div', 'settings-actions');
    this.gridPanel.setAttribute('role', 'group');
    this.gridPanel.setAttribute('aria-label', 'Слои и сетка');
    this.gridPanel.append(this.gridExtras);
    settings.append(this.gridPanel);
    gridActions.append(
      ...gridActionButtons(
        () => {
          clearTimeout(this.gridTimer);
          const doc = this.actions.document();
          this.loadGridDraft(doc.pages[this.actions.context().section], doc.kind);
          this.gridFeedback.textContent = '';
          this.gridFeedback.classList.remove('af-error');
        },
        () => {
          clearTimeout(this.gridTimer);
          if (!this.flush()) return;
          this.actions.change(
            (d) => applyStandardGrid(d, this.actions.context().section),
            'Стандартная сетка применена. Можно отменить действие.',
          );
        },
      ),
    );
    this.gridPanel.append(gridActions, this.gridFeedback);
    settings.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        if (settings.reportValidity()) settings.dataset.applied = String(this.updateSettings());
      },
      { signal: this.lifetime.signal },
    );
    this.get('page-title').addEventListener('change', () => this.updateSettings(false), {
      signal: this.lifetime.signal,
    });
    settings.addEventListener(
      'input',
      (event) => {
        if ((event.target as HTMLElement).closest('[data-guide-settings]')) return;
        settings.dataset.dirty = 'true';
        this.gridFeedback.classList.remove('af-error');
        clearTimeout(this.gridTimer);
        this.gridTimer = setTimeout(() => {
          if (this.lifetime.signal.aborted || this.drawer.hidden) return;
          if (settings.checkValidity()) this.updateSettings(true, false);
        }, 220);
      },
      { signal: this.lifetime.signal },
    );
    this.get('page-title').addEventListener(
      'input',
      () => {
        clearTimeout(this.titleTimer);
        this.titleTimer = setTimeout(() => {
          if (!this.lifetime.signal.aborted && !this.drawer.hidden) this.updateSettings(false);
        }, 220);
      },
      { signal: this.lifetime.signal },
    );
    settings.addEventListener(
      'invalid',
      (event) => {
        const field = event.target as HTMLInputElement;
        this.gridFeedback.classList.add('af-error');
        this.gridFeedback.textContent =
          (field.closest('label')?.textContent ?? 'Поле') + ': ' + field.validationMessage;
      },
      { capture: true, signal: this.lifetime.signal },
    );
    signal.addEventListener('abort', () => this.destroy(), { once: true });
    if (signal.aborted) this.destroy();
  }
  private get<T extends HTMLElement = HTMLElement>(id: string) {
    return this.root.querySelector<T>('#' + id)!;
  }
  get state() {
    return this.draftState;
  }
  flush() {
    return !this.lifetime.signal.aborted && this.flushDraft();
  }
  discard() {
    discardGuideDrafts(this.drawer);
    clearTimeout(this.gridTimer);
    clearTimeout(this.titleTimer);
    this.flushDraft = () => true;
  }
  flushForHistory() {
    clearTimeout(this.gridTimer);
    clearTimeout(this.titleTimer);
    if (!this.drawer.hidden && !this.drawer.querySelector(':invalid')) {
      this.flushPendingForms();
      this.flushSectionSettings();
    }
  }
  sync() {
    if (this.lifetime.signal.aborted) return;
    this.access.sync();
  }
  private rememberTrigger() {
    const trigger = invocationTarget();
    if (trigger && !this.drawer.contains(trigger)) this.trigger = trigger;
  }
  open(id: string, index: number) {
    this.cellSelection = undefined;
    this.releaseCloseFocus();
    if (!this.flushPendingForms() || !this.flushSectionSettings()) return;
    this.rememberTrigger();
    this.root.classList.remove('outline-open');
    this.actions.select(id, index);
    this.actions.preserveViewport(() => {
      this.drawer.hidden = false;
      this.actions.redraw();
    });
    this.drawer.querySelector('.inspector-body')!.scrollTop = 0;
    (id
      ? (this.drawer.querySelector<HTMLInputElement>('input.af-option__input:checked') ??
        Array.from(this.drawer.querySelectorAll<HTMLElement>('input,textarea')).find(
          (node) => node.getClientRects().length,
        ))
      : (this.drawer.querySelector<HTMLElement>('[role=tab][aria-selected=true]') ??
        Array.from(this.drawer.querySelectorAll<HTMLElement>('input,textarea')).find(
          (node) => node.getClientRects().length,
        ))
    )?.focus({ preventScroll: true });
  }
  openDocument(trigger: HTMLElement) {
    this.releaseCloseFocus();
    if (!this.flushPendingForms() || !this.flushSectionSettings()) return;
    this.trigger = trigger;
    this.root.classList.remove('outline-open');
    this.actions.selectDocument();
    this.drawer.hidden = false;
    this.actions.redraw();
    this.get('document-properties-name').focus({ preventScroll: true });
  }
  openGrid(index: number) {
    if (!this.flushPendingForms() || !this.flushSectionSettings()) return;
    this.open('', index);
    this.drawer.querySelector<HTMLButtonElement>('#slide-tab-structure')?.click();
    const grid = this.drawer.querySelector<HTMLDetailsElement>(
      this.actions.document().kind === 'page' ? '.advanced-grid' : '.slide-grid',
    );
    if (grid) {
      const basics = grid.querySelector<HTMLElement>('.settings-grid');
      if (basics) basics.hidden = false;
      grid.open = true;
      grid.scrollIntoView({ block: 'nearest' });
      grid.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    }
  }
  close() {
    if (!this.flushPendingForms() || !this.flushSectionSettings()) return;
    for (const popup of this.drawer.querySelectorAll<HTMLElement>('[popover]:popover-open'))
      popup.hidePopover();
    this.actions.preserveViewport(() => {
      this.drawer.hidden = true;
      this.root.classList.remove('has-inspector');
    });
    this.canvas.inert = false;
    this.sync();
    const target = () =>
      this.trigger?.isConnected && this.trigger.getClientRects().length
        ? this.trigger
        : (this.canvas.querySelector<HTMLElement>('.af-widget.is-selected') ??
          this.get('page-settings-open'));
    this.releaseCloseFocus();
    const restore = () => {
      if (
        !this.lifetime.signal.aborted &&
        this.drawer.hidden &&
        document.activeElement === document.body &&
        !document.querySelector('dialog[open]')
      )
        target().focus({ preventScroll: true });
    };
    const observer = new MutationObserver(restore),
      interaction = new AbortController();
    const release = () => {
      observer.disconnect();
      interaction.abort();
      cancelAnimationFrame(this.closeFocusFrame);
    };
    this.releaseCloseFocus = release;
    observer.observe(this.canvas, { childList: true, subtree: true });
    document.addEventListener('pointerdown', release, {
      capture: true,
      once: true,
      signal: interaction.signal,
    });
    window.addEventListener('keydown', release, {
      capture: true,
      once: true,
      signal: interaction.signal,
    });
    target().focus({ preventScroll: true });
    this.closeFocusFrame = requestAnimationFrame(() => {
      this.closeFocusFrame = requestAnimationFrame(() => {
        // The runtime can reinsert a selected widget during its next layout.
        // Restore lost focus without taking it from a new control or dialog.
        restore();
      });
    });
  }
  refresh() {
    if (this.lifetime.signal.aborted) return;
    cancelAnimationFrame(this.refreshFrame);
    cancelAnimationFrame(this.closeFocusFrame);
    this.releaseCloseFocus();
    this.refreshFrame = requestAnimationFrame(() => {
      if (
        this.drawer.hidden ||
        this.draftState !== 'valid' ||
        this.drawer.contains(document.activeElement)
      )
        return;
      const body = this.drawer.querySelector<HTMLElement>('.inspector-body')!,
        scroll = body.scrollTop,
        doc = this.actions.document();
      this.render(doc, doc.pages[this.actions.context().section]);
      body.scrollTop = scroll;
    });
  }
  private syncSectionTitle(active: AFDocument['pages'][number]) {
    this.get<HTMLInputElement>('page-title').value = headingFieldValue(active.title);
  }
  render(
    doc: AFDocument,
    active: AFDocument['pages'][number],
    keepProperties = false,
    syncGrid = false,
  ) {
    if (this.lifetime.signal.aborted) return;
    const { selected, section: pageIndex, documentMode, preview } = this.actions.context();
    this.drawer.dataset.inspectorView = documentMode ? 'document' : selected ? 'block' : 'section';
    this.drawer.toggleAttribute('data-compact-settings', !documentMode);
    this.sectionAdvanced.hidden =
      Boolean(selected) ||
      documentMode ||
      preview ||
      doc.kind !== 'page' ||
      this.get('design-settings').dataset.sectionTab === 'style';
    this.sectionExtras.hidden = this.sectionAdvanced.hidden;
    this.get('inspector-title').textContent = documentMode
      ? 'Документ'
      : selected
        ? 'Настройки блока'
        : doc.kind === 'presentation'
          ? 'Настройки слайда'
          : 'Секция';
    if (!keepProperties && syncGrid) {
      this.loadGridDraft(active, doc.kind);
      this.gridFeedback.textContent = '';
      this.gridFeedback.classList.remove('af-error');
    }
    if (!keepProperties) this.syncSectionTitle(active);
    if (documentMode && !preview) {
      if (!keepProperties) this.drawDocumentProperties(doc);
      return;
    }
    this.get('design-settings').hidden = !!selected || preview;
    if (!keepProperties && !selected)
      sectionDesign(
        this.get('design-settings'),
        doc,
        pageIndex,
        (edit) => this.actions.change(edit, 'Настройки сохранены.'),
        {
          device: this.canvas.dataset.device as 'desktop' | 'tablet' | 'mobile',
          setDevice: (device) => {
            const select = this.get<HTMLSelectElement>('device');
            select.value = device;
            select.dispatchEvent(new Event('change', { bubbles: true }));
          },
          fit: () => this.actions.fit(false),
          fitAll: () => this.actions.fit(true),
          editWidget: (id) => this.actions.openInspector(id, pageIndex),
          addTemplate: () => this.actions.openCatalog('section', pageIndex + 1),
          preview: this.actions.preview,
          signal: this.lifetime.signal,
          warning: (message) => this.actions.status(message, true),
          notice: (message) => this.actions.status(message),
          discardGrid: () => this.actions.redraw(),
          gridScope: (edit, local) =>
            this.actions.change(edit, 'Настройка наследования сетки применена.', local),
          saveComposition: () => {
            if (!this.flushPendingForms() || !this.flushSectionSettings()) return;
            const current = this.actions.document();
            const source = current.pages.find(({ id }) => id === active.id);
            if (source) saveCompositionDialog(source, current.kind, this.lifetime.signal);
          },
          unplaced: (host) => this.drawUnplaced(host, doc, active.id),
          sectionExtras: this.sectionExtras,
        },
      );
    if (keepProperties) return;
    this.draftState = 'valid';
    this.actions.stateChanged();
    this.flushDraft = () => true;
    const w = active.widgets.find((w) => w.id === selected);
    const box = w ? this.canvas.querySelector<HTMLElement>(dom.widgetById(selected)) : null;
    const device = box ? adaptiveDevice(box) : undefined;
    const adaptiveFrame = device && box ? captureAdaptive(box.parentElement!) : undefined;
    const inspectorDocument = device && adaptiveFrame ? structuredClone(doc) : doc;
    if (device && adaptiveFrame)
      inspectorDocument.pages[pageIndex].grid = adaptiveGrid(active, device, adaptiveFrame.width);
    const inspectorWidget =
      w && device && adaptiveFrame
        ? { ...w, position: adaptivePosition(active, device, adaptiveFrame, w.id) }
        : w;
    (this.drawer.querySelector('.page-settings') as HTMLElement).hidden =
      !!w || preview || doc.kind === 'presentation';
    if (w?.type === 'table' && this.cellSelection?.id === w.id && !preview) {
      disposeControls(this.host);
      this.host.replaceChildren();
      const cell = this.cellSelection.cell;
      if (
        tableCellProperties(
          this.host,
          w,
          cell,
          doc,
          (edit) => this.actions.change(edit, 'Текст ячейки изменён.', true),
          () => {
            this.cellSelection = undefined;
            this.render(this.actions.document(), this.actions.document().pages[pageIndex]);
          },
          this.cellSelection.range,
        )
      ) {
        this.flushDraft = () => true;
        mountControls(this.host);
        return;
      }
    }
    if (w && !preview)
      this.flushDraft = properties(this.host, inspectorWidget!, {
        document: inspectorDocument,
        positionUnit: device ? 'px' : undefined,
        positionContext:
          device === 'tablet' ? 'Планшет' : device === 'mobile' ? 'Телефон' : undefined,
        resetLayout: device
          ? () =>
              this.actions.change((d) => {
                const layouts = editTemplateInfo(d).adaptiveLayouts?.[active.id];
                if (layouts) delete layouts[device];
              }, 'Автокомпоновка восстановлена.')
          : undefined,
        editDocument: (edit) => this.actions.change(edit, 'Настройки окна сохранены.'),
        layout: () =>
          widgetLayout(this.canvas.querySelector<HTMLElement>(dom.widgetById(selected))!),
        current: () => {
          const widget = this.actions
            .document()
            .pages[this.actions.context().section].widgets.find(
              (widget) => widget.id === this.actions.context().selected,
            )!;
          const live = this.canvas.querySelector<HTMLElement>(dom.widgetById(selected));
          return device && live
            ? {
                ...widget,
                position: adaptivePosition(
                  active,
                  device,
                  captureAdaptive(live.parentElement!),
                  selected,
                ),
              }
            : widget;
        },
        columns: inspectorDocument.pages[pageIndex].grid.columns,
        apply: (next) => {
          const live = this.canvas.querySelector<HTMLElement>(dom.widgetById(selected));
          const frame = device && live ? captureAdaptive(live.parentElement!) : undefined;
          return this.actions.change(
            (d) => {
              const i = d.pages[pageIndex].widgets.findIndex((x) => x.id === next.id);
              const previous = d.pages[pageIndex].widgets[i];
              if (device && frame) {
                const rect = positionBounds(
                  adaptiveGrid(active, device, frame.width),
                  next.position,
                  frame.width,
                );
                const current = frame.widgets[next.id];
                if (
                  Math.abs(rect.x - current.x) > 0.01 ||
                  Math.abs(rect.y - current.y) > 0.01 ||
                  Math.abs(rect.width - current.width) > 0.01 ||
                  Math.abs(rect.height - current.height) > 0.01
                )
                  saveAdaptive(d, active.id, device, frame, next.id, rect);
                d.pages[pageIndex].widgets[i] = {
                  ...structuredClone(next),
                  position: previous.position,
                };
                return;
              }
              if (
                previous.position.width !== next.position.width ||
                previous.position.height !== next.position.height ||
                JSON.stringify(previous.responsive) !== JSON.stringify(next.responsive)
              )
                markWidgetResized(d, next.id);
              d.pages[pageIndex].widgets[i] = structuredClone(next);
            },
            'Сохранено.',
            true,
          );
        },
        remove: () => this.actions.removeWidget(),
        duplicate: () => this.actions.duplicateWidget(),
        error: (t) => this.actions.status(t, true),
        errorMessage: () => this.actions.errorMessage(),
        settled: (valid) => {
          this.draftState = valid ? 'valid' : 'invalid';
          this.actions.stateChanged();
          if (valid)
            this.actions.status(this.actions.isSaved() ? 'Сохранено.' : 'Изменения применены.');
        },
        pending: () => {
          this.draftState = 'pending';
          this.actions.stateChanged();
        },
      });
    else {
      disposeControls(this.host);
      this.host.replaceChildren();
    }
  }

  private drawDocumentProperties(doc: AFDocument) {
    discardGuideDrafts(this.host);
    this.get('inspector-title').textContent = 'Документ';
    this.get('design-settings').hidden = true;
    (this.drawer.querySelector('.page-settings') as HTMLElement).hidden = true;
    disposeControls(this.host);
    this.host.replaceChildren();
    this.flushDraft = () => true;
    this.draftState = 'valid';
    this.actions.stateChanged();
    const label = el('label', 'af-field'),
      name = el('input', 'af-input');
    name.id = 'document-properties-name';
    name.value = doc.title;
    name.maxLength = 200;
    name.required = true;
    label.append(el('span', 'af-label', 'Название документа'), name);
    name.addEventListener('change', () => {
      if (!this.actions.change((d) => (d.title = name.value.trim())))
        name.value = this.actions.document().title;
    });
    this.host.append(
      label,
      el(
        'p',
        'af-help',
        `${doc.kind === 'presentation' ? 'Презентация 16:9' : 'Адаптивный сайт'} · ${doc.pages.length} ${doc.kind === 'presentation' ? 'слайдов' : 'секций'}`,
      ),
      el(
        'p',
        'af-help',
        'Проект и материалы сохраняются в этом браузере. Для резервной копии скачайте переносимый файл.',
      ),
    );
    this.drawUnplaced(this.host, doc, doc.pages[this.actions.context().section].id);
    guideControls(
      this.host,
      doc,
      this.actions.context().section,
      (edit) => this.actions.change(edit, 'Настройки сетки документа применены.', true),
      true,
    );
    const { group: modals, body: modalBody } = settingsGroup(
      'Модальные окна проекта',
      'settings-disclosure guide-settings',
    );
    modals.classList.add('guide-settings-document');
    modals.querySelector('summary')!.classList.add('guide-disclosure-trigger');
    this.host.append(modals);
    modalSettings(modalBody, doc, (edit) => this.actions.change(edit, 'Настройки окна сохранены.'));
    this.flushDraft = () =>
      !hasGuideDraft(this.host) ||
      this.actions.change(
        (current) => applyGuideDraft(current, this.actions.context().section, this.host),
        'Настройки сетки документа применены.',
      );
  }

  private drawUnplaced(host: HTMLElement, doc: AFDocument, after: string) {
    const list = templateInfo(doc)?.unplaced;
    if (!list?.length) return;
    const group = el('fieldset', 'block-editor');
    group.append(el('legend', '', 'Неразмещённые блоки'));
    for (const section of list) {
      const count = section.widgets.length;
      group.append(
        el('p', 'af-help', `${section.title} · блоков: ${count}`),
        button(
          doc.kind === 'page' ? 'Разместить в новой секции' : 'Разместить на новом слайде',
          () =>
            this.actions.change(
              (current) => restoreUnplaced(current, section.id, after),
              'Блоки размещены.',
            ),
          'af-btn af-btn--secondary af-btn--sm',
        ),
      );
      for (const widget of section.widgets) {
        const row = el('fieldset', 'block-editor');
        row.dataset.unplacedWidget = widget.id;
        row.append(el('legend', '', widget.title || widgetRegistry[widget.type].title));
        const destination = selectField(
          row,
          'Разместить в разделе',
          after,
          Object.fromEntries(
            doc.pages.map((page, index) => [page.id, sectionDisplayName(page, doc.kind, index)]),
          ),
          () => {},
        );
        row.append(
          button(
            'Разместить блок',
            () => {
              if (!this.flushPendingForms() || !this.flushSectionSettings()) return;
              this.actions.change(
                (current) => placeUnplacedWidget(current, section.id, widget.id, destination.value),
                'Блок размещён. Можно отменить действие.',
              );
            },
            'af-btn af-btn--secondary af-btn--sm',
          ),
        );
        group.append(row);
      }
    }
    host.append(group);
  }

  private loadGridDraft(active: AFDocument['pages'][number], kind: AFDocument['kind']) {
    discardGuideDrafts(this.gridExtras);
    this.get<HTMLInputElement>('columns').value = String(active.grid.columns);
    this.get<HTMLInputElement>('row-height').value = String(active.grid.rowHeight);
    this.get<HTMLInputElement>('gap').value = String(active.grid.gap);
    this.gridDraft = structuredClone(active.grid);
    this.gridExtras.replaceChildren();
    if (kind === 'page')
      gridScopeControl(
        this.gridExtras,
        this.actions.document(),
        this.actions.context().section,
        (edit, local) =>
          this.actions.change(edit, 'Настройка наследования сетки применена.', local),
      );
    gridFrameFields(this.gridExtras, this.gridDraft, kind);
    this.get<HTMLFormElement>('settings').dataset.dirty = 'false';
  }

  private updateSettings(includeGrid = true, refresh = true) {
    if (includeGrid) clearTimeout(this.gridTimer);
    clearTimeout(this.titleTimer);
    const pageIndex = this.actions.context().section;
    const title = this.get<HTMLInputElement>('page-title').value,
      previousTitle = this.actions.document().pages[pageIndex].title;
    const applied = this.actions.change(
      (d) => {
        if (title !== headingFieldValue(previousTitle)) d.pages[pageIndex].title = title;
        if (includeGrid) {
          applyInheritedGrid(d, pageIndex, {
            ...structuredClone(this.gridDraft ?? d.pages[pageIndex].grid),
            columns: this.get<HTMLInputElement>('columns').valueAsNumber,
            rowHeight: this.get<HTMLInputElement>('row-height').valueAsNumber,
            gap: this.get<HTMLInputElement>('gap').valueAsNumber,
          });
          applyGuideDraft(d, pageIndex, this.gridExtras);
        }
      },
      'Настройки секции сохранены.',
      true,
    );
    if (applied) {
      const current = this.actions.document();
      this.syncSectionTitle(current.pages[pageIndex]);
      if (includeGrid) {
        if (refresh) this.loadGridDraft(current.pages[pageIndex], current.kind);
        else this.get<HTMLFormElement>('settings').dataset.dirty = 'false';
        this.gridFeedback.classList.remove('af-error');
        this.gridFeedback.textContent = 'Изменения применены.';
      }
    } else if (includeGrid) {
      this.gridFeedback.classList.add('af-error');
      this.gridFeedback.textContent = this.actions.errorMessage();
    }
    return applied;
  }

  flushPendingForms() {
    if (!this.flush()) return false;
    for (const form of this.drawer.querySelectorAll<HTMLFormElement>(
      'form[data-grid-draft][data-dirty=true]',
    )) {
      if (form.id === 'settings' && this.actions.document().kind !== 'page') continue;
      const grid = form.closest<HTMLDetailsElement>('.slide-grid,.advanced-grid');
      if (form.closest('.slide-grid'))
        this.drawer.querySelector<HTMLButtonElement>('#slide-tab-structure')?.click();
      if (grid) grid.open = true;
      if (!form.reportValidity()) return false;
      form.requestSubmit();
      if (form.dataset.applied !== 'true') return false;
    }

    return true;
  }
  flushSectionSettings() {
    if (this.lifetime.signal.aborted) return false;
    const { selected, section: pageIndex, documentMode } = this.actions.context();
    if (
      !this.drawer.hidden &&
      !selected &&
      !documentMode &&
      this.actions.document().kind === 'page'
    ) {
      const invalid = this.get('design-settings').querySelector<HTMLInputElement>('input:invalid');
      if (invalid) {
        invalid.reportValidity();
        return false;
      }
      if (!this.get<HTMLFormElement>('settings').reportValidity()) return false;
      const p = this.actions.document().pages[pageIndex];
      if (
        this.get<HTMLInputElement>('page-title').value !== headingFieldValue(p.title) ||
        this.get<HTMLInputElement>('columns').valueAsNumber !== p.grid.columns ||
        this.get<HTMLInputElement>('row-height').valueAsNumber !== p.grid.rowHeight ||
        this.get<HTMLInputElement>('gap').valueAsNumber !== p.grid.gap ||
        JSON.stringify(this.gridDraft?.frame) !== JSON.stringify(p.grid.frame) ||
        JSON.stringify(this.gridDraft?.responsive) !== JSON.stringify(p.grid.responsive) ||
        hasGuideDraft(this.gridExtras)
      ) {
        if (!this.updateSettings()) return false;
      }
    }

    return true;
  }
  destroy() {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    cancelAnimationFrame(this.refreshFrame);
    disposeControls(this.host);
    this.discard();
  }
}
