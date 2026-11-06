/*
 * Styles a package adds to the page, carried into every view. A package's code runs in the runtime's
 * realm, so a library that styles what it draws writes its CSS into the runtime's own document: a
 * `<style>` it fills, a `<link>` it adds, rules it inserts through the CSSOM, or a constructed sheet it
 * adopts. The runtime's frame is hidden, so none of that reached the view the library drew into, and a
 * styled library drew unstyled. The runtime's document has no styles of its own, so every sheet in it
 * is a package's, and the mirror copies them all into each view, ahead of the cell's shell CSS so an
 * author can still override them.
 */

/*
 * Types.
 */

export type StyleMirror = {
  /** Keeps `viewDocument` in step with the packages' styles from now on. Call after each mount. */
  readonly attach: (viewDocument: Document) => void;
  readonly detach: (viewDocument: Document) => void;
};

type PackageStyles = {
  readonly cssText: string;
  readonly linkHrefs: readonly string[];
};

/*
 * Constants.
 */

const MIRROR_ATTRIBUTE = 'data-package-styles';

const STYLE_NODE_NAMES: ReadonlySet<string> = new Set(['STYLE', 'LINK']);

const STYLE_NODES_SELECTOR = 'style, link';

/**
 * Watches `source` for styles and copies them into every attached view whenever they change, once per
 * turn of the event loop however many changes a package makes at once. Only a change to a `<style>` or
 * a `<link>` copies, so a package that redraws the page's other nodes costs the views nothing.
 * @sideEffect Observes `source`, and wraps its window's stylesheet methods to hear CSSOM changes.
 */
export function createStyleMirror(source: Document): StyleMirror {
  const targets = new Set<Document>();
  // `let` for the one flag that batches a turn's changes into one copy.
  let isScheduled = false;

  const sync = (): void => {
    isScheduled = false;
    const styles = collectPackageStyles(source);
    for (const target of targets) {
      // A view whose frame has left the page has no window, and nothing to style.
      if (target.defaultView === null) {
        targets.delete(target);
        continue;
      }
      applyPackageStyles(target, styles);
    }
  };
  const schedule = (): void => {
    if (isScheduled) {
      return;
    }
    isScheduled = true;
    queueMicrotask(sync);
  };

  const observer = new MutationObserver(records => {
    if (records.some(checkIsStyleChange)) {
      schedule();
    }
  });
  observer.observe(source.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['href', 'media', 'disabled']
  });
  const sourceWindow = source.defaultView;
  if (sourceWindow !== null) {
    watchStyleSheetMethods(sourceWindow, schedule);
  }

  return {
    attach: viewDocument => {
      targets.add(viewDocument);
      applyPackageStyles(viewDocument, collectPackageStyles(source));
    },
    detach: viewDocument => {
      targets.delete(viewDocument);
    }
  };
}

/*
 * Helpers.
 */

/**
 * A `<link>` goes by its address, since its sheet exists only once it loads, and one from another
 * origin hides its rules.
 */
function collectPackageStyles(source: Document): PackageStyles {
  const linkHrefs = [...source.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"][href]')].map(
    link => link.href
  );
  const sheets = [...source.styleSheets].filter(sheet => sheet.ownerNode?.nodeName !== 'LINK');
  const rules = [...sheets, ...source.adoptedStyleSheets].flatMap(sheet => readRules(sheet) ?? []);
  return {cssText: rules.join('\n'), linkHrefs};
}

/** A node added, removed or changed that is, holds or sits in a `<style>` or a `<link>`. */
function checkIsStyleChange(record: MutationRecord): boolean {
  if (record.type === 'characterData') {
    return record.target.parentNode?.nodeName === 'STYLE';
  }
  if (STYLE_NODE_NAMES.has(record.target.nodeName)) {
    return true;
  }
  return [...record.addedNodes, ...record.removedNodes].some(checkHoldsStyleNode);
}

function checkHoldsStyleNode(node: Node): boolean {
  if (STYLE_NODE_NAMES.has(node.nodeName)) {
    return true;
  }
  const element = node as Partial<Element>;
  return typeof element.querySelector === 'function' && element.querySelector(STYLE_NODES_SELECTOR) !== null;
}

