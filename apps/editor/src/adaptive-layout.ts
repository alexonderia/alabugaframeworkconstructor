import type { AFDocument, Section } from '@alabuga/framework/schema';
import {
  templateInfo,
  editTemplateInfo,
  type AdaptiveFrame,
  type AdaptiveRect,
} from './template-metadata';
import { positionFromRect } from './snap-geometry';

export type AdaptiveDevice = 'tablet' | 'mobile';

export function adaptiveDevice(box: HTMLElement): AdaptiveDevice | undefined {
  const root = box.closest<HTMLElement>('.af-document--page');
  if (!root) return;
  return root.clientWidth < 640 ? 'mobile' : root.clientWidth < 1024 ? 'tablet' : undefined;
}

export function adaptiveGrid(section: Section, device: AdaptiveDevice, width: number) {
  const tablet = Math.min(section.grid.columns, section.grid.responsive?.tabletColumns ?? 12);
  return {
    ...section.grid,
    columns:
      device === 'tablet' ? tablet : Math.min(tablet, section.grid.responsive?.mobileColumns ?? 4),
    frame: { width, height: 100000, left: 0, right: 0, top: 0, bottom: 0 },
  };
}

export function captureAdaptive(panel: HTMLElement): AdaptiveFrame {
  const bounds = panel.getBoundingClientRect();
  const scale = bounds.width / panel.clientWidth || 1;
  const widgets: AdaptiveFrame['widgets'] = {};
  for (const box of panel.querySelectorAll<HTMLElement>(':scope > [data-widget-id]')) {
    const rect = box.getBoundingClientRect();
    widgets[box.dataset.widgetId!] = {
      x: Math.max(0, (rect.left - bounds.left) / scale),
      y: Math.max(0, (rect.top - bounds.top) / scale),
      width: Math.max(16, rect.width / scale),
      height: Math.max(16, rect.height / scale),
    };
  }
  return { width: panel.clientWidth, height: Math.max(1, panel.clientHeight), widgets };
}

export function saveAdaptive(
  document: AFDocument,
  sectionId: string,
  device: AdaptiveDevice,
  frame: AdaptiveFrame,
  id: string,
  rect: AdaptiveRect,
) {
  const layouts = (editTemplateInfo(document).adaptiveLayouts ??= {});
  const section = (layouts[sectionId] ??= {});
  section[device] = {
    ...structuredClone(frame),
    widgets: { ...structuredClone(frame.widgets), [id]: { ...rect } },
  };
}

export function adaptivePosition(
  section: Section,
  device: AdaptiveDevice,
  frame: AdaptiveFrame,
  id: string,
) {
  return positionFromRect(
    frame.widgets[id],
    adaptiveGrid(section, device, frame.width),
    frame.width,
    true,
  );
}

// IDs are quoted CSS strings, never executable selectors or markup.
const quoted = (value: string) =>
  '"' +
  value.replace(/[\0-\x1f\x7f"\\<>]/g, (c) => '\\' + c.charCodeAt(0).toString(16) + ' ') +
  '"';
export function adaptiveFrameCSS(
  section: Section,
  device: AdaptiveDevice,
  frame: AdaptiveFrame,
  scope = '',
) {
  const selector = `${scope} [data-section-id=${quoted(section.id)}]`.trim();
  const panel = selector + ' > .af-panel';
  let bottom = Math.max(frame.height, ...Object.values(frame.widgets).map((r) => r.y + r.height));
  const rules: string[] = [];
  for (const widget of section.widgets) {
    const rect = frame.widgets[widget.id] ?? {
      x: 0,
      y: bottom + section.grid.gap,
      width: frame.width,
      height: Math.max(64, widget.position.height * section.grid.rowHeight),
    };
    bottom = Math.max(bottom, rect.y + rect.height);
    rules.push(
      `${panel} > [data-widget-id=${quoted(widget.id)}]{--constructor-adaptive-item:1;position:absolute!important;grid-area:auto!important;left:${(rect.x / frame.width) * 100}%!important;top:${rect.y}px!important;width:${(rect.width / frame.width) * 100}%!important;height:${rect.height}px!important;min-width:0!important;min-height:0!important;max-width:none!important;align-self:start;margin:0!important}`,
    );
  }
  rules.unshift(
    `${panel}{position:relative;min-height:${bottom}px!important;height:${bottom}px!important;--constructor-adaptive-device:${device};}`,
  );
  return `@container af-page-viewport (${device === 'tablet' ? 'min-width:640px) and (max-width:1023px' : 'max-width:639px'}){${rules.join('\n')}}`;
}

export function adaptiveLayoutCSS(document: AFDocument, scope = '') {
  if (document.kind !== 'page') return '';
  return document.pages
    .flatMap((section) =>
      (['tablet', 'mobile'] as const).map((device) => {
        const frame = templateInfo(document)?.adaptiveLayouts?.[section.id]?.[device];
        if (frame) return adaptiveFrameCSS(section, device, frame, scope);
        // Legacy grid sections have no Framework responsive layout of their own.
        if (section.grid.frame || section.appearance?.layout === 'flow') return '';
        const columns = adaptiveGrid(section, device, 0).columns;
        const selector = `${scope} [data-section-id=${quoted(section.id)}] > .af-panel`.trim();
        const rules = [
          `${selector}{display:grid;grid-template-columns:repeat(${columns},minmax(0,1fr))!important;grid-auto-rows:minmax(${section.grid.rowHeight}px,auto)!important;}`,
          ...section.widgets.map((widget) => {
            const percent =
              widget.responsive?.[device]?.width ??
              (device === 'tablet' && widget.position.width <= section.grid.columns / 2 ? 50 : 100);
            const span = Math.max(1, Math.min(columns, Math.round((columns * percent) / 100)));
            const height = widget.responsive?.[device]?.minHeight ?? 0;
            return `${selector} > [data-widget-id=${quoted(widget.id)}]{grid-column:span ${span}!important;grid-row:auto!important;width:auto;min-width:0;min-height:${height}px;height:auto!important;order:${widget[device === 'tablet' ? 'tabletOrder' : 'mobileOrder'] ?? 0};}`;
          }),
        ];
        return `@container af-page-viewport (${device === 'tablet' ? 'min-width:640px) and (max-width:1023px' : 'max-width:639px'}){${rules.join('\n')}}`;
      }),
    )
    .join('\n');
}
