import type { AFDocument, Widget } from '@alabuga/framework/schema';
import { sectionDisplayName } from './section-name';
import { templateInfo } from './template-metadata';

export interface LayerNode {
  order?: {
    kind: 'sections' | 'widgets' | 'content' | 'cards' | 'gallery' | 'list';
    parent: string;
    index: number;
    block?: number;
  };
  id: string;
  label: string;
  type: 'document' | 'section' | 'background' | 'text' | 'image' | 'table' | 'container' | 'button';
  section: number;
  widget?: string;
  selector?: string;
  description?: string;
  children: LayerNode[];
}

/** Identities follow document objects and semantic fields, never rendered labels. */
export function documentLayers(
  doc: AFDocument,
  name: (id: string) => string | undefined = () => undefined,
): LayerNode {
  const sections = doc.pages.map((page, section): LayerNode => {
    const widgets = page.widgets.map((widget, widgetIndex): LayerNode => {
      const field = (
        suffix: string,
        label: string,
        selector: string,
        description?: string,
      ): LayerNode => ({
        id: `field:${widget.id}:${suffix}`,
        label,
        type: 'text',
        section,
        widget: widget.id,
        selector,
        description,
        children: [],
      });
      const children: LayerNode[] = [];
      if (widget.type === 'text')
        widget.content.forEach((block, index) => {
          const count = children.length;
          const selector = `.af-prose > :nth-child(${index + 1})`;
          if (block.type === 'list') {
            children.push({
              id: `list:${widget.id}:${index}`,
              label: 'Список',
              type: 'container',
              section,
              widget: widget.id,
              children: block.items.map((text, item) =>
                field(
                  `list:${index}:${item}`,
                  `Текст — Пункт ${item + 1}`,
                  `${selector} li:nth-child(${item + 1}) .inline-editable`,
                  text,
                ),
              ),
            });
          } else if ('text' in block)
            children.push(
              field(
                `text:${index}`,
                `Текст — ${{ heading: 'Заголовок', paragraph: 'Описание', callout: 'Акцент', link: 'Ссылка' }[block.type]}`,
                `${selector} .inline-editable`,
                block.text,
              ),
            );
          if (children.length > count) {
            const child = children[children.length - 1];
            child.order = { kind: 'content', parent: widget.id, index };
            if (block.type === 'list')
              child.children.forEach((entry, item) => {
                entry.order = { kind: 'list', parent: widget.id, block: index, index: item };
              });
          }
        });
      if (widget.type === 'cards')
        widget.items.forEach((item, index) => {
          const selector = `.af-feature:nth-child(${index + 1})`;
          children.push({
            id: `card:${widget.id}:${index}`,
            label: `Карточка — ${item.title || index + 1}`,
            type: 'container',
            section,
            widget: widget.id,
            selector,
            children: [
              field(
                `card-title:${index}`,
                'Текст — Заголовок',
                `${selector} .af-feature__title .inline-editable`,
                item.title,
              ),
              field(
                `card-text:${index}`,
                'Текст — Описание',
                `${selector} .af-feature__text .inline-editable`,
                item.text,
              ),
            ],
          });
        });
      if (widget.type === 'gallery')
        widget.items.forEach((item, index) =>
          children.push({
            id: `image:${widget.id}:${index}`,
            label: `Изображение ${index + 1}`,
            type: 'image',
            section,
            widget: widget.id,
            selector: `.af-gallery figure:nth-child(${index + 1})`,
            children: item.caption
              ? [
                  field(
                    `caption:${index}`,
                    'Текст — Подпись',
                    `.af-gallery figure:nth-child(${index + 1}) figcaption .inline-editable`,
                    item.caption,
                  ),
                ]
              : [],
          }),
        );
      if (widget.type === 'metric')
        children.push(
          field('value', 'Текст — Значение', '.af-metric__value .inline-editable', widget.value),
          field('note', 'Текст — Подпись', '.af-caption .inline-editable', widget.note),
        );
      if (widget.type === 'quote')
        children.push(
          field('quote', 'Текст — Цитата', '.af-quote__text .inline-editable', widget.text),
          field('author', 'Текст — Автор', '.af-quote__author .inline-editable', widget.author),
        );
      if (widget.type === 'image' && widget.caption)
        children.push(
          field('caption', 'Текст — Подпись', '.af-caption .inline-editable', widget.caption),
        );
      if (widget.type === 'table') {
        const header = widget.headerRows ?? [
          ...(widget.headerGroups ? [widget.headerGroups] : []),
          widget.columns,
          ...(widget.units ? [widget.units.map((label) => ({ label }))] : []),
        ];
        children.push({
          id: `header:${widget.id}`,
          label: 'Заголовки',
          type: 'container',
          section,
          widget: widget.id,
          children: header.flatMap((row, i) =>
            row.map((cell, j) =>
              field(
                `header:${i}:${j}`,
                `Заголовок ${i + 1}, ${j + 1}`,
                `[data-table-cell="header:${i}:${j}"] .inline-editable`,
                cell.label,
              ),
            ),
          ),
        });
        const covered = new Set<string>();
        for (const span of widget.merges ?? [])
          for (let r = span.row; r < span.row + span.rowSpan; r++)
            for (let c = span.column; c < span.column + span.colSpan; c++)
              if (r !== span.row || c !== span.column) covered.add(`${r}:${c}`);
        widget.rows
          .slice(0, widget.merges?.length ? widget.rows.length : widget.pageSize)
          .forEach((row, i) => {
            const cells = widget.columns.flatMap((col, j) =>
              covered.has(`${i}:${j}`)
                ? []
                : [
                    field(
                      `cell:${i}:${col.key}`,
                      `Ячейка ${i + 1}, ${j + 1}`,
                      `[data-table-cell="body:${i}:${j}"] .inline-editable`,
                      String(row[col.key] ?? ''),
                    ),
                  ],
            );
            if (cells.length)
              children.push({
                id: `row:${widget.id}:${i}`,
                label: `Строка ${i + 1}`,
                type: 'container',
                section,
                widget: widget.id,
                children: cells,
              });
          });
      }
      if (widget.type === 'cards' || widget.type === 'gallery')
        children.forEach((child, index) => {
          child.order = {
            kind: widget.type === 'cards' ? 'cards' : 'gallery',
            parent: widget.id,
            index,
          };
        });
      const titles: Record<Widget['type'], string> = {
        text: 'Текст',
        image: 'Изображение',
        cards: 'Карточки',
        gallery: 'Галерея',
        button: 'Кнопка',
        metric: 'Показатель',
        quote: 'Цитата',
        table: 'Таблица',
        calendar: 'Календарь',
      };
      const single =
        widget.type === 'text' &&
        !widget.title &&
        children.length === 1 &&
        !children[0].children.length;
      return {
        id: `widget:${widget.id}`,
        order: { kind: 'widgets', parent: page.id, index: widgetIndex },
        label:
          widget.title && widget.title !== titles[widget.type]
            ? `${titles[widget.type]} — ${widget.title}`
            : single
              ? children[0].label
              : widget.type === 'button'
                ? `Кнопка — ${widget.label}`
                : titles[widget.type],
        type: ['cards', 'gallery', 'metric', 'quote'].includes(widget.type)
          ? 'container'
          : widget.type === 'image'
            ? 'image'
            : widget.type === 'table'
              ? 'table'
              : widget.type === 'button'
                ? 'button'
                : 'text',
        section,
        widget: widget.id,
        description: single ? children[0].description : undefined,
        selector: single
          ? children[0].selector
          : widget.type === 'button'
            ? '[data-action-id] .inline-editable'
            : undefined,
        children: single ? [] : children,
      };
    });
    return {
      id: `section:${page.id}`,
      order: { kind: 'sections', parent: 'document', index: section },
      label: `${doc.kind === 'presentation' ? 'Слайд' : 'Секция'} — ${name(page.id) || sectionDisplayName(page, doc.kind, section)}`,
      description: name(page.id) || sectionDisplayName(page, doc.kind, section),
      type: 'section',
      section,
      children: [
        ...widgets,
        {
          id: `background:${page.id}`,
          label: doc.kind === 'presentation' ? 'Фон слайда' : 'Фон секции',
          type: 'background',
          section,
          children: [],
        },
      ],
    };
  });
  const root: LayerNode = {
    id: 'document',
    label: `${doc.kind === 'page' ? 'Страница' : 'Презентация'} — ${doc.title}`,
    type: 'document',
    section: 0,
    children: sections,
  };
  const names = templateInfo(doc)?.layerNames;
  const label = (node: LayerNode) => {
    if (names?.[node.id]) node.label = names[node.id];
    node.children.forEach(label);
  };
  label(root);
  return root;
}

export function filterLayers(nodes: LayerNode[], query: string): LayerNode[] {
  const text = query.trim().toLocaleLowerCase('ru');
  if (!text) return nodes;
  return nodes.flatMap((node) => {
    if (`${node.label} ${node.description ?? ''}`.toLocaleLowerCase('ru').includes(text))
      return [node];
    const children = filterLayers(node.children, text);
    return children.length ? [{ ...node, children }] : [];
  });
}
