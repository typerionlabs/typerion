/*
 * Types.
 */

type ScrollPosition = {readonly element: Element; readonly top: number; readonly left: number};
type FocusScope = {
  readonly targets: Set<HTMLElement>;
  readonly dispose: () => void;
};

/*
 * Constants.
 */

const scopes = new WeakMap<Document, FocusScope>();

/**
 * Keeps Tab at visible code or reveals the nearest edge of a page-long block.
 * @sideEffect Shares document keyboard and focus listeners until the last code block unmounts.
 */
export function trackCodeFocus(element: HTMLElement | null): (() => void) | undefined {
  if (element === null) {
    return undefined;
  }
  const document = element.ownerDocument;
  const scope = scopes.get(document) ?? createFocusScope(document);
  scopes.set(document, scope);
  scope.targets.add(element);
  return () => {
    scope.targets.delete(element);
    if (scope.targets.size === 0) {
      scope.dispose();
      scopes.delete(document);
    }
  };
}

/*
 * Helpers.
 */

/** @sideEffect Attaches the document's shared code-focus listeners. */
function createFocusScope(document: Document): FocusScope {
  const targets = new Set<HTMLElement>();
  const entry: {positions: readonly ScrollPosition[]} = {positions: []};
  const pending = {frame: 0};
  const cancelRestore = (): void => cancelAnimationFrame(pending.frame);
  const remember = (event: KeyboardEvent): void => {
    cancelRestore();
    entry.positions = [];
    if (event.key !== 'Tab' || event.ctrlKey || event.metaKey) {
      return;
    }
    const start = event.target instanceof Element ? event.target : document.documentElement;
    entry.positions = readAncestors(start).map(element => ({
      element,
      top: element.scrollTop,
      left: element.scrollLeft
    }));
  };
  const restore = (event: FocusEvent): void => {
    if (
      entry.positions.length === 0 ||
      !(event.target instanceof HTMLElement) ||
      !targets.has(event.target)
    ) {
      return;
    }
    const target = event.target;
    const positions = entry.positions;
    const hasVisibleEdge = checkWasVisible(target, positions);
    const restorePosition = (): void => {
      if (document.activeElement !== target) {
        return;
      }
      for (const position of positions) {
        position.element.scrollTop = position.top;
        position.element.scrollLeft = position.left;
      }
      if (!hasVisibleEdge) {
        target.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'instant'});
      }
    };
    restorePosition();
    // WebKit can scroll the newly focused block after `focusin`.
    pending.frame = requestAnimationFrame(restorePosition);
    entry.positions = [];
  };
  const forget = (): void => {
    entry.positions = [];
  };
  const forgetPointer = (): void => {
    cancelRestore();
    forget();
  };
  document.addEventListener('keydown', remember, true);
  document.addEventListener('focusin', restore);
  document.addEventListener('keyup', forget, true);
  document.addEventListener('pointerdown', forgetPointer, true);
  return {
    targets,
    dispose: () => {
      cancelRestore();
      document.removeEventListener('keydown', remember, true);
      document.removeEventListener('focusin', restore);
      document.removeEventListener('keyup', forget, true);
      document.removeEventListener('pointerdown', forgetPointer, true);
    }
  };
}

function readAncestors(element: Element): readonly Element[] {
  return element.parentElement === null ? [element] : [element, ...readAncestors(element.parentElement)];
}

/** Reconstructs the target's visibility at the position before Tab. */
function checkWasVisible(target: HTMLElement, positions: readonly ScrollPosition[]): boolean {
  const document = target.ownerDocument;
  const box = target.getBoundingClientRect();
  const original = {top: box.top};
  for (const {element, top} of positions) {
    if (!element.contains(target)) {
      continue;
    }
    original.top += element.scrollTop - top;
    if (element === document.documentElement) {
      continue;
    }
    const bounds = element.getBoundingClientRect();
    if (
      element.scrollHeight > element.clientHeight &&
      getComputedStyle(element).overflowY !== 'visible' &&
      (original.top >= bounds.top + element.clientHeight || original.top + box.height <= bounds.top)
    ) {
      return false;
    }
  }
  return original.top < document.documentElement.clientHeight && original.top + box.height > 0;
}
