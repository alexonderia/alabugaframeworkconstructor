/** Framework flow layout reinserts existing widgets on resize. Preserve an active
 * text field only for a DOM move, never for a deliberate blur or replacement. */
export function preserveMovedFocus(canvas: HTMLElement, signal: AbortSignal) {
  let field: HTMLElement | undefined;
  let caret: { anchor: Node; anchorOffset: number; focus: Node; focusOffset: number } | undefined;
  const rememberCaret = () => {
    const selection = document.getSelection();
    if (
      field &&
      selection?.anchorNode &&
      selection.focusNode &&
      field.contains(selection.anchorNode) &&
      field.contains(selection.focusNode)
    )
      caret = {
        anchor: selection.anchorNode,
        anchorOffset: selection.anchorOffset,
        focus: selection.focusNode,
        focusOffset: selection.focusOffset,
      };
  };
  document.addEventListener(
    'focusin',
    (event) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        canvas.contains(target) &&
        target.matches('.inline-editable') &&
        target.isContentEditable
      ) {
        if (field !== target) caret = undefined;
        field = target;
        rememberCaret();
      } else {
        field = undefined;
        caret = undefined;
      }
    },
    { signal },
  );
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (field && event.target instanceof Node && !field.contains(event.target)) {
        field = undefined;
        caret = undefined;
      }
    },
    { signal, capture: true },
  );
  document.addEventListener('selectionchange', rememberCaret, { signal });
  canvas.addEventListener('focusout', rememberCaret, { signal, capture: true });
  const observer = new MutationObserver((records) => {
    if (
      !field ||
      !field.isConnected ||
      !field.isContentEditable ||
      document.activeElement !== document.body
    )
      return;
    const moved = (key: 'addedNodes' | 'removedNodes') =>
      records.some((record) =>
        [...record[key]].some((node) => node === field || node.contains(field!)),
      );
    if (!moved('removedNodes') || !moved('addedNodes')) return;
    const target = field;
    target.dataset.restoringCanvasFocus = 'true';
    target.focus({ preventScroll: true });
    delete target.dataset.restoringCanvasFocus;
    if (caret && target.contains(caret.anchor) && target.contains(caret.focus)) {
      const length = (node: Node) =>
        node.nodeType === Node.TEXT_NODE ? node.textContent!.length : node.childNodes.length;
      document
        .getSelection()
        ?.setBaseAndExtent(
          caret.anchor,
          Math.min(caret.anchorOffset, length(caret.anchor)),
          caret.focus,
          Math.min(caret.focusOffset, length(caret.focus)),
        );
    }
  });
  observer.observe(canvas, { childList: true, subtree: true });
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
}
