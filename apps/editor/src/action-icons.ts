import { el } from '@alabuga/framework/dom';
export type ActionIcon =
  | 'components'
  | 'library'
  | 'cursor'
  | 'add'
  | 'more'
  | 'search'
  | 'page'
  | 'section'
  | 'text'
  | 'image'
  | 'container'
  | 'table'
  | 'button'
  | 'close'
  | 'copy'
  | 'delete'
  | 'settings'
  | 'fit'
  | 'pending'
  | 'checklist'
  | 'upload'
  | 'rename'
  | 'up'
  | 'down'
  | 'info'
  | 'chevron'
  | 'eye'
  | 'eye-off'
  | 'columns'
  | 'rows'
  | 'row-add'
  | 'column-add'
  | 'swap'
  | 'calendar'
  | 'desktop'
  | 'tablet'
  | 'mobile'
  | 'presentation'
  | 'database'
  | 'help'
  | 'download'
  | 'shield'
  | 'spark'
  | 'grip'
  | 'reset'
  | 'left'
  | 'right'
  | 'check'
  | 'circle-check'
  | 'warning'
  | 'align-left'
  | 'align-center'
  | 'align-right'
  | 'align-justify';
// Content actions share the same compact icon geometry as canvas actions.
/** Application actions use the public Framework button icon slot. */
export function actionIcon(name: ActionIcon) {
  if (name === 'close') {
    const icon = el('span', 'af-btn__icon af-icon af-icon--close');
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }
  const paths = {
    left: ['M15 6l-6 6 6 6'],
    right: ['M9 6l6 6-6 6'],
    check: ['M5 12l4 4L19 6'],
    'circle-check': ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', 'M8 12l3 3 5-6'],
    warning: [
      'M10.4 4.5L3 18a2 2 0 0 0 1.8 3h14.4a2 2 0 0 0 1.8-3L13.6 4.5a1.8 1.8 0 0 0-3.2 0',
      'M12 10v4m0 3h.01',
    ],
    components: [
      'M7 2l4 4-4 4-4-4z',
      'M17 2l4 4-4 4-4-4z',
      'M7 12l4 4-4 4-4-4z',
      'M17 12l4 4-4 4-4-4z',
    ],
    library: ['M3 7l9-5 9 5-9 5z', 'M3 12l9 5 9-5', 'M3 17l9 5 9-5'],
    cursor: ['M4 3l16 8-8 2-3 8z'],
    more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
    search: ['M20 20l-5-5', 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0'],
    page: ['M14 2H5v20h14V7z', 'M14 2v5h5'],
    section: ['M3 4h18v16H3z', 'M3 9h18', 'M8 4v5'],
    text: ['M4 4h16', 'M12 4v16', 'M8 20h8'],
    image: ['M3 3h18v18H3z', 'M3 17l6-6 4 4 3-3 5 5', 'M16 7h.01'],
    container: ['M3 8V3h5', 'M16 3h5v5', 'M21 16v5h-5', 'M8 21H3v-5', 'M8 8h8v8H8z'],
    table: ['M3 4h18v16H3z', 'M3 9h18', 'M3 15h18', 'M9 9v11', 'M15 9v11'],
    button: ['M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2', 'M9 12h6'],
    'eye-off': [
      'M3 3l18 18',
      'M10.5 5.1C17 4 22 12 22 12a20 20 0 0 1-4 4.5',
      'M6.5 6.5A21 21 0 0 0 2 12s3.5 7 10 7a11 11 0 0 0 5.5-1.5',
      'M10 10a3 3 0 0 0 4 4',
    ],
    eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
    columns: ['M3 3h7v18H3z', 'M14 3h7v18h-7z', 'M3 12h7', 'M14 12h7'],
    rows: ['M3 5h18', 'M3 12h18', 'M3 19h18'],
    'row-add': ['M3 3h18v10H3z', 'M3 8h18', 'M12 16v6', 'M9 19h6'],
    'column-add': ['M3 3h10v18H3z', 'M8 3v18', 'M16 12h6', 'M19 9v6'],
    swap: ['M3 7h17', 'M16 3l4 4-4 4', 'M21 17H4', 'M8 13l-4 4 4 4'],
    calendar: ['M3 5h18v16H3z', 'M7 3v4', 'M17 3v4', 'M3 10h18', 'M7 14h2', 'M15 17h2'],
    desktop: ['M3 4h18v13H3z', 'M8 21h8', 'M12 17v4', 'M8 10h8'],
    tablet: ['M6 2h12v20H6z', 'M11 18h2'],
    mobile: ['M8 2h8v20H8z', 'M11 18h2'],
    presentation: [
      'M4 3h16a1 1 0 0 1 1 1v12H3V4a1 1 0 0 1 1-1',
      'M12 16v5',
      'M8 21h8',
      'M7 7h10',
      'M7 11h6',
    ],
    database: [
      'M21 5c0 2-4 3-9 3S3 7 3 5s4-3 9-3 9 1 9 3',
      'M3 5v14c0 2 4 3 9 3s9-1 9-3V5',
      'M3 12c0 2 4 3 9 3s9-1 9-3',
    ],
    help: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', 'M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4', 'M12 17h.01'],
    download: ['M12 3v13', 'M7 11l5 5 5-5', 'M4 17v4h16v-4'],
    shield: ['M12 2l8 3v6c0 6-8 11-8 11S4 17 4 11V5z', 'M8 11l3 3 5-6'],
    spark: ['M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z'],
    grip: ['M8 4h.01M16 4h.01M8 12h.01M16 12h.01M8 20h.01M16 20h.01'],
    add: ['M12 5v14', 'M5 12h14'],
    reset: ['M3 10a9 9 0 1 1 2 8', 'M3 3v7h7'],
    'align-left': ['M4 5h16', 'M4 9h11', 'M4 13h16', 'M4 17h11', 'M4 21h16'],
    'align-center': ['M4 5h16', 'M7 9h10', 'M4 13h16', 'M7 17h10', 'M4 21h16'],
    'align-right': ['M4 5h16', 'M9 9h11', 'M4 13h16', 'M9 17h11', 'M4 21h16'],
    'align-justify': ['M4 5h16', 'M4 9h16', 'M4 13h16', 'M4 17h16', 'M4 21h16'],
    info: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', 'M12 11v6', 'M12 7v.5'],
    chevron: ['M6 9l6 6 6-6'],
    fit: ['M8 3H3v5', 'M16 3h5v5', 'M3 16v5h5', 'M21 16v5h-5', 'M8 8h8v8H8z'],
    pending: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', 'M12 7v5l3 2'],
    checklist: [
      'M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3',
      'M9 3h6v4H9z',
      'M7 12l1 1 2-2',
      'M13 12h4',
      'M7 17l1 1 2-2',
      'M13 17h4',
    ],
    copy: ['M9 9h11v12H9z', 'M5 16H3V3h12v2'],
    delete: ['M3 6h18', 'M8 6V3h8v3', 'M5 6l1 15h12l1-15', 'M10 10v7', 'M14 10v7'],
    settings: [
      'M10 3h4l.6 2.5 2 .9 2.2-1.2 2 3.5-1.8 1.8v2.9l1.8 1.8-2 3.5-2.2-1.2-2 .9L14 21h-4l-.6-2.6-2-.9-2.2 1.2-2-3.5L5 13.4v-2.9L3.2 8.7l2-3.5 2.2 1.2 2-.9z',
      'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    ],
    upload: ['M12 16V3', 'M7 8l5-5 5 5', 'M4 16v5h16v-5'],
    rename: ['M14 5l5 5', 'M4 20l5-1L21 7l-5-5L4 14z'],
    up: ['M12 20V4', 'M5 11l7-7 7 7'],
    down: ['M12 4v16', 'M5 13l7 7 7-7'],
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'af-btn__icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of paths[name]) {
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
