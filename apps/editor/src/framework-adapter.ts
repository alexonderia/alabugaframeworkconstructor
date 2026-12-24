import {
  renderDocument as render,
  type DocumentController,
  type AFDocument,
} from '@alabuga/framework';
import { assetsBaseUrl } from './framework-assets';
export { assetsBaseUrl, embedLocalImage } from './framework-assets';
import { fitSlide as fit, type FitSlideOptions } from '@alabuga/framework/slide-fit';
import { validateDocument } from '@alabuga/framework/schema';
import { documentContent } from './document-content';
import { frameworkDocument, type EditorDocument } from './template-metadata';
import { sectionThemeCSS } from './section-theme';
import { adaptiveLayoutCSS } from './adaptive-layout';
import {
  installPresentationPages,
  presentationPageVariables,
  fitPresentationPages,
} from './presentation-page-styles';
export type { DocumentController, AFDocument };
export const frameworkDom = Object.freeze({
  panel: '.af-panel',
  activeSlide: '.af-slide--active',
  widgets: '[data-widget-id]',
  sections: '[data-section-id]',
  content: '.af-widget__content',
  overflow: '.af-widget__content,.af-table-scroll',
  heading: ':scope > .af-heading,:scope > .af-slide__title',
  label: '.af-label',
  copy: '.af-title,.af-prose p,.af-metric__value',
  sectionById: (id: string) => '[data-section-id="' + CSS.escape(id) + '"]',
  widgetById: (id: string) => '[data-widget-id="' + CSS.escape(id) + '"]',
  sectionBackground: (id: string) => frameworkDom.sectionById(id) + ' > .af-section-background',
  editableWidget: (id: string) => frameworkDom.widgetById(id) + ' [contenteditable]',
  title: '.af-widget__title',
  prose: '.af-prose',
  metric: '.af-metric__value',
  caption: '.af-caption',
  action: '[data-action-id]',
  quote: '.af-quote__text',
  author: '.af-quote__author',
  card: '.af-feature',
  cardTitle: '.af-feature__title',
  cardText: '.af-feature__text',
  galleryCaption: 'figcaption',
  tableRows: 'tbody tr',
});
function readDocument(input: unknown) {
  const source =
    input && typeof input === 'object' && Object.hasOwn(input, 'templateInfo')
      ? frameworkDocument(input as EditorDocument)
      : input;
  const result = validateDocument(source);
  if (!result.success) throw new Error(result.issues.map((issue) => issue.message).join('; '));
  return {
    ...result.data,
    ...((input as EditorDocument)?.templateInfo
      ? { templateInfo: (input as EditorDocument).templateInfo }
      : {}),
  };
}
let themeHost = 0;
export const renderDocument: typeof render = (container, input, options = {}) => {
  const themeId = 'theme-' + ++themeHost;
  container.setAttribute('data-section-theme-host', themeId);
  let document = readDocument(input);
  installPresentationPages(container.ownerDocument);
  const controller = render(container, documentContent(document), {
    assetsBaseUrl: assetsBaseUrl(),
    ...options,
  });
  const disposePageSizing = fitPresentationPages(container);
  const applyTheme = () => {
    const previous = container.querySelector('[data-section-theme]');
    const scope = `[data-section-theme-host="${themeId}"]`;
    const css =
      sectionThemeCSS(document, scope) +
      '\n' +
      adaptiveLayoutCSS(document, scope) +
      '\n' +
      presentationPageVariables(document);
    if (previous?.textContent === css) return;
    previous?.remove();
    if (css) {
      const style = container.ownerDocument.createElement('style');
      style.dataset.sectionTheme = '';
      style.textContent = css;
      container.append(style);
    }
  };
  applyTheme();
  return {
    ...controller,
    destroy() {
      disposePageSizing();
      controller.destroy();
    },
    update(input) {
      const next = readDocument(input);
      controller.update(documentContent(next));
      document = next;
      applyTheme();
    },
    synchronize(input) {
      const next = readDocument(input);
      controller.synchronize(documentContent(next));
      document = next;
      applyTheme();
    },
    getDocument() {
      return structuredClone(document);
    },
  };
};
export const fitSlide: typeof fit = async (slide, options: FitSlideOptions = {}) => {
  const input = { ...slide, title: '' },
    resourceOptions = { assetsBaseUrl: assetsBaseUrl(), ...options };
  let result = await fit(input, resourceOptions);
  // A legacy composition layout may not map into an explicit frame. The
  // existing layout is still a valid candidate, subject to the same measurements.
  if (!result.success && slide.grid.frame && !options.keepLayout) {
    const preserved = await fit(input, { ...resourceOptions, keepLayout: true });
    if (preserved.success)
      result = {
        ...preserved,
        candidates: result.candidates + preserved.candidates,
        changes: [...preserved.changes, 'Сохранена компоновка слайда.'],
      };
  }
  return { ...result, slide: { ...result.slide, title: slide.title } };
};
