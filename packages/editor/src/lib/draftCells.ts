import {useLayoutEffect} from 'react';

const PREFIX = 'typerion:draft-heading:';
const MAX_NOTEBOOK_CHARACTERS = 256 * 1024;
const MAX_PRESENTATION_CHARACTERS = 1024 * 1024;
/** Only the editor shows the check's row, so Preview's article never passes for the editor. */
const EDITOR_MARKER = '[data-check-status-row]';
const RECORDED_CELL = 'li[data-cell]:not(li[data-cell] li[data-cell])';

/**
 * Presentation stays in session storage, separate from durable journals.
 * @sideEffect Evicts optional snapshots before writing.
 */
export function writeDraftPresentation(key: string, value: string): void {
  try {
    const notebookKey = key.replace(/:cells$/, '');
    const sibling = key === notebookKey ? `${key}:cells` : notebookKey;
    const notebookSize = value.length + (sessionStorage.getItem(sibling)?.length ?? 0);
    if (notebookSize > MAX_NOTEBOOK_CHARACTERS) {
      return;
    }
    const keys = Array.from({length: sessionStorage.length}, (_, index) => sessionStorage.key(index)).filter(
      (entry): entry is string => entry !== null && entry.startsWith(PREFIX) && entry !== key
    );
    const sizes = keys.map(entry => ({key: entry, size: sessionStorage.getItem(entry)?.length ?? 0}));
    let total = value.length + sizes.reduce((sum, entry) => sum + entry.size, 0);
    for (const entry of sizes) {
      if (total <= MAX_PRESENTATION_CHARACTERS) {
        break;
      }
      if (entry.key === sibling) {
        continue;
      }
      sessionStorage.removeItem(entry.key);
      total -= entry.size;
    }
    sessionStorage.setItem(key, value);
  } catch {
    // The durable source remains authoritative when optional presentation is refused.
  }
}
/*
 * Hooks.
 */

/** @sideEffect Records this tab's visible cells before reloads and route departures. */
export function useDraftCellsSnapshot(key: string | undefined): void {
  useLayoutEffect(() => {
    if (key === undefined) {
      return;
    }
    const record = (): void => recordDraftCells(key);
    window.addEventListener('pagehide', record);
    return () => {
      record();
      window.removeEventListener('pagehide', record);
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
    // Text inputs retain native placeholder rendering without accepting focus or edits.
    if (element instanceof HTMLInputElement) {
      if (element.type === 'search' || element.type === 'text') {
        const input = document.createElement('input');
        input.type = element.type;
        input.placeholder = element.placeholder;
        input.readOnly = true;
        input.inert = true;
        return input;
      }
      return element.type === 'hidden' ? undefined : document.createElement('span');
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
      'flex-shrink',
      '--data-column-tracks',
      '--data-viewport-rows',
      '--data-body-height',
      '--data-row-offset'
    ]) {
      const value = source.style.getPropertyValue(property);
      if (/^[\w\s#.,()%'" *+-]+$/.test(value) && !/url\s*\(|expression/i.test(value)) {
        target.style.setProperty(property, value);
      }
    }
  }
}

/**
 * Records the editor as it shows the notebook, the layout the notebook reopens in. Preview's article is
 * never recorded, and cells past the notebook's budget are left off from the end, so the first screen
 * still paints.
 * @sideEffect Writes this tab's recording.
 */
export function recordDraftCells(key: string): void {
  const cells = document.querySelector('[data-draft-cells]');
  if (cells === null || cells.querySelector(`:scope > ${EDITOR_MARKER}`) === null) {
    return;
  }
  try {
    const recording = cells.cloneNode(true) as HTMLElement;
    const liveElements = [cells, ...cells.querySelectorAll('*')];
    const recordedElements = [recording, ...recording.querySelectorAll('*')];
    for (const [index, element] of liveElements.entries()) {
      const recorded = recordedElements[index];
      recordInputBox(element, recorded);
      if (!element.closest('.cm-editor')) {
        continue;
      }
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
    // A presentation still preparing behind the shown one is not what the notebook reopens in.
    recording.querySelector('[data-presentation-preparing]')?.remove();
    const heading = sessionStorage.getItem(key)?.length ?? 0;
    writeDraftPresentation(`${key}:cells`, fitRecording(recording, MAX_NOTEBOOK_CHARACTERS - heading));
  } catch {
    // The saved notebook remains authoritative when optional storage is full.
  }
}

/** Supplies the same safe recording reader before the editor's modules arrive. */
export function computeDraftCellsReaderScript(): string {
  return readDraftCells.toString();
}

/**
 * Leaves cells off from the end until the recording fits, so a long notebook still paints its opening
 * screen.
 * @sideEffect Removes cells from the detached `recording`.
 */
function fitRecording(recording: HTMLElement, budget: number): string {
  const whole = recording.outerHTML;
  const excess = whole.length - budget;
  if (excess <= 0) {
    return whole;
  }
  // Removal stops at the first cell that brings the recording under budget.
  let removed = 0;
  for (const cell of [...recording.querySelectorAll(RECORDED_CELL)].toReversed()) {
    if (removed >= excess) {
      break;
    }
    removed += cell.outerHTML.length;
    cell.remove();
  }
  return recording.outerHTML;
}

/** @sideEffect Reserves a removed control's box in the inert recording. */
function recordInputBox(element: Element, recorded: Element | undefined): void {
  if (!(element instanceof HTMLInputElement) || !(recorded instanceof HTMLElement)) {
    return;
  }
  const box = element.getBoundingClientRect();
  recorded.style.setProperty('display', box.height === 0 ? 'none' : 'inline-block');
  recorded.style.setProperty('box-sizing', 'border-box');
  recorded.style.setProperty('width', `${box.width}px`);
  recorded.style.setProperty('height', `${box.height}px`);
}
