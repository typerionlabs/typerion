import {useLayoutEffect} from 'react';

/*
 * Hooks.
 */

/** @sideEffect Records this tab's visible cells for reload, then forgets them on navigation. */
export function useDraftCellsSnapshot(key: string | undefined): void {
  useLayoutEffect(() => {
    if (key === undefined) {
      return;
    }
    const record = (): void => {
      const cells = document.querySelector('[data-draft-cells]');
      if (cells === null) {
        return;
      }
      try {
        const recording = cells.cloneNode(true) as HTMLElement;
        const liveElements = [cells, ...cells.querySelectorAll('*')];
        const recordedElements = [recording, ...recording.querySelectorAll('*')];
        for (const [index, element] of liveElements.entries()) {
          if (!element.closest('.cm-editor')) {
            continue;
          }
          const recorded = recordedElements[index];
          if (recorded instanceof HTMLElement) {
            const style = getComputedStyle(element);
            // CodeMirror installs its layout rules at runtime, after this recording must paint.
            for (const property of [
              'display',
              'position',
              'visibility',
              'flex-direction',
              'align-items',
              'box-sizing',
              'text-align',
              'font-family',
              'font-size',
              'line-height',
              'white-space',
              'padding-top',
              'padding-right',
              'padding-bottom',
              'padding-left',
              'min-height',
              'height',
              'flex-shrink',
              'overflow-x',
              'overflow-y'
            ]) {
              recorded.style.setProperty(property, style.getPropertyValue(property));
            }
            if (element.classList.contains('cm-gutterElement')) {
              recorded.style.setProperty('min-width', style.minWidth);
            }
          }
        }
        sessionStorage.setItem(`${key}:cells`, recording.outerHTML);
      } catch {
        // The saved notebook remains authoritative when optional storage is full.
      }
    };
    window.addEventListener('pagehide', record);
    return () => {
      window.removeEventListener('pagehide', record);
      try {
        sessionStorage.removeItem(`${key}:cells`);
      } catch {
        // Optional storage cannot prevent leaving the notebook.
      }
    };
  }, [key]);
}

/*
 * Helpers.
 */

/**
 * Rebuilds a visual-only recording from an allowlist. Storage never supplies executable markup,
 * resource addresses, IDs or editable controls.
 * @sideEffect Reads this tab's recording and builds detached DOM.
 */
export function readDraftCells(key: string | undefined): string {
  if (key === undefined) {
    return '';
  }
  const transientSurfaces = '[popover], [role="tooltip"], .cm-tooltip';
  const tags: Record<string, true> = {
    OL: true,
    UL: true,
    LI: true,
    DIV: true,
    SPAN: true,
    ABBR: true,
    P: true,
    PRE: true,
    CODE: true,
    SECTION: true,
    ARTICLE: true,
    FIGURE: true,
    FIGCAPTION: true,
    DL: true,
    DT: true,
    DD: true,
    MARK: true,
    HEADER: true,
    FOOTER: true,
    H1: true,
    H2: true,
    H3: true,
    H4: true,
    H5: true,
    H6: true,
    BLOCKQUOTE: true,
    STRONG: true,
    EM: true,
    B: true,
    I: true,
    S: true,
    SUB: true,
    SUP: true,
    BR: true,
    HR: true,
    TABLE: true,
    THEAD: true,
    TBODY: true,
    TR: true,
    TH: true,
    TD: true,
    CAPTION: true,
    BUTTON: true,
    LABEL: true,
    A: true,
    DETAILS: true,
    SUMMARY: true
  };
  try {
    const saved = sessionStorage.getItem(`${key}:cells`);
    if (saved === null) {
      return '';
    }
    const template = document.createElement('template');
    template.innerHTML = saved;
    const output = document.createElement('div');
    copyChildren(template.content, output);
    return output.innerHTML;
  } catch {
    return '';
  }

  /** @sideEffect Copies only inert text and visual structure to detached DOM. */
  function copyChildren(source: Node, target: Node): void {
    for (const child of source.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        target.appendChild(document.createTextNode(child.textContent ?? ''));
        continue;
      }
      if (!(child instanceof Element)) {
        continue;
      }
      const copy = createVisualElement(child);
      if (copy === undefined) {
        continue;
      }
      copyAttributes(child, copy);
      copyStyles(child, copy);
      copyChildren(child, copy);
      target.appendChild(copy);
    }
  }

  function createVisualElement(element: Element): Element | undefined {
    // Native popovers lose their hiding behavior when rebuilt as inert markup.
    if (element.matches(transientSurfaces)) {
      return undefined;
    }
    if (element.namespaceURI === 'http://www.w3.org/2000/svg') {
      const shapes = ['svg', 'g', 'path', 'line', 'polyline', 'polygon', 'circle', 'rect', 'ellipse'];
      return shapes.includes(element.localName)
        ? document.createElementNS('http://www.w3.org/2000/svg', element.localName)
        : undefined;
    }
    return Object.hasOwn(tags, element.tagName)
      ? document.createElement(element.tagName.toLowerCase())
      : undefined;
  }

  /** @sideEffect Copies visual attributes, excluding IDs, handlers and resource addresses. */
  function copyAttributes(source: Element, target: Element): void {
    const svgAttributes = [
      'viewBox',
      'd',
      'fill',
      'stroke',
      'stroke-width',
      'stroke-linecap',
      'stroke-linejoin',
      'width',
      'height',
      'x',
      'y',
      'x1',
      'y1',
      'x2',
      'y2',
      'cx',
      'cy',
      'r',
      'rx',
      'ry',
      'points'
    ];
    for (const {name, value} of source.attributes) {
      if (
        ['class', 'aria-hidden', 'hidden'].includes(name) ||
        (name.startsWith('data-') && name !== 'data-draft-cells')
      ) {
        target.setAttribute(name, value);
        continue;
      }
      if (source instanceof SVGElement && svgAttributes.includes(name) && !/url\s*\(|[\\:]/i.test(value)) {
        target.setAttribute(name, value);
      }
    }
  }

  /** @sideEffect Copies layout-only styles, never resource-bearing CSS. */
  function copyStyles(source: Element, target: Element): void {
    if (!(source instanceof HTMLElement) || !(target instanceof HTMLElement)) {
      return;
    }
    for (const property of [
      'display',
      'position',
      'visibility',
      'flex-direction',
      'align-items',
      'box-sizing',
      'text-align',
      'font-family',
      'font-size',
      'line-height',
      'white-space',
      'padding',
      'padding-top',
      'padding-right',
      'padding-bottom',
      'padding-left',
      'margin',
      'border-width',
      'width',
      'min-width',
      'max-width',
      'height',
      'min-height',
      'max-height',
      'top',
      'right',
      'bottom',
      'left',
      'overflow',
      'overflow-x',
      'overflow-y',
      'clip',
      'clip-path',
      'flex-shrink'
    ]) {
      const value = source.style.getPropertyValue(property);
      if (/^[\w\s#.,()%'" +-]+$/.test(value) && !/url\s*\(|expression/i.test(value)) {
        target.style.setProperty(property, value);
      }
    }
  }
}

/** Supplies the same safe recording reader before the editor's modules arrive. */
export function computeDraftCellsReaderScript(): string {
  return readDraftCells.toString();
}
