import { showDialog, libraryDialog, el, button } from './ui';
import { actionIcon, type ActionIcon } from './action-icons';
import { inspectStorage, removeUnusedAssets, getAsset, describeAsset } from './storage';

type StorageInfo = Awaited<ReturnType<typeof inspectStorage>>;
type Material = StorageInfo['assets'][number];
type Filter = 'all' | 'unused' | 'used';

function size(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** unit).toLocaleString('ru-RU', { maximumFractionDigits: unit ? 1 : 0 })} ${units[unit]}`;
}

function control(
  text: string,
  action: () => void,
  classes = 'af-btn af-btn--secondary',
  icon?: ActionIcon,
) {
  return button(text, action, classes + ' project-control', icon);
}

function frame(title: string, classes: string, subtitle: string) {
  const result = libraryDialog(title, 'product-dialog project-dialog-frame ' + classes);
  const heading = result.dialog.querySelector<HTMLElement>('.af-dialog__title')!;
  const group = el('div', 'project-dialog-heading');
  heading.replaceWith(group);
  group.append(heading, el('p', 'project-dialog-subtitle', subtitle));
  result.dialog
    .querySelectorAll('.af-btn')
    .forEach((button) => button.classList.add('project-control'));
  result.dialog.addEventListener('close', () => result.dialog.remove(), { once: true });
  return result;
}

export function storageDialog(returnFocus?: () => HTMLElement | null | undefined) {
  const { dialog, body } = frame(
    'Хранилище и материалы',
    'storage-manager',
    'Изображения, их использование и свободное место в этом браузере.',
  );
  const status = el('p', 'storage-status', 'Проверяем хранилище…');
  status.setAttribute('role', 'status');
  const error = el('p', 'storage-error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const stats = el('div', 'storage-summary');
  const metrics = new Map<string, { value: HTMLElement; detail: HTMLElement }>();
  for (const [key, label] of [
    ['materials', 'Материалы'],
    ['free', 'Можно освободить'],
    ['projects', 'Проекты'],
  ]) {
    const card = el('div', 'storage-stat'),
      value = el('strong', '', '—'),
      detail = el('span', 'storage-stat-detail', 'Загружаем…');
    card.append(el('span', 'storage-stat-label', label), value, detail);
    stats.append(card);
    metrics.set(key, { value, detail });
  }
  const capacity = el('div', 'storage-capacity');
  capacity.hidden = true;
  const capacityText = el('span'),
    capacityBar = el('div', 'storage-capacity-bar'),
    capacityFill = el('span');
  capacityBar.append(capacityFill);
  capacity.append(
    capacityText,
    capacityBar,
    el('small', '', 'Включает проекты, историю и материалы. Оценка браузера.'),
  );
  const overview = el('details', 'storage-overview');
  overview.append(el('summary', 'af-btn af-btn--clear', 'Сводка хранилища'), stats, capacity);
  const overviewMedia = window.matchMedia('(min-width: 641px)');
  const resizeOverview = () => {
    overview.open = overviewMedia.matches;
  };
  resizeOverview();
  overviewMedia.addEventListener('change', resizeOverview);
  const toolbar = el('div', 'storage-toolbar'),
    search = el('input', 'af-input storage-search'),
    sort = el('select', 'af-select');
  search.type = 'search';
  search.placeholder = 'Найти материал или проект';
  search.setAttribute('aria-label', 'Поиск материалов хранилища');
  sort.setAttribute('aria-label', 'Сортировка материалов хранилища');
  for (const [value, label] of [
    ['largest', 'Сначала большие'],
    ['smallest', 'Сначала маленькие'],
    ['name', 'По названию'],
  ]) {
    const option = el('option', '', label);
    option.value = value;
    sort.append(option);
  }
  const refresh = control('Обновить', () => void load(), 'af-btn af-btn--ghost', 'reset');
  toolbar.append(search, sort, refresh);
  const filterBar = el('div', 'storage-filters');
  filterBar.setAttribute('role', 'group');
  filterBar.setAttribute('aria-label', 'Использование материалов');
  const filters = new Map<Filter, { button: HTMLButtonElement; count: HTMLElement }>();
  let filter: Filter = 'all',
    info: StorageInfo | undefined,
    loading = false,
    failed = false,
    disposed = false,
    generation = 0;
  let shown: Material[] = [];
  const selected = new Set<string>(),
    children = new Set<HTMLDialogElement>();
  const list = el('div', 'storage-materials'),
    result = el('p', 'storage-results'),
    selection = el('p', 'storage-selection-summary', 'Ничего не выбрано');
  result.setAttribute('aria-live', 'polite');
  for (const [key, label] of [
    ['all', 'Все'],
    ['unused', 'Можно удалить'],
    ['used', 'Используются'],
  ] as const) {
    const button = control(
      label,
      () => {
        filter = key;
        render();
      },
      'af-btn af-btn--clear storage-filter',
    );
    const count = el('span', 'storage-filter-count', '0');
    button.setAttribute('aria-pressed', String(key === filter));
    button.append(count);
    filters.set(key, { button, count });
    filterBar.append(button);
  }
  const bulk = control(
    'Выбрать все',
    () => {
      shown.filter((asset) => !asset.usedBy.length).forEach((asset) => selected.add(asset.id));
      updateSelection();
    },
    'af-btn af-btn--clear',
  );
  const clear = control(
    'Снять выбор',
    () => {
      selected.clear();
      updateSelection();
    },
    'af-btn af-btn--clear',
  );
  bulk.title = 'Выбрать все неиспользуемые материалы в текущем списке';
  const bulkBar = el('div', 'storage-bulk');
  bulkBar.append(result, bulk, clear);
  const remove = control(
    'Удалить выбранные',
    confirmRemoval,
    'af-btn af-btn--secondary storage-remove',
    'delete',
  );
  remove.disabled = true;
  const done = control('Готово', () => dialog.close(), 'af-btn project-primary');
  const actions = el('div', 'af-dialog__actions library-dialog-actions storage-actions');
  const actionButtons = el('div', 'storage-action-buttons');
  actionButtons.append(remove, done);
  actions.append(selection, actionButtons);
  const note = el(
    'p',
    'storage-protection-note',
    'Изображения в проектах, корзине, версиях и черновике защищены от удаления.',
  );
  const tools = el('div', 'storage-tools');
  tools.append(toolbar, filterBar, bulkBar);
  body.append(overview, status, error, tools, note, list);
  dialog.append(actions);

  const visible = new Map<string, HTMLElement>(),
    pending = new Set<string>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const host = entry.target as HTMLElement,
          id = host.dataset.previewId!;
        if (entry.isIntersecting) visible.set(id, host);
        else {
          visible.delete(id);
          host.replaceChildren(actionIcon('image'));
          delete host.dataset.loaded;
        }
      }
      pump();
    },
    { root: body, rootMargin: '80px' },
  );
  function pump() {
    if (disposed) return;
    for (const [id, host] of visible) {
      if (pending.size >= 4) break;
      if (pending.has(id) || host.dataset.loaded) continue;
      pending.add(id);
      const epoch = generation;
      void getAsset(id)
        .then((asset) => {
          if (disposed || epoch !== generation || visible.get(id) !== host) return;
          host.dataset.loaded = 'true';
          if (!asset?.data.startsWith('data:image/')) return;
          const image = el('img');
          image.alt = '';
          image.decoding = 'async';
          image.src = asset.data;
          image.addEventListener(
            'error',
            () => {
              if (host.contains(image)) host.replaceChildren(actionIcon('image'));
            },
            { once: true },
          );
          host.replaceChildren(image);
        })
        .catch(() => {
          if (!disposed && epoch === generation) host.dataset.loaded = 'true';
        })
        .finally(() => {
          pending.delete(id);
          pump();
        });
    }
  }

  function track(child: HTMLDialogElement, returnFocus: () => HTMLElement | null | undefined) {
    children.add(child);
    child.addEventListener('close', () => children.delete(child), { once: true });
    document.body.append(child);
    showDialog(child, returnFocus);
  }

  function preview(asset: Material) {
    const { dialog: child, body: content } = frame(
      'Материал',
      'storage-preview-dialog',
      'Просмотр и название изображения.',
    );
    const imageHost = el('div', 'storage-large-preview'),
      message = el('p'),
      form = el('form'),
      label = el('label', 'project-form-field', 'Название материала'),
      name = el('input', 'af-input project-form-input');
    name.value = asset.description === 'Без описания' ? '' : asset.description;
    name.required = true;
    name.maxLength = 200;
    name.setAttribute('aria-label', 'Название материала');
    label.append(name);
    form.append(label);
    form.id = `storage-name-${crypto.randomUUID()}`;
    message.setAttribute('role', 'status');
    message.textContent = 'Загружаем изображение…';
    content.append(
      imageHost,
      message,
      form,
      el(
        'p',
        'storage-detail-usage',
        asset.usedBy.length
          ? 'Используется: ' + asset.usedBy.join('; ')
          : 'Не используется в проектах, корзине, версиях и черновике.',
      ),
    );
    const footer = el('div', 'af-dialog__actions library-dialog-actions project-dialog-actions'),
      download = el('a', 'af-btn af-btn--secondary project-control', 'Скачать изображение');
    download.hidden = true;
    const save = control('Сохранить', () => {}, 'af-btn project-primary');
    save.type = 'submit';
    save.setAttribute('form', form.id);
    content.append(download);
    footer.append(
      control('Закрыть', () => child.close(), 'af-btn af-btn--ghost project-neutral'),
      save,
    );
    child.append(footer);
    track(
      child,
      () =>
        list.querySelector<HTMLElement>(`[data-preview-id="${CSS.escape(asset.id)}"]`) ?? search,
    );
    void getAsset(asset.id)
      .then((record) => {
        if (!child.isConnected) return;
        if (!record?.data.startsWith('data:image/'))
          throw new Error(
            'Не удалось открыть изображение. Обновите хранилище и повторите попытку.',
          );
        const image = el('img');
        image.alt = asset.description;
        image.decoding = 'async';
        image.src = record.data;
        image.addEventListener(
          'error',
          () => {
            message.textContent = 'Изображение не удалось отобразить. Его можно скачать.';
          },
          { once: true },
        );
        imageHost.append(image);
        message.textContent = `${asset.mediaType} · примерно ${size(asset.bytes)}`;
        download.href = record.data;
        const extension = asset.mediaType === 'JPEG' ? 'jpg' : asset.mediaType.toLowerCase();
        download.download =
          (asset.description.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 120) ||
            'material') +
          '.' +
          extension;
        download.hidden = false;
      })
      .catch((e) => {
        if (child.isConnected) message.textContent = (e as Error).message;
      });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!name.value.trim()) {
        name.focus();
        return;
      }
      save.disabled = true;
      void describeAsset(asset.id, name.value.trim())
        .then(async () => {
          await load();
          child.close();
        })
        .catch((e) => {
          message.textContent = (e as Error).message;
        })
        .finally(() => {
          save.disabled = false;
        });
    });
  }

  function updateSelection() {
    const assets = (info?.assets ?? []).filter((asset) => selected.has(asset.id));
    const hidden = assets.filter((asset) => !shown.some((row) => row.id === asset.id)).length;
    selection.textContent = assets.length
      ? `Выбрано: ${assets.length} · ${size(assets.reduce((total, asset) => total + asset.bytes, 0))}${hidden ? ` · скрыто фильтром: ${hidden}` : ''}`
      : 'Ничего не выбрано';
    remove.disabled = !assets.length || loading || failed;
    clear.disabled = !assets.length || loading;
    bulk.disabled =
      loading || !shown.some((asset) => !asset.usedBy.length && !selected.has(asset.id));
    list.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((check) => {
      check.checked = selected.has(check.value);
      check.closest('.storage-asset')?.classList.toggle('storage-asset--selected', check.checked);
    });
  }

  function render() {
    generation++;
    observer.disconnect();
    visible.clear();
    list.replaceChildren();
    const assets = info?.assets ?? [],
      free = assets.filter((asset) => !asset.usedBy.length);
    for (const [key, entry] of filters) {
      entry.button.setAttribute('aria-pressed', String(key === filter));
      entry.count.textContent = String(
        key === 'all'
          ? assets.length
          : key === 'unused'
            ? free.length
            : assets.length - free.length,
      );
    }
    const query = search.value.trim().toLocaleLowerCase('ru');
    shown = assets
      .filter(
        (asset) =>
          (filter === 'all' ||
            (filter === 'unused' ? !asset.usedBy.length : !!asset.usedBy.length)) &&
          `${asset.description} ${asset.usedBy.join(' ')}`.toLocaleLowerCase('ru').includes(query),
      )
      .sort((a, b) =>
        sort.value === 'name'
          ? a.description.localeCompare(b.description, 'ru')
          : sort.value === 'smallest'
            ? a.bytes - b.bytes
            : b.bytes - a.bytes,
      );
    result.textContent = `Показано: ${shown.length} из ${assets.length}`;
    for (const asset of shown) {
      const row = el('article', 'storage-asset'),
        selection = el('label', 'af-check storage-selection'),
        check = el('input', 'af-checkbox'),
        thumbnail = control(
          '',
          () => preview(asset),
          'af-btn af-btn--clear storage-preview',
          'image',
        ),
        details = el('div', 'storage-asset-info'),
        heading = el('h3', '', asset.description),
        meta = el('p', 'storage-asset-meta', `${asset.mediaType} · ${size(asset.bytes)}`),
        state = el(
          'span',
          'storage-asset-state' + (asset.usedBy.length ? ' storage-asset-state--used' : ''),
          asset.usedBy.length ? 'Используется' : 'Можно удалить',
        );
      check.type = 'checkbox';
      check.value = asset.id;
      check.disabled = !!asset.usedBy.length;
      check.setAttribute('aria-label', 'Удалить ' + asset.description);
      selection.append(check);
      thumbnail.dataset.previewId = asset.id;
      thumbnail.setAttribute('aria-label', 'Открыть материал: ' + asset.description);
      thumbnail.title = 'Просмотр и название материала';
      details.append(heading, meta);
      if (asset.usedBy.length) {
        const usage = el('details', 'storage-usage'),
          summary = el(
            'summary',
            'af-btn af-btn--clear',
            `Где используется: ${asset.usedBy.length}`,
          ),
          places = el('ul');
        usage.id = `storage-usage-${asset.id}`;
        check.setAttribute('aria-describedby', usage.id);
        for (const label of asset.usedBy) places.append(el('li', '', label));
        usage.append(summary, places);
        details.append(usage);
      } else
        details.append(
          el('p', 'storage-unused-note', 'Не используется. Можно выбрать для удаления.'),
        );
      check.addEventListener('change', () => {
        if (check.checked) selected.add(asset.id);
        else selected.delete(asset.id);
        updateSelection();
      });
      row.append(selection, thumbnail, details, state);
      list.append(row);
      observer.observe(thumbnail);
    }
    if (!shown.length && !loading) {
      const empty = el('div', 'storage-empty');
      empty.append(
        actionIcon(query ? 'search' : 'image'),
        el(
          'h3',
          '',
          failed
            ? 'Не удалось загрузить материалы'
            : !assets.length
              ? 'Материалов пока нет'
              : 'Ничего не найдено',
        ),
        el(
          'p',
          '',
          failed
            ? 'Нажмите «Обновить», чтобы повторить проверку.'
            : !assets.length
              ? 'Добавленные в проекты и библиотеку изображения появятся здесь.'
              : 'Измените запрос или выберите другой фильтр.',
        ),
      );
      if (query || filter !== 'all')
        empty.append(
          control(
            'Сбросить фильтры',
            () => {
              search.value = '';
              filter = 'all';
              render();
              search.focus();
            },
            'af-btn af-btn--secondary',
          ),
        );
      list.append(empty);
    }
    updateSelection();
  }

  async function load() {
    if (loading || disposed) return;
    loading = true;
    failed = false;
    refresh.disabled = true;
    error.hidden = true;
    list.setAttribute('aria-busy', 'true');
    status.textContent = 'Проверяем хранилище…';
    updateSelection();
    try {
      const next = await inspectStorage();
      if (disposed) return;
      info = next;
      for (const id of selected)
        if (!next.assets.some((asset) => asset.id === id && !asset.usedBy.length))
          selected.delete(id);
      const free = next.assets.filter((asset) => !asset.usedBy.length);
      metrics.get('materials')!.value.textContent = String(next.assets.length);
      metrics.get('materials')!.detail.textContent =
        `Примерно ${size(next.assets.reduce((total, asset) => total + asset.bytes, 0))}`;
      metrics.get('free')!.value.textContent = size(
        free.reduce((total, asset) => total + asset.bytes, 0),
      );
      metrics.get('free')!.detail.textContent = `Неиспользуемых материалов: ${free.length}`;
      metrics.get('projects')!.value.textContent = String(next.projectCount);
      metrics.get('projects')!.detail.textContent = `В корзине: ${next.trashCount}`;
      status.textContent = `Материалов: ${next.assets.length}.${next.usage !== undefined ? ` Занято ${size(next.usage)}.` : ''}`;
      capacity.hidden = !(next.usage !== undefined && next.quota && next.quota > 0);
      if (!capacity.hidden) {
        capacityText.textContent = `Занято приложением ${size(next.usage!)} из ${size(next.quota!)}`;
        capacityFill.style.width =
          Math.min(100, Math.max(0, (next.usage! / next.quota!) * 100)) + '%';
      }
    } catch (e) {
      if (!disposed) {
        failed = true;
        error.textContent = 'Не удалось прочитать хранилище: ' + (e as Error).message;
        error.hidden = false;
        status.textContent = 'Нажмите «Обновить», чтобы повторить проверку.';
      }
    } finally {
      loading = false;
      refresh.disabled = false;
      list.removeAttribute('aria-busy');
      if (!disposed) render();
    }
  }

  function confirmRemoval() {
    const assets =
      info?.assets.filter((asset) => selected.has(asset.id) && !asset.usedBy.length) ?? [];
    if (!assets.length || loading || failed) return;
    const { dialog: child, body: content } = frame(
      'Удалить выбранные материалы?',
      'storage-confirm-dialog',
      'Удаление нельзя отменить.',
    );
    content.append(
      el(
        'p',
        '',
        `Материалов: ${assets.length}. Примерный объём: ${size(assets.reduce((total, asset) => total + asset.bytes, 0))}.`,
      ),
    );
    const names = el('ul', 'storage-confirm-list');
    for (const asset of assets) names.append(el('li', '', asset.description));
    content.append(names);
    const message = el('p', 'storage-error');
    message.setAttribute('role', 'alert');
    content.append(message);
    let running = false;
    const confirm = control(
      'Удалить материалы',
      () => {
        if (running) return;
        running = true;
        confirm.disabled = true;
        child.setAttribute('aria-busy', 'true');
        void removeUnusedAssets(assets.map((asset) => asset.id))
          .then(async (count) => {
            await load();
            if (disposed) return;
            const remaining = new Set(info?.assets.map((asset) => asset.id));
            const removed = assets.filter((asset) => !remaining.has(asset.id));
            status.textContent = `Удалено материалов: ${count}.${removed.length === count && count ? ` Освобождено примерно ${size(removed.reduce((total, asset) => total + asset.bytes, 0))}.` : ''}${count < assets.length ? ' Используемые материалы сохранены.' : ''}`;
            child.close();
          })
          .catch((e) => {
            message.textContent = (e as Error).message;
          })
          .finally(() => {
            running = false;
            confirm.disabled = false;
            child.removeAttribute('aria-busy');
          });
      },
      'af-btn af-btn--secondary project-danger-control',
    );
    const footer = el('div', 'af-dialog__actions library-dialog-actions project-dialog-actions');
    footer.append(
      control(
        'Отмена',
        () => {
          if (!running) child.close();
        },
        'af-btn af-btn--ghost project-neutral',
      ),
      confirm,
    );
    child.append(footer);
    child.addEventListener('cancel', (event) => {
      if (running) event.preventDefault();
    });
    track(child, () => (remove.disabled ? done : remove));
  }

  search.addEventListener('input', render);
  sort.addEventListener('change', render);
  document.body.append(dialog);
  dialog.addEventListener(
    'close',
    () => {
      disposed = true;
      overviewMedia.removeEventListener('change', resizeOverview);
      generation++;
      observer.disconnect();
      visible.clear();
      for (const child of children) child.close();
    },
    { once: true },
  );
  showDialog(dialog, returnFocus);
  void load();
  return dialog;
}
