import { assistantView } from './view';
import { actionIcon, type ActionIcon } from '../action-icons';
import { showDialog, libraryDialog, el, button, alert } from '../ui';
import { disposeControls } from '../component-lifecycle';
import { renderDocument } from '../framework-adapter';
import { type DocumentController } from '@alabuga/framework/runtime';
import { validateDocument, type AFDocument } from '@alabuga/framework/schema';
import { loadBrandManifest } from '../brand-manifest';
import { bindInline } from '../inline';
import { EditorModel } from '../model';
import { readImage } from '../export';
import {
  listAssets,
  addAsset,
  describeAsset,
  loadDraftSetting,
  saveDraftSetting,
} from '../storage';
import { newDraft, generateDraft } from './generation';
import { OllamaProvider } from '@alabuga/ai/provider';
import {
  draftDocument,
  MODEL,
  type DraftResult,
  type Material,
  type GenerationRequest,
} from '@alabuga/ai/contracts';
import { checkSection } from './quality';
import { reviewDraftContent } from '@alabuga/ai/content-review';
import '../styles/dialogs/ai.css';
import { productFacts, demoPrompts } from '@alabuga/ai/demo-facts';
type Context = {
  projectId: string;
  anchorId: string;
  kind: AFDocument['kind'];
  newDocument?: boolean;
  demo?: boolean;
};
export async function openAI(context: Context, apply: (draft: DraftResult) => Promise<void>) {
  if (document.querySelector('.ai-dialog')) return;
  const dialog = el('dialog', 'ai-dialog ai-flow');
  dialog.setAttribute('aria-label', 'Создать с ИИ');
  document.documentElement.classList.add('ai-open');
  dialog.innerHTML = assistantView();
  const $ = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const form = $<HTMLFormElement>('form'),
    field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const preview = $<HTMLElement>('.ai-preview'),
    progress = $<HTMLElement>('.ai-progress'),
    saveState = $<HTMLElement>('.ai-save'),
    issues = $<HTMLElement>('.ai-issues'),
    picker = $<HTMLSelectElement>('[data-section]'),
    acknowledge = $<HTMLInputElement>('[data-ack]'),
    applyButton = $<HTMLButtonElement>('[data-apply]'),
    applyReason = $<HTMLElement>('#ai-apply-reason'),
    submit = $<HTMLButtonElement>('[data-create-outline]');
  const modelPicker = $<HTMLSelectElement>('[name=model]');
  function text(node: Element, value: string) {
    const label = node.querySelector(':scope > .ai-button-label') ?? node;
    if (label.textContent !== value) label.textContent = value;
  }
  for (const node of dialog.querySelectorAll<HTMLElement>('[data-icon]'))
    node.append(actionIcon(node.dataset.icon as ActionIcon));
  $('[data-close]').append(actionIcon('close'));
  $('[data-issues-close]').append(actionIcon('close'));
  $('[data-diagnostics]').prepend(actionIcon('reset'));
  $('[data-connection-close]').append(actionIcon('close'));
  $('[data-prev-slide]').append(actionIcon('left'));
  $('[data-next-slide]').append(actionIcon('right'));
  for (const [selector, icon] of Object.entries({
    '[data-add-material]': 'upload',
    '[data-redo]': 'reset',
    '[data-back]': 'left',
    '[data-context]': 'rename',
    '[data-plan]': 'section',
    '[data-issues-toggle]': 'warning',
    '[data-edit-undo]': 'left',
    '[data-edit-redo]': 'right',
    '[data-check]': 'check',
    '[data-repeat]': 'reset',
    '[data-fit]': 'fit',
  } as const))
    $(selector).prepend(actionIcon(icon));
  for (const selector of ['[data-create-outline]', '[data-resume]'])
    $(selector).append(actionIcon('right'));
  for (const button of dialog.querySelectorAll<HTMLButtonElement>('button:not(.ai-step)')) {
    button.classList.add('ai-control');
    if (button.classList.contains('af-btn--icon')) button.classList.add('ai-icon-control');
    if (
      button.matches(
        '[data-create-outline],[data-resume],[data-apply],[data-connection-done]',
      )
    )
      button.classList.add('ai-primary-control');
    if (button.matches('.ai-example,[data-redo],[data-check],[data-add-material]'))
      button.classList.add('ai-outline-control');
    if (button.matches('[data-diagnostics],[data-example-result]'))
      button.classList.add('ai-ghost-control');
    const label = el('span', 'ai-button-label');
    const nodes = [...button.childNodes].filter(
      (node) =>
        !(
          node instanceof Element &&
          (node.matches('svg,.af-btn__icon') || node.hasAttribute('data-issue-count'))
        ),
    );
    if (nodes.length) {
      label.append(...nodes);
      const arrow = button.querySelector('svg');
      if (button.matches('[data-create-outline],[data-resume]') && arrow) arrow.before(label);
      else button.append(label);
    }
  }
  $('.ai-advanced-toggle').append(actionIcon('chevron'));
  const modelSettingKey = 'alabuga.ai.model';
  let preferredModel: string | null = null;
  try {
    preferredModel = localStorage.getItem(modelSettingKey);
  } catch {}
  let provider = new OllamaProvider(preferredModel || MODEL);
  let availableModels: string[] = [MODEL];
  function selectModel(model: string) {
    provider = new OllamaProvider(model);
    modelPicker.replaceChildren(
      ...[...new Set([MODEL, ...availableModels, model])].map((name) => {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name + (name === MODEL ? ' · по умолчанию' : '');
        option.selected = name === model;
        return option;
      }),
    );
    modelPicker.value = model;
    $('[data-model-caption]').textContent = model + ' · Ollama';
    $('[data-connection-model]').textContent = model + ' · Ollama';
  }
  selectModel(provider.model);
  let d: DraftResult | undefined,
    controller: DocumentController | undefined,
    abort: AbortController | undefined,
    busy = false,
    initializing = true,
    selectedIndex = 0,
    queue = Promise.resolve(),
    pendingWrites = 0,
    persistFailed = false,
    applying = false,
    step = 0,
    resultView: 'all' | 'single' = 'all',
    reviewed = false,
    contextDirty = false,
    restored = false;
  const gridControllers: DocumentController[] = [];
  let exampleBackup:
    {
      draft: DraftResult | undefined;
      selected: number;
      view: 'all' | 'single';
      history?: EditorModel;
    }
    | undefined;
  let editHistory: EditorModel | undefined;
  const navControllers: DocumentController[] = [];
  const connectionDialog = $<HTMLDialogElement>('.ai-connection-dialog');
  function showStep(next: number, focus = true) {
    if (exampleBackup && next < 2) {
      d = exampleBackup.draft;
      selectedIndex = exampleBackup.selected;
      resultView = exampleBackup.view;
      editHistory = exampleBackup.history;
      exampleBackup = undefined;
      step = 0;
      if (d) draw();
      else controls();
      if (focus) $<HTMLElement>('.ai-pagehead h1').focus({ preventScroll: true });
      return;
    }
    if (busy || applying || (next > 0 && contextDirty)) return;
    if ((next === 1 && !d?.outline.length) || (next === 2 && !d?.sections.some(Boolean))) return;
    step = next;
    if (next > 0) restored = false;
    controls();
    $('.ai-workspace').scrollTop = 0;
    if (next === 2) draw();
    if (focus)
      dialog
        .querySelector<HTMLElement>(`[data-pane="${next}"] h1,[data-pane="${next}"] h2`)
        ?.focus({ preventScroll: true });
  }
  function issuePanel(open: boolean) {
    $('[data-issues-toggle]').setAttribute('aria-expanded', String(open));
    $('#ai-issue-panel').hidden = !open;
    $('.ai-result-body').classList.toggle('ai-result-body--issues', open);
  }
  function contextChanged() {
    if (initializing) return;
    const current = request();
    contextDirty =
      !!d &&
      (Object.entries(current).some(
        ([key, value]) =>
          value !== (d!.request as Record<string, unknown>)[key] &&
          !(key === 'useTemplateInstructions' && !value && !d!.request.useTemplateInstructions),
      ) ||
        [...chosen].sort().join('|') !== [...(d.materialIds ?? [])].sort().join('|'));
    if (contextDirty) {
      reviewed = false;
      acknowledge.checked = false;
    }
    updateContext();
    controls();
  }
  function request(): GenerationRequest {
    const target = field('target').value;
    return {
      ...(target === 'slide' && field('composition').value
        ? { composition: field('composition').value }
        : {}),
      kind: target === 'slide' || target === 'presentation' ? 'presentation' : 'page',
      scope: target === 'slide' || target === 'section' ? 'section' : 'document',
      useTemplateInstructions: field('useTemplateInstructions').checked,
      count: Number(field('count').value),
      prompt: field('prompt').value.trim(),
      audience: field('audience').value,
      sources: field('sources').value,
    };
  }
  function updateContext() {
    $('[data-prompt-count]').textContent = field('prompt').value.length + '/1800';
    $('[data-source-count]').textContent = field('sources').value.length + '/6000';
    $('[data-material-count]').textContent = chosen.size + ' из 6';
  }
  function extent(count: number, kind: AFDocument['kind']) {
    const forms = kind === 'page' ? ['секция', 'секции', 'секций'] : ['слайд', 'слайда', 'слайдов'];
    return count + ' ' + forms[count === 1 ? 0 : count < 5 ? 1 : 2];
  }
  const materials: Material[] = [],
    chosen = new Set<string>();
  const friendly = (e: unknown) =>
    String(e)
      .replace(
        /^(?:TypeError:\s*)?(?:fetch failed|failed to fetch|networkerror(?:\s+when attempting to fetch resource\.?)?|load failed)$/i,
        'Не удалось связаться с сервисом ИИ. Проверьте подключение и повторите проверку.',
      )
      .replace(/^Error:\s*/, '')
      .replace(
        /Выполните\s+.*npm\s+run\s+[\w:-]+\.?/gi,
        'Попросите администратора проверить подготовку сервиса.',
      )
      .replace(/npm\s+run\s+[\w:-]+/gi, 'подготовка сервиса');
  const showError = (e: unknown) => {
    dialog.setAttribute('data-ai-error', '');
    $('.ai-statusbar').hidden = false;
    progress.textContent = friendly(e);
    if (dialog.isConnected) {
      progress.scrollIntoView({ block: 'center' });
      progress.focus({ preventScroll: true });
    }
  };
  progress.tabIndex = -1;
  let readiness: 'checking' | 'preparing' | 'ready' | 'unavailable' = 'checking';
  const protect = (fn: () => Promise<void> | void) => () => {
    void Promise.resolve().then(fn).catch(showError);
  };
  const persist = async (value: DraftResult) => {
    if (exampleBackup) {
      saveState.textContent = 'Изменения примера временные. Ваш черновик сохранён.';
      return;
    }
    value.materialIds = [...chosen];
    const snapshot = structuredClone(value);
    saveState.textContent = 'Сохраняем черновик…';
    queue = queue.catch(() => {}).then(() => saveDraftSetting(snapshot));
    pendingWrites++;
    controls();
    try {
      await queue;
      persistFailed = false;
      if (pendingWrites === 1) saveState.textContent = 'Черновик сохранён в браузере';
    } catch (e) {
      persistFailed = true;
      saveState.textContent = 'Черновик не сохранён: ' + String(e);
      throw e;
    } finally {
      pendingWrites--;
      controls();
    }
  };
  const isInsertion = () => d?.request.scope === 'section' && !context.demo && !context.newDocument;
  const unfinished = () =>
    !!d &&
    (d.awaitingOutline ||
      d.sections.length < d.request.count ||
      d.sections.some((section) => !section));
  function reviewBlocker() {
    if (!d) return '';
    if (applying) return 'Применяем черновик…';
    if (busy) return 'Дождитесь завершения текущей операции.';
    if (contextDirty) return 'Контекст изменён. Сформируйте структуру заново.';
    if (unfinished()) return 'Черновик не завершён. Нажмите «Продолжить».';
    if (d.sections.length !== d.request.count) return 'Создайте черновик заново.';
    if (Object.keys(d.errors).length) return 'Исправьте замечания и проверьте черновик снова.';
    if (isInsertion() && d.request.kind !== context.kind)
      return 'Откройте проект подходящего формата или создайте новый черновик.';
    if (isInsertion() && d.projectId !== context.projectId)
      return 'Выберите место вставки в текущем проекте.';
    if (pendingWrites) return 'Сохраняем черновик…';
    if (persistFailed)
      return 'Черновик не сохранён. Нажмите «Проверить черновик», чтобы повторить.';
    if (!reviewed) return 'Нажмите «Проверить черновик» перед применением.';
    return '';
  }
  function controls() {
    const working = busy || applying;
    form.setAttribute('aria-busy', String(initializing || working));
    const example = form.querySelector<HTMLButtonElement>('.ai-example');
    if (example) example.disabled = initializing || working;
    const hasResult = !!d?.sections.some(Boolean);
    dialog.toggleAttribute('data-result', hasResult);
    for (const pane of dialog.querySelectorAll<HTMLElement>('[data-pane]'))
      pane.hidden = Number(pane.dataset.pane) !== step;
    for (const tab of dialog.querySelectorAll<HTMLButtonElement>('[data-step]')) {
      const index = Number(tab.dataset.step);
      tab.disabled =
        working ||
        initializing ||
        (index > 0 && contextDirty) ||
        (index === 1 && (!d?.outline.length || !!exampleBackup)) ||
        (index === 2 && (!hasResult || !!d?.awaitingOutline));
      if (step === index) tab.setAttribute('aria-current', 'step');
      else tab.removeAttribute('aria-current');
      tab.classList.toggle('ai-step--done', index < step);
      text(tab.querySelector('.ai-step-number')!, index < step ? '✓' : String(index + 1));
      tab.setAttribute(
        'aria-label',
        index < step
          ? `${['Контекст', 'Структура', 'Результат'][index]} · завершено`
          : `${index + 1}. ${['Контекст', 'Структура', 'Результат'][index]}`,
      );
    }
    dialog.dataset.step = String(step);
    $('.ai-restored').hidden = !restored || step !== 0;
    $<HTMLButtonElement>('[data-open-draft]').disabled = initializing || working || contextDirty;
    $<HTMLButtonElement>('[data-add-material]').disabled = initializing || working;
    $('.ai-statusbar').hidden = !dialog.hasAttribute('data-ai-error') && !persistFailed;
    $('.ai-loading-line').hidden = !working;
    $<HTMLElement>('.ai-review').hidden = step !== 2 || !hasResult || working || !!exampleBackup;
    $('[data-close-example]').hidden = !exampleBackup;
    $<HTMLElement>('[data-back]').hidden = step !== 1 || working;
    $<HTMLElement>('[data-resume]').hidden =
      working ||
      (step !== 1 && !unfinished()) ||
      (step === 0 && (restored || !!d?.awaitingOutline));
    text(
      $('[data-resume]'),
      d?.awaitingOutline || (step === 1 && !unfinished()) ? 'Создать черновик' : 'Продолжить',
    );
    $<HTMLElement>('[data-cancel]').hidden = !busy || !abort;
    $<HTMLElement>('[data-anchor]').hidden =
      !isInsertion() ||
      !d ||
      d.request.kind !== context.kind ||
      (d.projectId === context.projectId && d.anchorId === context.anchorId);
    $<HTMLButtonElement>('[data-anchor]').disabled = working || pendingWrites > 0;
    const blocker = reviewBlocker();
    acknowledge.disabled = !hasResult || working;
    applyButton.disabled = !hasResult || !!blocker || !acknowledge.checked;
    const explanation =
      hasResult && step === 2 && !exampleBackup
        ? blocker ||
          (acknowledge.checked ? '' : 'Подтвердите, что проверили содержание и замечания.')
        : '';
    if (applyReason.textContent !== explanation) applyReason.textContent = explanation;
    $<HTMLButtonElement>('[data-repeat]').disabled =
      working ||
      contextDirty ||
      !d?.outline[selectedIndex];
    $('[data-repeat]').title =
      readiness === 'ready' ? '' : 'Откройте «Подключение», чтобы повторить секцию с ИИ.';
    text(
      $('[data-repeat]'),
      d?.request.kind === 'presentation' ? 'Повторить слайд' : 'Повторить секцию',
    );
    $<HTMLButtonElement>('[data-check]').disabled = working || !hasResult;
    $<HTMLButtonElement>('[data-edit-undo]').disabled = working || !editHistory?.canUndo;
    $<HTMLButtonElement>('[data-edit-redo]').disabled = working || !editHistory?.canRedo;
    $<HTMLButtonElement>('[data-fit]').hidden = d?.request.kind !== 'presentation';
    $<HTMLButtonElement>('[data-fit]').disabled = working || !d?.sections[selectedIndex];
    if (exampleBackup) $<HTMLButtonElement>('[data-fit]').disabled = true;
    $<HTMLButtonElement>('[data-resume]').disabled =
      working || contextDirty || readiness !== 'ready' || (step !== 1 && !unfinished());
    $<HTMLButtonElement>('[data-cancel]').disabled = !busy;
    submit.hidden = step !== 0 || working;
    $('[data-example-result]').hidden = step !== 0 || working;
    text(submit, d ? 'Сформировать новую структуру' : 'Сформировать структуру');
    submit.disabled = initializing || working || readiness !== 'ready';
    if (dialog.querySelector<HTMLElement>('.ai-outline'))
      dialog.querySelector<HTMLElement>('.ai-outline')!.inert = busy;
    for (const input of dialog.querySelectorAll<HTMLInputElement>(
      '.ai-outline input,.ai-outline textarea',
    ))
      input.disabled = working;
    picker.disabled = working;
    $<HTMLButtonElement>('[data-redo]').disabled = working || readiness !== 'ready';
    $('.ai-connection').dataset.state = readiness;
    $('.ai-connection').title =
      readiness === 'ready'
        ? 'ИИ готов'
        : readiness === 'unavailable'
          ? 'ИИ недоступен'
          : 'Проверка подключения';
    $('[data-footer-caption]').textContent = exampleBackup
      ? 'Пример оформления. Ваш запрос и черновик сохранены.'
      : working
        ? (d?.status.message ?? 'Подключение к ИИ…')
        : contextDirty
          ? 'Контекст изменён. Сформируйте структуру заново.'
          : step === 0
            ? readiness === 'unavailable'
              ? 'ИИ недоступен. Откройте «Подключение».'
              : `${field('format').value === 'presentation' ? 'Презентация' : 'Сайт'} · ${extent(Number(field('count').value), field('format').value === 'presentation' ? 'presentation' : 'page')}`
            : step === 1
              ? 'Проверьте смысл и последовательность перед наполнением.'
              : Object.keys(d?.errors ?? {}).length
                ? 'Есть замечания — требуется исправление'
                : reviewed
                  ? 'Проверка пройдена'
                  : 'Необходимо проверить черновик';
    preview.inert = working;
    for (const n of form.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >('input,select,textarea'))
      n.disabled =
        initializing ||
        working ||
        (n.name === 'count' && ['section', 'slide'].includes(field('target').value));
    for (const n of dialog.querySelectorAll<HTMLButtonElement>(
      '[data-scope],[data-view],[data-context],[data-plan]',
    ))
      n.disabled = working;
  }
  function messages() {
    issues.replaceChildren();
    if (!d) return;
    for (const [index, error] of Object.entries(d.errors)) {
      const row = el('div', 'ai-issue-row'),
        heading = el('strong');
      heading.append(
        actionIcon('warning'),
        el('span', '', `${d.request.kind === 'page' ? 'Секция' : 'Слайд'} ${+index + 1}`),
      );
      row.append(
        heading,
        el('p', '', error),
        button(
          'Исправить',
          () => {
            resultView = 'single';
            selectSection(+index);
            const editable = preview.querySelector<HTMLElement>('[contenteditable]');
            (editable ?? $('[data-repeat]')).focus();
          },
          'af-btn af-btn--clear af-btn--sm ai-fix-issue',
          'right',
        ),
      );
      issues.append(row);
    }
    for (const warning of d.warnings) {
      const row = el('div', 'ai-issue-row ai-issue-row--note');
      row.append(el('strong', '', 'Обратите внимание'), el('p', '', warning));
      issues.append(row);
    }
    if (isInsertion() && d.projectId !== context.projectId)
      issues.append(
        alert(
          'Черновик начат в другом проекте. Для одиночной секции выберите новое место вставки.',
          'danger',
        ),
      );
    if (!issues.childElementCount)
      issues.append(
        el(
          'p',
          'ai-no-issues',
          exampleBackup
            ? 'Это пример фирменного оформления. Вернитесь к контексту, чтобы создать документ по своему запросу.'
            : reviewed
              ? 'Проверка пройдена. Проверьте факты перед применением.'
              : 'Нажмите «Проверить черновик», чтобы выполнить проверку содержания и оформления.',
        ),
      );
    const count = Object.keys(d.errors).length + d.warnings.length;
    $('[data-issue-count]').textContent = String(count);
    $('[data-issue-count]').hidden = !count;
  }
  function revealIssues() {
    if (dialog.isConnected && d && Object.keys(d.errors).length) {
      issuePanel(true);
      issues.scrollIntoView({ block: 'center' });
      issues.focus({ preventScroll: true });
    }
  }
  function updateDraft(doc: AFDocument) {
    if (!d) return false;
    const checked = validateDocument(doc);
    if (!checked.success) {
      showError(checked.issues[0].message);
      return false;
    }
    let n = 0;
    d.sections = d.sections.map((p) => (p ? checked.data.pages[n++] : null));
    d.updated = Date.now();
    reviewed = false;
    acknowledge.checked = false;
    void persist(d).catch(showError);
    controls();
    return true;
  }
  function moveEditHistory(direction: 'undo' | 'redo') {
    if (!d || busy || !editHistory) return;
    const moved = direction === 'undo' ? editHistory.undo() : editHistory.redo();
    if (!moved || !updateDraft(editHistory.document)) return;
    paintPreview();
    controls();
    preview.querySelector<HTMLElement>('.inline-editable')?.focus({ preventScroll: true });
  }
  function bind() {
    if (!d) return;
    const doc = draftDocument(d);
    editHistory ??= new EditorModel(doc);
    for (const [pi, p] of doc.pages.entries())
      for (const w of p.widgets) {
        const box = preview.querySelector<HTMLElement>(`[data-widget-id="${w.id}"]`);
        if (!box) continue;
        bindInline(
          box,
          w,
          pi,
          (edit, group) => {
            const next = draftDocument(d!);
            edit(next);
            if (!updateDraft(next)) return false;
            editHistory?.replace(next, group);
            controller?.synchronize(next);
            controls();
            return true;
          },
          () => {},
        );
      }
  }
  function paintPreview() {
    for (const item of gridControllers) item.destroy();
    gridControllers.length = 0;
    $('.ai-slide-grid').replaceChildren();
    controller?.destroy();
    controller = undefined;
    preview.replaceChildren();
    if (!d?.sections.some(Boolean)) return;
    const doc = draftDocument(d);
    const grid = doc.kind === 'presentation' && resultView === 'all';
    preview.hidden = grid;
    $('.ai-slide-grid').hidden = !grid;
    $('.ai-slide-controls').hidden = doc.kind !== 'presentation' || grid;
    $('[data-slide-position]').textContent = `${selectedIndex + 1} / ${d.outline.length}`;
    $<HTMLButtonElement>('[data-prev-slide]').disabled = selectedIndex === 0 || busy;
    $<HTMLButtonElement>('[data-next-slide]').disabled =
      selectedIndex >= d.outline.length - 1 || busy;
    const currentSection = d.sections[selectedIndex];
    const visibleDoc =
      resultView === 'single' && currentSection ? { ...doc, pages: [currentSection] } : doc;
    if (grid) {
      for (const [index, section] of d.sections.entries()) {
        if (!section) continue;
        const title = d.outline[index]?.title || section.title || `Слайд ${index + 1}`;
        const card = button(
          '',
          () => {
            resultView = 'single';
            selectSection(index);
          },
          'af-btn af-btn--clear ai-slide-card',
        );
        card.setAttribute('aria-label', `Открыть слайд ${index + 1}: ${title}`);
        const image = el('div', 'ai-slide-thumbnail');
        image.inert = true;
        image.setAttribute('aria-hidden', 'true');
        card.append(image, el('span', '', `${index + 1}. ${title}`));
        $('.ai-slide-grid').append(card);
        gridControllers.push(
          renderDocument(image, { ...doc, pages: [section] }, { editing: true }),
        );
      }
    } else controller = renderDocument(preview, visibleDoc, { editing: true });
    if (doc.kind === 'presentation') {
      const index = d.sections.slice(0, selectedIndex).filter(Boolean).length;
      controller?.goToSlide(resultView === 'single' ? 0 : Math.min(index, doc.pages.length - 1));
    }
    sizePreview();
    bind();
    for (const button of dialog.querySelectorAll<HTMLElement>('[data-view]')) {
      const all = button.dataset.view === 'all';
      button.textContent =
        doc.kind === 'page' ? (all ? 'Весь сайт' : 'По секциям') : all ? 'Все слайды' : 'По одному';
      button.setAttribute('aria-pressed', String(button.dataset.view === resultView));
    }
    $('[data-device]').closest<HTMLElement>('.af-select-box')!.hidden = doc.kind === 'presentation';
  }
  function draw() {
    drawOutline();
    const state = d;
    if (!state) return;
    progress.textContent =
      busy && state.status.stage === 'ready' ? 'Завершаем черновик…' : state.status.message;
    picker.replaceChildren();
    state.outline.forEach((o, i) => {
      const option = el(
        'option',
        '',
        `${i + 1}. ${o.title}${state.sections[i] ? '' : ' — ожидает'}`,
      );
      option.value = String(i);
      picker.append(option);
    });
    picker.value = String(selectedIndex);
    $('[data-result-title]').textContent = state.title;
    $('[data-result-subtitle]').textContent =
      `${state.request.kind === 'page' ? 'Сайт' : 'Презентация'} · ${extent(state.request.count, state.request.kind)} · ${exampleBackup ? 'Пример оформления' : 'Черновик'}`;
    $('[data-nav-heading]').textContent =
      state.request.kind === 'page' ? 'Секции сайта' : 'Слайды презентации';
    $('[data-nav-count]').textContent = String(state.outline.length);
    $('.ai-navigation').replaceChildren();
    for (const controller of navControllers) controller.destroy();
    navControllers.length = 0;
    $('.ai-navigation').classList.toggle(
      'ai-slide-navigation',
      state.request.kind === 'presentation',
    );
    state.outline.forEach((item, index) => {
      const control = button('', () => selectSection(index), 'af-btn af-btn--clear ai-nav-item');
      const caption = el('span', 'ai-nav-caption');
      caption.append(
        ...(state.request.kind === 'page' ? [actionIcon('section')] : []),
        el('span', 'ai-nav-number', String(index + 1).padStart(2, '0')),
        el('span', 'ai-nav-title', item.title),
        actionIcon(state.errors[index] ? 'warning' : 'circle-check'),
      );
      if (state.request.kind === 'presentation' && state.sections[index] && step === 2) {
        const thumbnail = el('div', 'ai-nav-thumbnail');
        thumbnail.inert = true;
        thumbnail.setAttribute('aria-hidden', 'true');
        control.append(thumbnail);
        $('.ai-navigation').append(control);
        navControllers.push(
          renderDocument(
            thumbnail,
            { ...draftDocument(state), pages: [state.sections[index]!] },
            { editing: true },
          ),
        );
      }
      control.append(caption);
      control.classList.toggle('ai-nav-item--warning', !!state.errors[index]);
      control.setAttribute(
        'aria-label',
        `${state.request.kind === 'page' ? 'Секция' : 'Слайд'} ${index + 1}: ${item.title}`,
      );
      control.setAttribute('aria-current', String(selectedIndex === index));
      $('.ai-navigation').append(control);
    });
    messages();
    if (step === 2) paintPreview();
    controls();
  }
  function drawOutline() {
    const panel = $('.ai-outline-list');
    panel.replaceChildren();
    if (!d) return;
    $('[data-plan-heading]').textContent =
      d.request.kind === 'page' ? 'Структура сайта' : 'Структура презентации';
    $('[data-plan-count]').textContent = extent(d.outline.length, d.request.kind);
    for (const [key, value] of Object.entries({
      format: d.request.kind === 'page' ? 'Сайт' : 'Презентация',
      count: extent(d.request.count, d.request.kind),
      audience: d.request.audience || 'Не указана',
      prompt: d.request.prompt,
      sources: d.request.sources || 'Не добавлены',
      materials: `${d.materialIds?.length ?? chosen.size} выбрано`,
    }))
      $(`[data-summary-${key}]`).textContent = value;
    d.outline.forEach((o, i) => {
      const group = el('div', 'ai-outline-row'),
        fields = el('div', 'ai-outline-fields');
      group.append(el('span', 'ai-plan-number', String(i + 1).padStart(2, '0')), fields);
      for (const key of ['title', 'purpose'] as const) {
        const label = el('label', 'af-field'),
          input =
            key === 'title' ? el('input', 'af-input af-input--sm') : el('textarea', 'af-textarea');
        input.value = o[key];
        input.maxLength = key === 'title' ? 40 : 6000;
        input.required = true;
        input.setAttribute(
          'aria-label',
          (key === 'title' ? 'Заголовок' : 'Содержание') + ' ' + (i + 1),
        );
        input.disabled = busy;
        input.addEventListener('change', () => {
          if (!input.value.trim()) return;
          o[key] = input.value.trim();
          d!.awaitingOutline = true;
          reviewed = false;
          acknowledge.checked = false;
          void persist(d!).catch(showError);
        });
        label.append(el('span', '', key === 'title' ? 'Заголовок' : 'Содержание'), input);
        fields.append(label);
      }
      const reorder = el('div', 'ai-reorder');
      for (const offset of [-1, 1]) {
        const move = button(
          '',
          () => {
            if (!d || busy) return;
            const next = i + offset;
            [d.outline[i], d.outline[next]] = [d.outline[next], d.outline[i]];
            d.awaitingOutline = true;
            reviewed = false;
            acknowledge.checked = false;
            void persist(d)
              .then(() => {
                drawOutline();
                panel
                  .querySelector<HTMLElement>(`.ai-outline-row:nth-child(${next + 1}) input`)
                  ?.focus();
              })
              .catch(showError);
          },
          'af-btn af-btn--secondary af-btn--icon af-btn--sm',
          offset < 0 ? 'up' : 'down',
        );
        move.setAttribute('aria-label', `${offset < 0 ? 'Поднять' : 'Опустить'} раздел ${i + 1}`);
        move.disabled = busy || i + offset < 0 || i + offset >= d!.outline.length;
        reorder.append(move);
      }
      group.append(reorder);
      panel.append(group);
    });
  }
  async function saveProgress(next: DraftResult) {
    editHistory = undefined;
    if (next.awaitingOutline)
      next.status.message = next.status.message.replace('«Продолжить»', '«Создать черновик»');
    d = next;
    if (next.awaitingOutline) step = 1;
    else if (
      next.sections.some(Boolean) &&
      ['ready', 'error', 'cancelled'].includes(next.status.stage)
    )
      step = 2;
    await persist(next);
    if (dialog.isConnected) draw();
  }
  async function start(mode: 'new' | 'resume' | 'repeat') {
    if (
      initializing ||
      busy ||
      applying ||
      readiness !== 'ready' ||
      (mode === 'resume' && !unfinished()) ||
      (mode !== 'new' && contextDirty)
    )
      return;
    if (
      mode === 'resume' &&
      d?.awaitingOutline &&
      Array.from(
        dialog.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
          '.ai-outline input,.ai-outline textarea',
        ),
      ).some((n) => !n.reportValidity() || !n.value.trim())
    )
      return;
    if (mode !== 'resume' && !form.reportValidity()) return;
    if (mode === 'new') {
      d = newDraft(request(), context.projectId, context.anchorId, provider.model);
      editHistory = undefined;
      restored = false;
      contextDirty = false;
      selectedIndex = 0;
    } else if (mode === 'repeat' && d) {
      d.request.prompt = field('prompt').value;
      d.request.sources = field('sources').value;
      d.request.audience = field('audience').value;
    }
    if (!d) return;
    if (mode === 'resume' && d.awaitingOutline && d.sections.some(Boolean)) {
      d.sections = Array(d.request.count).fill(null);
      d.errors = {};
      d.warnings = [];
      selectedIndex = 0;
    }
    dialog.removeAttribute('data-ai-error');
    d.request.useTemplateInstructions = field('useTemplateInstructions').checked;
    d.model = provider.model;
    editHistory = undefined;
    acknowledge.checked = false;
    reviewed = false;
    abort = new AbortController();
    busy = true;
    progress.textContent = 'Подключение к ' + provider.model + '…';
    controls();
    try {
      await generateDraft(
        d,
        provider,
        materials.filter((m) => chosen.has(m.id)),
        abort.signal,
        saveProgress,
        (p) => checkSection(p, d!.request.kind),
        mode === 'repeat' ? selectedIndex : undefined,
        { outlineOnly: mode === 'new' || (mode === 'resume' && !d.outline.length) },
      );
    } finally {
      abort = undefined;
      busy = false;
      controls();
      if (d && dialog.isConnected) {
        drawOutline();
        progress.textContent = d.status.message;
        if (mode !== 'repeat' && (d.awaitingOutline || d.sections.some(Boolean))) focusResult();
      }
      revealIssues();
    }
  }
  async function verify() {
    if (!d) return;
    dialog.removeAttribute('data-ai-error');
    busy = true;
    controls();
    try {
      for (let i = 0; i < d.sections.length; i++) {
        const p = d.sections[i];
        if (!p) {
          d.errors[i] = 'Секция ещё не создана';
          continue;
        }
        const problems = [
          ...reviewDraftContent(
            p,
            d.request,
            d.outline[i],
            materials.filter((m) => chosen.has(m.id)).map((m) => m.name),
          ),
          ...(await checkSection(p, d.request.kind)),
        ];
        if (problems.length) d.errors[i] = problems.join('; ');
        else delete d.errors[i];
      }
      d.status.message = Object.keys(d.errors).length
        ? 'Исправьте замечания перед применением.'
        : 'Проверка пройдена. Проверьте факты и подтвердите применение.';
      if (Object.keys(d.errors).length) acknowledge.checked = false;
      reviewed = !Object.keys(d.errors).length && !unfinished();
      await persist(d);
      draw();
    } finally {
      busy = false;
      controls();
      if (d && dialog.isConnected) progress.textContent = d.status.message;
      revealIssues();
    }
  }
  async function fitPreview() {
    if (!d || busy || d.request.kind !== 'presentation' || !d.sections[selectedIndex]) return;
    busy = true;
    abort = new AbortController();
    controls();
    progress.textContent = 'Подбираем оформление слайда…';
    acknowledge.checked = false;
    reviewed = false;
    try {
      const { fitSlide } = await import('../framework-adapter'),
        i = selectedIndex,
        result = await fitSlide(d.sections[i]!, {
          documentTitle: d.title,
          index: i,
          signal: abort.signal,
        });
      abort.signal.throwIfAborted();
      if (result.success) {
        d.sections[i] = result.slide;
        const problems = [
          ...reviewDraftContent(
            result.slide,
            d.request,
            d.outline[i],
            materials.filter((m) => chosen.has(m.id)).map((m) => m.name),
          ),
          ...(await checkSection(result.slide, 'presentation')),
        ];
        if (problems.length) d.errors[i] = problems.join('; ');
        else delete d.errors[i];
      } else d.errors[i] = result.issues.join('; ');
      d.updated = Date.now();
      d.status.message = Object.keys(d.errors).length
        ? 'Проверьте замечания к черновику.'
        : 'Оформление подобрано. Текст сохранён — проверьте результат перед применением.';
      await persist(d);
      if (dialog.isConnected) draw();
    } finally {
      busy = false;
      controls();
      if (d && dialog.isConnected) progress.textContent = d.status.message;
      revealIssues();
    }
  }
  function targets() {
    $('[data-template-picker]').hidden = field('target').value !== 'slide';
    const target = field('target').value,
      single = ['section', 'slide'].includes(target);
    field('count').max = target === 'page' ? '5' : '6';
    field('count').disabled = single;
    field('count').value = single
      ? '1'
      : String(Math.min(Number(field('count').value) || 1, Number(field('count').max)));
    const presentation = target === 'slide' || target === 'presentation';
    for (const radio of form.querySelectorAll<HTMLInputElement>('[name=format]'))
      radio.checked = radio.value === (presentation ? 'presentation' : 'page');
    for (const button of dialog.querySelectorAll<HTMLElement>('[data-scope]')) {
      const document = button.dataset.scope === 'document';
      button.setAttribute('aria-pressed', String(document !== single));
      button.textContent = presentation
        ? document
          ? 'Вся презентация'
          : 'Один слайд'
        : document
          ? 'Весь сайт'
          : 'Одна секция';
    }
    $('[data-count-label]').textContent = presentation ? 'Слайдов' : 'Секций';
    updateContext();
    controls();
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    protect(() => start('new'))();
  });
  // The footer is outside the form; explicitly start after native field validation.
  // Keep validation in start() for both pointer and keyboard submission.
  submit.addEventListener(
    'click',
    protect(() => start('new')),
  );
  field('target').addEventListener('change', targets);
  for (const radio of form.querySelectorAll<HTMLInputElement>('[name=format]'))
    radio.addEventListener('change', () => {
      const single = ['section', 'slide'].includes(field('target').value);
      field('target').value =
        radio.value === 'page' ? (single ? 'section' : 'page') : single ? 'slide' : 'presentation';
      targets();
      contextChanged();
    });
  for (const control of dialog.querySelectorAll<HTMLButtonElement>('[data-scope]'))
    control.addEventListener('click', () => {
      const presentation = field('format').value === 'presentation';
      const single = control.dataset.scope === 'section';
      field('target').value = presentation
        ? single
          ? 'slide'
          : 'presentation'
        : single
          ? 'section'
          : 'page';
      if (!single && Number(field('count').value) === 1)
        field('count').value = presentation ? '6' : '5';
      targets();
      contextChanged();
    });
  form.addEventListener('input', contextChanged);
  form.addEventListener('change', contextChanged);
  for (const tab of dialog.querySelectorAll<HTMLElement>('[data-step]'))
    tab.addEventListener('click', () => showStep(Number(tab.dataset.step)));
  for (const control of dialog.querySelectorAll<HTMLElement>('[data-context],[data-back]'))
    control.addEventListener('click', () => showStep(0));
  $('[data-plan]').addEventListener('click', () => {
    drawOutline();
    showStep(1);
  });
  $('[data-redo]').addEventListener(
    'click',
    protect(() => start('new')),
  );
  $('[data-issues-toggle]').addEventListener('click', () =>
    issuePanel($('#ai-issue-panel').hidden),
  );
  $('[data-issues-close]').addEventListener('click', () => {
    issuePanel(false);
    $('[data-issues-toggle]').focus();
  });
  $('[data-edit-undo]').addEventListener('click', () => moveEditHistory('undo'));
  $('[data-edit-redo]').addEventListener('click', () => moveEditHistory('redo'));
  preview.addEventListener(
    'keydown',
    (event) => {
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        !target.classList.contains('inline-editable') ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey
      )
        return;
      const key = event.key.toLowerCase();
      const direction =
        key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' ? 'redo' : undefined;
      if (!direction) return;
      event.preventDefault();
      event.stopPropagation();
      moveEditHistory(direction);
    },
    { capture: true },
  );
  for (const control of dialog.querySelectorAll<HTMLElement>('[data-view]'))
    control.addEventListener('click', () => {
      resultView = control.dataset.view as 'all' | 'single';
      paintPreview();
    });
  $('[data-resume]').addEventListener(
    'click',
    protect(() => {
      if (step === 1 && d && !unfinished()) d.awaitingOutline = true;
      return start('resume');
    }),
  );
  $('[data-open-draft]').addEventListener('click', () => {
    if (!d || contextDirty) return;
    showStep(d.awaitingOutline || !d.sections.some(Boolean) ? (d.outline.length ? 1 : 0) : 2);
    restored = false;
    controls();
  });
  $('[data-repeat]').addEventListener(
    'click',
    protect(() => {
      if (readiness !== 'ready') {
        showDialog(connectionDialog, () => $('[data-repeat]'));
        return;
      }
      return start('repeat');
    }),
  );
  $('[data-cancel]').addEventListener('click', () => abort?.abort());
  $('[data-check]').addEventListener('click', protect(verify));
  $('[data-ack]').addEventListener('change', controls);
  $('[data-fit]').addEventListener('click', protect(fitPreview));
  async function applyDraft() {
    if (!d || busy || applying || !acknowledge.checked || reviewBlocker()) return;
    applying = true;
    controls();
    try {
      await verify();
      if (Object.keys(d.errors).length || unfinished()) return;
      await queue;
      await apply(d);
      dialog.close();
    } finally {
      applying = false;
      controls();
    }
  }
  $('[data-apply]').addEventListener('click', () => {
    if (!d || applyButton.disabled) return;
    const { dialog: confirmation, body } = libraryDialog(
      'Применить черновик?',
      'product-dialog project-dialog-frame',
    );
    body.append(
      el(
        'p',
        '',
        isInsertion()
          ? 'Черновик будет вставлен после выбранной секции. Текущее содержание сохранится.'
          : 'Черновик будет открыт как отдельный проект.',
      ),
    );
    const message = el('p', 'ai-confirm-error');
    message.setAttribute('role', 'alert');
    body.append(message);
    const footer = el('div', 'af-dialog__actions');
    const confirm = button(
      'Применить черновик',
      protect(async () => {
        confirm.disabled = true;
        try {
          await applyDraft();
          if (!dialog.isConnected) confirmation.close();
          else if (d && Object.keys(d.errors).length) {
            confirmation.close();
            revealIssues();
          } else message.textContent = reviewBlocker();
        } catch (error) {
          message.textContent = friendly(error);
        } finally {
          confirm.disabled = false;
        }
      }),
      'af-btn',
    );
    footer.append(
      button('Отмена', () => confirmation.close(), 'af-btn af-btn--secondary'),
      confirm,
    );
    confirmation.append(footer);
    confirmation.addEventListener('close', () => confirmation.remove(), { once: true });
    dialog.append(confirmation);
    showDialog(confirmation, () => applyButton);
  });
  $('[data-anchor]').addEventListener(
    'click',
    protect(async () => {
      if (!d) return;
      d.projectId = context.projectId;
      d.anchorId = context.anchorId;
      await persist(d);
      messages();
    }),
  );
  function selectSection(index: number) {
    selectedIndex = index;
    if (d?.request.kind === 'presentation') resultView = 'single';
    picker.value = String(index);
    for (const [i, item] of Array.from(
      dialog.querySelectorAll<HTMLElement>('.ai-nav-item'),
    ).entries())
      item.setAttribute('aria-current', String(i === index));
    paintPreview();
    if (d?.request.kind === 'page' && resultView === 'all')
      preview
        .querySelector(`[data-section-id="${d.sections[selectedIndex]?.id}"]`)
        ?.scrollIntoView({ block: 'start' });
    controls();
  }
  picker.addEventListener('change', () => selectSection(Number(picker.value)));
  $('[data-prev-slide]').addEventListener('click', () => selectSection(selectedIndex - 1));
  $('[data-next-slide]').addEventListener('click', () => selectSection(selectedIndex + 1));
  dialog.addEventListener('keydown', (event) => {
    if (
      step !== 2 ||
      busy ||
      d?.request.kind !== 'presentation' ||
      resultView !== 'single' ||
      (event.target as Element).closest(
        'input,textarea,select,[contenteditable],dialog[open] dialog[open]',
      )
    )
      return;
    if (event.key === 'ArrowLeft' && selectedIndex > 0) {
      event.preventDefault();
      selectSection(selectedIndex - 1);
    }
    if (event.key === 'ArrowRight' && selectedIndex < d.sections.length - 1) {
      event.preventDefault();
      selectSection(selectedIndex + 1);
    }
  });
  function sizePreview() {
    const width = $<HTMLSelectElement>('[data-device]').value + 'px';
    preview.dataset.kind = d?.request.kind;
    preview.style.width = d?.request.kind === 'presentation' ? '100%' : `min(100%, ${width})`;
    preview.style.maxWidth = d?.request.kind === 'presentation' ? '100%' : width;
  }
  $('[data-device]').addEventListener('change', sizePreview);
  $('[data-diagnostics]').addEventListener('click', () => {
    $('[data-diagnostics]').setAttribute('aria-expanded', 'true');
    showDialog(connectionDialog, () => $('[data-diagnostics]'));
    void preparation();
  });
  for (const control of dialog.querySelectorAll<HTMLElement>(
    '[data-connection-close],[data-connection-done]',
  ))
    control.addEventListener('click', () => connectionDialog.close());
  connectionDialog.addEventListener('cancel', (event) => event.stopPropagation());
  connectionDialog.addEventListener('close', () =>
    $('[data-diagnostics]').setAttribute('aria-expanded', 'false'),
  );
  $('[data-add-material]').addEventListener('click', () => field('upload').click());
  $('[data-close]').addEventListener('click', () => {
    dialog.close();
  });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('ai-open');
    for (const child of dialog.querySelectorAll<HTMLDialogElement>('dialog[open]')) child.close();
    abort?.abort();
    disposeControls(dialog);
    controller?.destroy();
    for (const item of gridControllers) item.destroy();
    for (const item of navControllers) item.destroy();
    dialog.remove();
  });
  function materialRow(m: Material, local = false) {
    if (materials.some((material) => material.id === m.id)) return;
    materials.push(m);
    const row = el('div', 'ai-material'),
      label = el('label', 'af-check'),
      checkbox = el('input', 'af-checkbox'),
      img = el('img');
    checkbox.type = 'checkbox';
    checkbox.dataset.material = m.id;
    checkbox.checked = chosen.has(m.id);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked && chosen.size >= 6) {
        checkbox.checked = false;
        showError('Выберите не более шести материалов.');
        return;
      }
      if (checkbox.checked) chosen.add(m.id);
      else chosen.delete(m.id);
      contextChanged();
      selectedMaterials();
    });
    img.src = m.src;
    img.alt = '';
    label.append(checkbox, img, el('span', 'ai-material-name', m.name));
    row.append(label);
    if (local) {
      const description = el('input', 'af-input');
      description.value = m.description;
      description.placeholder = 'Что изображено и для чего использовать';
      description.setAttribute('aria-label', 'Описание ' + m.name);
      description.maxLength = 200;
      description.dataset.descriptionId = m.id;
      description.addEventListener(
        'change',
        protect(async () => {
          m.description = description.value;
          await describeAsset(m.id.replace('asset:', ''), description.value);
          const selected = dialog.querySelector<HTMLInputElement>(
            `[data-selected-description-id="${CSS.escape(m.id)}"]`,
          );
          if (selected) selected.value = description.value;
        }),
      );
      row.append(description);
    }
    $('.ai-assets').append(row);
  }
  function selectedMaterials() {
    const host = $('.ai-selected-materials');
    host.replaceChildren();
    for (const material of materials.filter(
      (material) => chosen.has(material.id) && material.category === 'local',
    )) {
      const row = el('div', 'ai-selected-asset'),
        image = el('img'),
        data = el('div', 'ai-selected-data');
      image.src = material.src;
      image.alt = '';
      const description = el('input', 'af-input af-input--sm');
      description.value = material.description;
      description.maxLength = 200;
      description.dataset.selectedDescriptionId = material.id;
      description.placeholder = 'Что изображено и для чего использовать';
      description.setAttribute('aria-label', 'Описание выбранного материала ' + material.name);
      description.addEventListener(
        'change',
        protect(async () => {
          material.description = description.value;
          await describeAsset(material.id.replace('asset:', ''), description.value);
          const source = dialog.querySelector<HTMLInputElement>(
            `[data-description-id="${CSS.escape(material.id)}"]`,
          );
          if (source) source.value = description.value;
        }),
      );
      const unselect = () => {
        chosen.delete(material.id);
        const source = dialog.querySelector<HTMLInputElement>(
          `[data-material="${CSS.escape(material.id)}"]`,
        );
        if (source) source.checked = false;
        contextChanged();
        selectedMaterials();
      };
      const label = el('label', 'af-check ai-selected-check'),
        check = el('input', 'af-checkbox');
      check.type = 'checkbox';
      check.checked = true;
      check.addEventListener('change', unselect);
      label.append(check, el('span', '', 'Использовать'));
      const remove = button(
        '',
        unselect,
        'af-btn af-btn--clear af-btn--icon ai-control ai-icon-control',
        'close',
      );
      remove.setAttribute('aria-label', 'Убрать материал ' + material.name);
      data.append(el('strong', '', material.name), description, label);
      row.append(image, data, remove);
      host.append(row);
    }
  }
  $('.ai-example').addEventListener('click', () => {
    field('sources').value = productFacts;
    field('audience').value = 'Авторы контента';
    field('prompt').value = demoPrompts[context.kind];
    contextChanged();
  });
  $('[data-example-result]').addEventListener(
    'click',
    protect(async () => {
      const { createDocumentFromTemplate } = await import('../templates');
      const kind = field('format').value === 'presentation' ? 'presentation' : 'page';
      const sample = createDocumentFromTemplate(kind, `document/${kind}/example`);
      const content = sample.pages.filter(
        (page) => page.role !== 'header' && page.role !== 'footer',
      );
      const pages = (content.length ? content : sample.pages).slice(0, kind === 'page' ? 5 : 6);
      // Isolated examples cannot navigate to pages outside this preview.
      for (const page of pages) {
        for (const widget of page.widgets)
          if (
            widget.type === 'button' &&
            widget.action.type !== 'link' &&
            'target' in widget.action
          )
            widget.action = { type: 'link', href: '#' };
        if (!page.title)
          for (const widget of page.widgets)
            if (widget.type === 'text') {
              const heading = widget.content.find((block) => block.type === 'heading');
              if (heading && 'text' in heading) {
                page.title = heading.text;
                break;
              }
            }
      }
      if (!dialog.isConnected) return;
      exampleBackup = { draft: d, selected: selectedIndex, view: resultView, history: editHistory };
      d = newDraft(
        {
          kind,
          scope: 'document',
          count: pages.length,
          prompt: 'Пример фирменного оформления',
          audience: '',
          sources: '',
        },
        context.projectId,
        context.anchorId,
        provider.model,
      );
      d.title = sample.title;
      editHistory = undefined;
      d.sections = pages;
      d.outline = pages.map((section, index) => ({
        composition: 'text',
        title: section.title || 'Раздел ' + (index + 1),
        purpose: 'Пример оформления',
      }));
      d.status = {
        stage: 'ready',
        current: pages.length,
        total: pages.length,
        message: 'Пример оформления',
      };
      selectedIndex = 0;
      resultView = 'all';
      step = 2;
      draw();
    }),
  );
  $('[data-close-example]').addEventListener('click', () => showStep(0));
  document.body.append(dialog);
  showDialog(dialog);
  const readinessAbort = new AbortController();
  let readinessTimer: ReturnType<typeof setTimeout> | undefined,
    readinessRequest = 0;
  const connection = el('p', 'ai-readiness');
  connection.setAttribute('role', 'status');
  connection.setAttribute('aria-live', 'polite');
  $('.ai-connection-info').append(connection);
  const retry = button(
    'Повторить проверку',
    () => void preparation(),
    'af-btn af-btn--secondary af-btn--sm',
  );
  retry.hidden = true;
  connection.after(retry);
  function focusResult() {
    const heading = dialog.querySelector<HTMLElement>(
      `[data-pane="${step}"] h1,[data-pane="${step}"] h2`,
    );
    (heading ?? progress).focus({ preventScroll: true });
  }
  async function preparation() {
    const request = ++readinessRequest;
    clearTimeout(readinessTimer);
    readiness = 'checking';
    connection.textContent = 'Проверяем готовность ИИ…';
    retry.hidden = true;
    controls();
    try {
      const response = await fetch(
        '/api/ai/readiness' +
          (provider.model === MODEL ? '' : '?model=' + encodeURIComponent(provider.model)),
        {
          signal: AbortSignal.any([readinessAbort.signal, AbortSignal.timeout(8000)]),
        },
      );
      if (!response.ok)
        throw new Error('Сервис ИИ не отвечает. Проверьте подключение и повторите проверку.');
      const state = await response.json();
      if (readinessAbort.signal.aborted || request !== readinessRequest) return;
      if (Array.isArray(state.models)) {
        availableModels = state.models.map((model: { name: string }) => model.name);
        selectModel(provider.model);
      }
      if (state.ready) {
        readiness = 'ready';
        connection.textContent = 'ИИ готов к созданию черновика.';
      } else if (
        (!state.reason || state.reason === 'preparation') &&
        state.preparation &&
        state.preparation.stage !== 'error' &&
        state.preparation.stage !== 'ready'
      ) {
        readiness = 'preparing';
        connection.textContent = 'Подготовка ИИ: ' + friendly(state.preparation.message);
        readinessTimer = setTimeout(() => void preparation(), 3000);
      } else {
        readiness = 'unavailable';
        connection.textContent =
          'ИИ недоступен. ' +
          friendly(
            state.reason === 'ollama-unavailable'
              ? 'Нет связи с локальной моделью. Попросите администратора запустить Ollama и проверить подключение к ней.'
              : state.error ||
                  state.preparation?.message ||
                  'Попросите администратора проверить подготовку модели.',
          );
        retry.hidden = false;
      }
    } catch (e) {
      if (readinessAbort.signal.aborted || request !== readinessRequest) return;
      readiness = 'unavailable';
      connection.textContent = 'ИИ недоступен. ' + friendly(e);
      retry.hidden = false;
    } finally {
      if (!readinessAbort.signal.aborted && request === readinessRequest) {
        controls();
      }
    }
  }
  void preparation();
  modelPicker.addEventListener('change', () => {
    if (initializing || busy || applying) return;
    selectModel(modelPicker.value);
    preferredModel = provider.model;
    try {
      localStorage.setItem(modelSettingKey, provider.model);
    } catch {}
    void preparation();
  });
  dialog.addEventListener(
    'close',
    () => {
      readinessAbort.abort();
      clearTimeout(readinessTimer);
    },
    { once: true },
  );
  try {
    const manifest = await loadBrandManifest().catch((e) => {
      showError(
        'Библиотека материалов недоступна. Можно загрузить своё изображение. ' + friendly(e),
      );
      return undefined;
    });
    if (!dialog.isConnected) return;
    for (const a of manifest?.assets.filter((a) => 'url' in a) ?? []) {
      if (!a.url) continue;
      const m = { id: a.id, name: a.name, description: a.usage, src: a.url, category: a.category };
      materialRow(m);
    }
    for (const a of await listAssets())
      materialRow(
        {
          id: 'asset:' + a.id,
          name: a.description || 'Свой материал ' + a.id.slice(0, 6),
          description: a.description ?? '',
          src: a.data,
          category: 'local',
        },
        true,
      );
    d = await loadDraftSetting();
    if (context.newDocument && d?.projectId !== context.projectId) d = undefined;
    if (d) {
      restored = true;
      $('[data-restored-summary]').textContent =
        `${d.title} · ${extent(d.request.count, d.request.kind)}. Откройте его, чтобы продолжить проверку или генерацию.`;
      if (!preferredModel && d.model && d.model !== provider.model) {
        selectModel(d.model);
        void preparation();
      }
      field('target').value =
        d.request.scope === 'document'
          ? d.request.kind
          : d.request.kind === 'page'
            ? 'section'
            : 'slide';
      field('count').value = String(d.request.count);
      field('useTemplateInstructions').checked = d.request.useTemplateInstructions ?? false;
      field('composition').value = d.request.composition ?? '';
      field('prompt').value = d.request.prompt;
      field('audience').value = d.request.audience;
      field('sources').value = d.request.sources;
      if (d.materialIds) {
        chosen.clear();
        d.materialIds.forEach((id) => chosen.add(id));
        dialog
          .querySelectorAll<HTMLInputElement>('[data-material]')
          .forEach((n) => (n.checked = chosen.has(n.dataset.material!)));
      }
      if (!['ready', 'error', 'cancelled'].includes(d.status.stage)) {
        d.status.stage = 'cancelled';
        d.status.message = unfinished()
          ? 'Восстановлен черновик. Нажмите «Продолжить».'
          : 'Восстановлен черновик. Проверьте содержание перед применением.';
      }
      draw();
    } else
      field('target').value = context.newDocument
        ? context.kind
        : context.kind === 'page'
          ? 'section'
          : 'slide';
    if (context.newDocument) {
      if (!d) field('count').value = context.kind === 'page' ? '5' : '6';
    }
    targets();
    updateContext();
    selectedMaterials();
    if (context.demo && !d) {
      field('sources').value = productFacts;
      field('audience').value = 'Авторы контента';
      field('prompt').value = demoPrompts[context.kind];
    }
    controls();
  } catch (e) {
    showError(e);
  } finally {
    initializing = false;
    controls();
  }
  field('upload').addEventListener(
    'change',
    protect(async () => {
      const files = Array.from(field('upload').files ?? []);
      for (const file of files) {
        const data = await readImage(file),
          id = await addAsset(data, file.name);
        if (chosen.size < 6) chosen.add('asset:' + id);
        materialRow(
          {
            id: 'asset:' + id,
            name: file.name,
            description: file.name,
            src: data,
            category: 'local',
          },
          true,
        );
      }
      contextChanged();
      selectedMaterials();
      field('upload').value = '';
    }),
  );
}
