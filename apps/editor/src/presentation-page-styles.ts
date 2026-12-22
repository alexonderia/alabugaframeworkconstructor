import type { AFDocument } from '@alabuga/framework/schema';

/** Reuse the renderer's slide artwork for the same compositions on a web page. */
function pageRules(rules: CSSRuleList): string {
  return Array.from(rules)
    .map((rule) => {
      if (rule instanceof CSSStyleRule)
        return rule.selectorText.includes('.af-slide') && rule.selectorText.includes('ds-')
          ? rule.cssText.replaceAll('.af-slide', '.af-page')
          : '';
      if (rule instanceof CSSImportRule) {
        try {
          return rule.styleSheet ? pageRules(rule.styleSheet.cssRules) : '';
        } catch {
          return '';
        }
      }
      if (
        rule instanceof CSSGroupingRule &&
        !(rule instanceof CSSMediaRule && rule.conditionText.includes('print'))
      )
        return pageRules(rule.cssRules);
      return '';
    })
    .join('\n');
}

function desktopRules(css: string) {
  return css.trim() ? `@container af-page-viewport (min-width:1024px){${css}}` : '';
}

export function standalonePresentationPages(css: string) {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  return desktopRules(pageRules(sheet.cssRules));
}

export function installPresentationPages(owner: Document) {
  if (owner.querySelector('[data-presentation-page-styles]')) return;
  const css = Array.from(owner.styleSheets)
    .map((sheet) => {
      try {
        return pageRules(sheet.cssRules);
      } catch {
        return '';
      }
    })
    .join('\n');
  if (!css.trim()) return;
  const style = owner.createElement('style');
  style.dataset.presentationPageStyles = '';
  style.textContent = desktopRules(css);
  owner.head.append(style);
}

export function presentationPageVariables(document: AFDocument) {
  if (document.kind !== 'page') return '';
  return document.pages
    .filter((s) => s.composition?.startsWith('ds-'))
    .map((s) => {
      const frame = s.grid.frame;
      return `[data-section-id="${s.id}"]{--af-template-scale:${((frame?.width ?? 1920) - (frame?.left ?? 100) - (frame?.right ?? 100)) / 1720};--af-template-left:${frame?.left ?? 100}px;--af-template-top:${frame?.top ?? 176}px;}`;
    })
    .join('\n');
}

/** Authored slide type scales with the actual page width, including previews. */
export function fitPresentationPages(root: HTMLElement) {
  const known = new WeakSet<Element>();
  const resize = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const section = target.closest<HTMLElement>('.af-page')!;
      const panel = section.querySelector<HTMLElement>(':scope > .af-panel');
      if (panel) section.style.setProperty('--af-template-scale', String(panel.clientWidth / 1720));
    }
  });
  const scan = () => {
    for (const section of root.querySelectorAll('.af-page[data-composition^="ds-"]')) {
      if (known.has(section)) continue;
      known.add(section);
      resize.observe(section);
      const panel = section.querySelector(':scope > .af-panel');
      if (panel) resize.observe(panel);
    }
  };
  const mutations = new MutationObserver(scan);
  mutations.observe(root, { childList: true, subtree: true });
  scan();
  return () => {
    resize.disconnect();
    mutations.disconnect();
  };
}

// Runs beside the established standalone renderer, also for file:// exports.
export const presentationPageRuntime = `(()=>{const known=new WeakSet;const resize=new ResizeObserver(entries=>{for(const {target} of entries){const section=target.closest('.af-page'),panel=section.querySelector(':scope > .af-panel');if(panel)section.style.setProperty('--af-template-scale',String(panel.clientWidth/1720))}});const scan=()=>{for(const section of document.querySelectorAll('.af-page[data-composition^="ds-"]')){if(known.has(section))continue;known.add(section);resize.observe(section);const panel=section.querySelector(':scope > .af-panel');if(panel)resize.observe(panel)}};new MutationObserver(scan).observe(document,{childList:true,subtree:true});scan()})();`;