/** A sheet's rules as text, or `undefined` for a sheet from another origin, whose rules can't be read. */
function readRules(sheet: CSSStyleSheet): string | undefined {
  try {
    return [...sheet.cssRules].map(rule => rule.cssText).join('\n');
  } catch {
    return undefined;
  }
}

/**
 * Puts the packages' styles first in the view's head: a `<link>` for each linked sheet, then one
 * `<style>` with every readable rule. A link the view already holds stays where it is, so its sheet
 * isn't fetched and applied again, and a style whose text is the same isn't rewritten.
 * @sideEffect Writes `target`'s head.
 */
function applyPackageStyles(target: Document, styles: PackageStyles): void {
  const held = keepHeldLinks(target.head, new Set(styles.linkHrefs));
  const existingStyle = target.head.querySelector<HTMLStyleElement>(`style[${MIRROR_ATTRIBUTE}]`);
  if (styles.cssText === '' && styles.linkHrefs.length === 0) {
    existingStyle?.remove();
    return;
  }
  const style = existingStyle ?? createMirrored(target, 'style');
  if (style.textContent !== styles.cssText) {
    style.textContent = styles.cssText;
  }
  const links = styles.linkHrefs.map(href => held.get(href) ?? createLink(target, href));
  placeInOrder(target.head, [...links, style]);
}

/**
 * The view's mirrored links the packages still hold, by address, once each, with the rest removed.
 * @sideEffect Removes links from `head`.
 */
function keepHeldLinks(
  head: HTMLHeadElement,
  wanted: ReadonlySet<string>
): ReadonlyMap<string, HTMLLinkElement> {
  const held = new Map<string, HTMLLinkElement>();
  for (const link of head.querySelectorAll<HTMLLinkElement>(`link[${MIRROR_ATTRIBUTE}]`)) {
    if (wanted.has(link.href) && !held.has(link.href)) {
      held.set(link.href, link);
    } else {
      link.remove();
    }
  }
  return held;
}

/**
 * Puts `nodes` first in `head`, in order, moving only a node out of its place.
 * @sideEffect Writes `head`.
 */
function placeInOrder(head: HTMLHeadElement, nodes: readonly Node[]): void {
  for (const [index, node] of nodes.entries()) {
    const place = index === 0 ? head.firstChild : (nodes[index - 1]?.nextSibling ?? null);
    if (node !== place) {
      head.insertBefore(node, place);
    }
  }
}

function createLink(target: Document, href: string): HTMLLinkElement {
  const link = createMirrored(target, 'link');
  link.rel = 'stylesheet';
  link.href = href;
  return link;
}

function createMirrored<Name extends 'style' | 'link'>(
  target: Document,
  name: Name
): HTMLElementTagNameMap[Name] {
  const element = target.createElement(name);
  element.setAttribute(MIRROR_ATTRIBUTE, '');
  return element;
}

/**
 * Calls `onChange` after any CSSOM change to a stylesheet in this window, and after a document adopts
 * sheets, neither of which a mutation observer sees.
 * @sideEffect Replaces methods on the window's `CSSStyleSheet` and `Document` prototypes.
 */
function watchStyleSheetMethods(sourceWindow: Window & typeof globalThis, onChange: () => void): void {
  const sheetPrototype = sourceWindow.CSSStyleSheet.prototype;
  for (const method of [
    'insertRule',
    'deleteRule',
    'replace',
    'replaceSync',
    'addRule',
    'removeRule'
  ] as const) {
    const original = sheetPrototype[method] as ((...args: unknown[]) => unknown) | undefined;
    if (typeof original !== 'function') {
      continue;
    }
    Object.defineProperty(sheetPrototype, method, {
      configurable: true,
      writable: true,
      value: function (this: CSSStyleSheet, ...args: unknown[]) {
        const result = original.apply(this, args);
        onChange();
        return result;
      }
    });
  }
  const adopted = Object.getOwnPropertyDescriptor(sourceWindow.Document.prototype, 'adoptedStyleSheets');
  if (adopted?.set !== undefined && adopted.get !== undefined) {
    Object.defineProperty(sourceWindow.Document.prototype, 'adoptedStyleSheets', {
      configurable: true,
      get(this: Document) {
        return adopted.get?.call(this);
      },
      set(this: Document, sheets: CSSStyleSheet[]) {
        adopted.set?.call(this, sheets);
        onChange();
      }
    });
  }
}
