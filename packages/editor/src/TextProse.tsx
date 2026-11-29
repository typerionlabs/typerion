import {readMediaQuery, useShownTheme} from '@typerionlabs/ui';
import {lazy, Suspense, useEffect, useId, useRef, useState} from 'react';

import {drawDiagram} from '#/diagramRendering.ts';
import {createDiagramScheduler} from '#/diagramScheduler.ts';
import {followTextAnchor} from '#/textAnchors.ts';
import {fillTextTemplate, listTemplateDiagrams} from '#/textTemplate.ts';
import type {
  MathDrawing,
  PreparedTextTemplate,
  ShownDiagram,
  ShownTemplate,
  TextMarks,
  TextRunOutput,
  TextTemplateParts
} from '#/textTemplate.ts';
import type {PreparedTemplate} from '#/types/reader.ts';
import {css} from '#styled-system/css/index.js';

type TouchAnchorGesture = {
  readonly identifier: number;
  readonly target: Element;
  readonly started: number;
  readonly scrollX: number;
  readonly scrollY: number;
  readonly anchorNode: Node | null;
  readonly anchorOffset: number;
  readonly focusNode: Node | null;
  readonly focusOffset: number;
};

/*
 * Constants.
 */

const OUTPUT_DELAY_MS = 150;
/** The touch target token's CSS variable. Hit-testing a tap needs its size in pixels, so it's read live. */
const TOUCH_TARGET_VARIABLE = '--ty-sizes-touch-target';
const COARSE_POINTER_QUERY = '(pointer: coarse)';
const MAX_TOUCH_TAP_MS = 500;
const PROSE_ROOT = '[data-text-prose]';
const TOUCH_SURFACE_OWNERS = new WeakMap<TouchEvent, Map<HTMLElement, Element | null>>();
const INLINE_TEXT_BLOCKS = 'p, li, dt, dd, figcaption, h1, h2, h3, h4, h5, h6, td, th';
const OTHER_INTERACTIVE =
  'button, input, select, textarea, summary, [contenteditable], [role="button"], [role="link"]';
const EMPTY_TOUCH_SELECTION = {anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0} as const;

// Prepared math needs its stylesheet, but never the Markdown or KaTeX JavaScript engines.
const MathStyles = lazy(() => import('#/MathStyles.tsx').then(module => ({default: module.MathStyles})));

/*
 * Components.
 */

/** Editable prose preserves last-good formulas and diagrams while source changes. */
export function TextProse(props: Parameters<typeof useProseSurface>[0]) {
  return useProseSurface(props, 'editing');
}

function TextProseFallback({
  source,
  problem,
  parts
}: {
  readonly source: string;
  readonly problem: string | undefined;
  readonly parts: TextTemplateParts;
}) {
  return (
    <div className={prose} data-text-prose="" aria-busy={problem === undefined ? true : undefined}>
      {problem !== undefined && (
        <p role="status">{parts === 'notes' ? 'These notes can’t be rendered.' : problem}</p>
      )}
      {parts !== 'notes' && <pre>{source}</pre>}
    </div>
  );
}

function computeShownDiagrams(
  diagrams: readonly ShownDiagram[],
  mode: 'article' | 'editing'
): readonly ShownDiagram[] {
  if (mode === 'editing') {
    return diagrams;
  }
  // Reading shows a drawing's error rather than its outdated image.
  return diagrams.map(shown =>
    shown.problem === undefined ? shown : {drawing: {problem: shown.problem}, isStale: false}
  );
}

/*
 * Hooks.
 */

/** Safe prose aligns ordered run values by expression and occurrence as its source changes. */
export function useProseSurface(
  {
    source,
    output,
    marks,
    anchorPrefix,
    prepared,
    onTemplateChange
  }: {
    readonly source: string;
    readonly output?: TextRunOutput;
    readonly marks?: TextMarks;
    readonly anchorPrefix?: string;
    /** Only a trusted build-time template for this exact source, never notebook-authored HTML. */
    readonly prepared?: PreparedTemplate;
    readonly onTemplateChange?: (template: PreparedTextTemplate | undefined) => void;
  },
  mode: 'article' | 'editing',
  parts: TextTemplateParts = 'all'
) {
  // Preserve the surface's original execution without adding a per-prop cache to a reader's first load.
  'use no memo';
  const namespace = useId();
  const {template, problem} = usePreparedText(source, prepared, mode, onTemplateChange);
  const root = useTextAnchorNavigation(template, problem);
  const prefix = anchorPrefix ?? namespace;
  const displayedParts = mode === 'article' || parts === 'notes' ? parts : undefined;
  const diagrams = useTextDiagrams(template, output, marks, prefix, displayedParts);
  if (problem !== undefined || template === undefined) {
    return <TextProseFallback source={source} problem={problem} parts={parts} />;
  }
  const shownDiagrams = computeShownDiagrams(diagrams, mode);
  const html = fillTextTemplate(template, output, marks, shownDiagrams, prefix, displayedParts);
  const hasMath = template.slots.some(slot => 'formula' in slot);
  // This HTML comes only from our html:false Markdown renderer, fixed wrappers and sanitized SVG images.
  return (
    <>
      {hasMath && (
        <Suspense>
          <MathStyles />
        </Suspense>
      )}
      <div
        ref={root}
        className={prose}
        data-text-prose=""
        data-stale={template.source !== source}
        dangerouslySetInnerHTML={{__html: html}}
      />
    </>
  );
}

function usePreparedText(
  source: string,
  prepared: PreparedTemplate | undefined,
  mode: 'article' | 'editing',
  onTemplateChange: ((template: PreparedTextTemplate | undefined) => void) | undefined
): {readonly template: PreparedTemplate | undefined; readonly problem: string | undefined} {
  const [rendered, setRendered] = useState<PreparedTemplate | undefined>(() =>
    prepared?.source === source ? prepared : undefined
  );
  const [failure, setFailure] = useState<{readonly source: string; readonly message: string}>();
  const lastFormulas = useRef<readonly (MathDrawing | null)[]>([]);
  const matchingPrepared = prepared?.source === source ? prepared : undefined;
  const template = matchingPrepared ?? rendered;
  const problem = matchingPrepared === undefined && failure?.source === source ? failure.message : undefined;

  useEffect(() => {
    if (matchingPrepared !== undefined) {
      // Only an author's template keeps its drawn formulas, which editing redraws from.
      if ('formulas' in matchingPrepared) {
        lastFormulas.current = matchingPrepared.formulas;
      }
      return;
    }
    const pending = {cancelled: false};
    const timer = setTimeout(
      () => {
        // Prepared readers never import Markdown or KaTeX. Editing loads their separate chunks on demand.
        void import('#/textRendering.ts')
          .then(module => module.renderTextTemplate(source, mode === 'editing' ? lastFormulas.current : []))
          .then(next => {
            if (!pending.cancelled) {
              lastFormulas.current = next.formulas;
              setRendered(next);
              setFailure(undefined);
            }
          })
          .catch(() => {
            if (!pending.cancelled) {
              setRendered(undefined);
              setFailure({
                source,
                message: 'This text can’t be rendered. Its Markdown source is shown below.'
              });
            }
          });
      },
      mode === 'editing' ? OUTPUT_DELAY_MS : 0
    );
    return () => {
      pending.cancelled = true;
      clearTimeout(timer);
    };
  }, [source, matchingPrepared, mode]);

  const displayedTemplate = problem === undefined ? template : undefined;
  useTemplatePublication(source, displayedTemplate, onTemplateChange);
  return {template: displayedTemplate, problem};
}

/** Publishes only an author's whole template, since a reader's lacks what an author's view rebuilds from. */
function useTemplatePublication(
  source: string,
  template: PreparedTemplate | undefined,
  onTemplateChange: ((template: PreparedTextTemplate | undefined) => void) | undefined
): void {
  useEffect(() => {
    if (template === undefined || (template.source === source && 'formulas' in template)) {
      onTemplateChange?.(template);
    }
  }, [source, template, onTemplateChange]);
}

function useTextAnchorNavigation(template: ShownTemplate | undefined, problem: string | undefined) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (template === undefined || problem !== undefined) {
      return;
    }
    const element = root.current;
    if (element === null) {
      return;
    }
    const follow = (event: MouseEvent): void => followTextAnchor(event, element);
    element.addEventListener('click', follow);
    const stopTouchReach = attachTouchAnchorReach(element);
    return () => {
      stopTouchReach();
      element.removeEventListener('click', follow);
    };
  }, [template, problem]);
  return root;
}

function useTextDiagrams(
  template: ShownTemplate | undefined,
  output: TextRunOutput | undefined,
  marks: TextMarks | undefined,
  anchorPrefix: string,
  parts: TextTemplateParts | undefined
): readonly ShownDiagram[] {
  const theme = useShownTheme();
  const [diagrams, setDiagrams] = useState<readonly ShownDiagram[]>([]);
  const [scheduler] = useState(() => createDiagramScheduler(drawDiagram, setDiagrams));
  useEffect(() => {
    scheduler.start();
    return () => scheduler.stop();
  }, [scheduler]);
  useEffect(() => {
    scheduler.update(
      template === undefined
        ? []
        : listTemplateDiagrams(
            template,
            output,
            parts === undefined ? undefined : {marks, anchorPrefix, parts}
          ),
      theme
    );
  }, [template, output, marks, anchorPrefix, parts, theme, scheduler]);
  return diagrams;
}

/*
 * Helpers.
 */

/**
 * Inline targets keep their layout and native glyph behavior. Only unmoved, trusted coarse taps gain
 * nearest-fragment reach. Shared-parent whitespace stays unowned rather than choosing a root by order.
 * Cancellation is local. A second finger wholly outside this surface can escape observation.
 */
function attachTouchAnchorReach(root: HTMLElement): () => void {
  const surface = root.parentElement ?? root;
  const state: {gesture: TouchAnchorGesture | undefined} = {gesture: undefined};
  const cancel = (): void => {
    state.gesture = undefined;
  };
  const start = (event: TouchEvent): void => {
    state.gesture = acquireTouchGesture(event, root, surface);
  };
  const end = (event: TouchEvent): void => {
    const gesture = state.gesture;
    cancel();
    if (gesture === undefined) {
      return;
    }
    const touch = readReleasedTouch(event, gesture);
    if (touch === null) {
      return;
    }
    if (
      !surface.contains(gesture.target) ||
      !checkTouchSurface(root, surface, gesture.target, touch, event) ||
      !checkTouchContext(root.ownerDocument, gesture)
    ) {
      return;
    }
    activateNearTouchAnchor(event, root, gesture.target, touch);
  };
  surface.addEventListener('touchstart', start, {passive: true});
  surface.addEventListener('touchmove', cancel, {passive: true});
  surface.addEventListener('touchcancel', cancel, {passive: true});
  surface.addEventListener('pointercancel', cancel);
  surface.addEventListener('gesturestart', cancel);
  surface.addEventListener('contextmenu', cancel);
  surface.addEventListener('touchend', end, {passive: false});
  return () => {
    cancel();
    surface.removeEventListener('touchstart', start);
    surface.removeEventListener('touchmove', cancel);
    surface.removeEventListener('touchcancel', cancel);
    surface.removeEventListener('pointercancel', cancel);
    surface.removeEventListener('gesturestart', cancel);
    surface.removeEventListener('contextmenu', cancel);
    surface.removeEventListener('touchend', end);
  };
}

function acquireTouchGesture(
  event: TouchEvent,
  root: HTMLElement,
  surface: HTMLElement
): TouchAnchorGesture | undefined {
  if (!checkTrustedCoarseTouch(event) || !(event.target instanceof Element)) {
    return undefined;
  }
  const touch = event.touches.length === 1 ? event.touches.item(0) : null;
  if (touch === null || !checkTouchSurface(root, surface, event.target, touch, event)) {
    return undefined;
  }
  const selection = root.ownerDocument.getSelection() ?? EMPTY_TOUCH_SELECTION;
  return {
    identifier: touch.identifier,
    target: event.target,
    started: event.timeStamp,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    anchorNode: selection.anchorNode,
    anchorOffset: selection.anchorOffset,
    focusNode: selection.focusNode,
    focusOffset: selection.focusOffset
  };
}

function readReleasedTouch(event: TouchEvent, gesture: TouchAnchorGesture): Touch | null {
  if (!checkTrustedCoarseTouch(event) || !event.cancelable || event.touches.length !== 0) {
    return null;
  }
  const touch = event.changedTouches.length === 1 ? event.changedTouches.item(0) : null;
  if (touch === null || touch.identifier !== gesture.identifier) {
    return null;
  }
  if (event.timeStamp - gesture.started > MAX_TOUCH_TAP_MS) {
    return null;
  }
  return touch;
}

function checkTouchContext(document: Document, gesture: TouchAnchorGesture): boolean {
  if (window.scrollX !== gesture.scrollX || window.scrollY !== gesture.scrollY) {
    return false;
  }
  const selection = document.getSelection();
  if (selection === null || selection.isCollapsed) {
    return true;
  }
  return (
    selection.anchorNode === gesture.anchorNode &&
    selection.anchorOffset === gesture.anchorOffset &&
    selection.focusNode === gesture.focusNode &&
    selection.focusOffset === gesture.focusOffset
  );
}

function activateNearTouchAnchor(event: TouchEvent, root: HTMLElement, target: Element, touch: Touch): void {
  const size = readTouchTargetSize(root);
  if (!Number.isFinite(size) || size <= 0) {
    return;
  }
  const block = findTouchBlock(root, target, touch.clientX, touch.clientY, size / 2);
  if (block === null) {
    return;
  }
  const link = findTouchAnchor(block, touch.clientX, touch.clientY, size);
  if (link === null) {
    return;
  }
  // Cancel the compatibility click before ancestor capture handlers can navigate a different target.
  event.preventDefault();
  link.click();
}

function checkTrustedCoarseTouch(event: TouchEvent): boolean {
  return (
    event.isTrusted &&
    !event.defaultPrevented &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    readMediaQuery(COARSE_POINTER_QUERY)?.matches === true
  );
}

function checkTouchSurface(
  root: HTMLElement,
  surface: HTMLElement,
  target: Element,
  touch: Touch,
  event: TouchEvent
): boolean {
  if (!root.isConnected || !surface.contains(root)) {
    return false;
  }
  if (!checkTouchOwnership(root, surface, target, event)) {
    return false;
  }
  return checkPointInBox(surface.getBoundingClientRect(), touch.clientX, touch.clientY);
}

function checkTouchOwnership(
  root: HTMLElement,
  surface: HTMLElement,
  target: Element,
  event: TouchEvent
): boolean {
  if (target.closest(OTHER_INTERACTIVE) !== null) {
    return false;
  }
  const owner = target.closest(PROSE_ROOT);
  if (owner === root) {
    return true;
  }
  if (owner !== null || target !== surface) {
    return false;
  }
  return readTouchSurfaceOwner(surface, event) === root;
}

/**
 * Shares one ownership snapshot across sibling listeners for the same dispatch.
 * @sideEffect Caches the surface owner for the event's lifetime.
 */
function readTouchSurfaceOwner(surface: HTMLElement, event: TouchEvent): Element | null {
  let owners = TOUCH_SURFACE_OWNERS.get(event);
  if (owners === undefined) {
    owners = new Map();
    TOUCH_SURFACE_OWNERS.set(event, owners);
  }
  const cached = owners.get(surface);
  if (cached !== undefined) {
    return cached;
  }
  const roots = surface.querySelectorAll(PROSE_ROOT);
  const owner = roots.length === 1 ? roots.item(0) : null;
  owners.set(surface, owner);
  return owner;
}

function checkPointInBox(box: DOMRect, x: number, y: number, inlineReach = 0, blockReach = 0): boolean {
  return (
    x >= box.left - inlineReach &&
    x <= box.right + inlineReach &&
    y >= box.top - blockReach &&
    y <= box.bottom + blockReach
  );
}

function readTouchTargetSize(root: HTMLElement): number {
  const value = getComputedStyle(root).getPropertyValue(TOUCH_TARGET_VARIABLE).trim();
  if (value === '') {
    throw new Error(`The page defines no ${TOUCH_TARGET_VARIABLE}, so a tap's reach can't be measured.`);
  }
  const size = Number.parseFloat(value);
  return value.endsWith('rem')
    ? size * Number.parseFloat(getComputedStyle(root.ownerDocument.documentElement).fontSize)
    : size;
}

function findTouchBlock(
  root: HTMLElement,
  target: Element,
  x: number,
  y: number,
  reach: number
): HTMLElement | null {
  const direct = target.closest<HTMLElement>(INLINE_TEXT_BLOCKS);
  // A browser-adjusted touch target can belong to a neighboring paragraph.
  if (
    direct !== null &&
    root.contains(direct) &&
    measurePointDistance(direct.getBoundingClientRect(), x, y) === 0
  ) {
    return direct;
  }
  // Keep whitespace ownership in one allocation-free scan, including conservative distance ties.
  let nearest: HTMLElement | null = null;
  let distance = Number.POSITIVE_INFINITY;
  let ambiguous = false;
  for (const block of root.querySelectorAll<HTMLElement>(INLINE_TEXT_BLOCKS)) {
    const next = measurePointDistance(block.getBoundingClientRect(), x, y);
    if (next > reach * reach) {
      continue;
    }
    if (next < distance) {
      nearest = block;
      distance = next;
      ambiguous = false;
    } else if (next === distance) {
      ambiguous = true;
    }
  }
  return ambiguous ? null : nearest;
}

function findTouchAnchor(block: HTMLElement, x: number, y: number, size: number): HTMLAnchorElement | null {
  // Compare owners in one allocation-free pass after reducing each anchor's inline fragments.
  let nearest: HTMLAnchorElement | null = null;
  let distance = Number.POSITIVE_INFINITY;
  let ambiguous = false;
  for (const link of block.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (link.closest(INLINE_TEXT_BLOCKS) !== block) {
      continue;
    }
    const next = measureTouchAnchor(link, x, y, size);
    if (!Number.isFinite(next)) {
      continue;
    }
    if (next === 0) {
      return null;
    }
    if (next < distance) {
      nearest = link;
      distance = next;
      ambiguous = false;
    } else if (next === distance) {
      ambiguous = true;
    }
  }
  return ambiguous ? null : nearest;
}

function measureTouchAnchor(link: HTMLAnchorElement, x: number, y: number, size: number): number {
  // Keep multiline geometry transient in one allocation-free pass.
  let distance = Number.POSITIVE_INFINITY;
  for (const box of link.getClientRects()) {
    if (box.width === 0 || box.height === 0) {
      continue;
    }
    const next = measurePointDistance(box, x, y);
    if (next === 0) {
      return 0;
    }
    const inlineReach = Math.max(0, (size - box.width) / 2);
    const blockReach = Math.max(0, (size - box.height) / 2);
    if (checkPointInBox(box, x, y, inlineReach, blockReach)) {
      distance = Math.min(distance, next);
    }
  }
  return distance;
}

function measurePointDistance(box: DOMRect, x: number, y: number): number {
  const inline = Math.max(box.left - x, 0, x - box.right);
  const block = Math.max(box.top - y, 0, y - box.bottom);
  return inline * inline + block * block;
}

/*
 * Styles.
 */

const prose = css({
  color: 'text',
  fontFamily: 'body',
  lineHeight: 'body',
  overflowWrap: 'anywhere',
  minWidth: 'none',
  '& :where(p, ul, ol, pre, blockquote, table, hr, .diagram)': {marginBlock: 'reader.headingAfter'},
  '& > :first-child, & :is(blockquote, li) > :first-child': {marginBlockStart: 'none'},
  '& > :last-child, & :is(blockquote, li) > :last-child': {marginBlockEnd: 'none'},
  '& p': {textWrap: 'pretty'},
  '& :is(h1, h2, h3, h4, h5, h6)': {
    fontFamily: 'heading',
    fontWeight: 'heading',
    lineHeight: 'tip',
    textWrap: 'balance',
    marginBlockStart: 'reader.headingBefore',
    marginBlockEnd: 'reader.headingAfter'
  },
  '& h1': {fontSize: 'prose.h1', narrowDown: {fontSize: 'prose.h1.narrow'}},
  '& h2': {fontSize: 'prose.h2', narrowDown: {fontSize: 'prose.h2.narrow'}},
  '& h3': {fontSize: 'prose.h3', narrowDown: {fontSize: 'prose.h3.narrow'}},
  '& h4': {fontSize: 'prose.h4', narrowDown: {fontSize: 'prose.h4.narrow'}},
  '& h5': {fontSize: 'prose.h5', narrowDown: {fontSize: 'prose.h5.narrow'}},
  '& h6': {fontSize: 'prose.h6', narrowDown: {fontSize: 'prose.h6.narrow'}},
  '& strong, & th': {fontWeight: 'sectionHeading'},
  '& em': {fontStyle: 'italic'},
  '& :where(s)': {textDecoration: 'line-through'},
  '& :where(ul, ol)': {paddingInlineStart: 'reader.headingBefore', listStylePosition: 'outside'},
  '& :where(ul)': {listStyleType: 'disc'},
  '& ol': {listStyleType: 'decimal'},
  '& ul ul': {listStyleType: 'circle'},
  '& ul ul ul': {listStyleType: 'square'},
  '& li + li': {marginBlockStart: 'reader.partGap'},
  '& li > :is(ul, ol)': {marginBlock: 'reader.partGap'},
  '& hr': {borderTopColor: 'border', borderTopWidth: 'control', borderTopStyle: 'solid'},
  '& a': {color: 'accent', textDecoration: 'underline', textUnderlineOffset: 'underlineOffset'},
  '& :is(.citation, .note-reference, ol.notes > li)': {scrollMarginTop: '{sizes.cellScrollClearance}'},
  '& :is(a, pre, table):focus-visible': {
    outlineColor: 'focusRing',
    outlineStyle: 'solid',
    outlineWidth: 'focusRing',
    outlineOffset: 'focusRing.offset'
  },
  '& code, & pre': {fontFamily: 'code', color: 'code.text', background: 'code.bg'},
  '& :not(pre) > code': {paddingInline: 'tip.entry.inline', borderRadius: 'row'},
  '& :is(pre, table, img)': {maxWidth: 'fill'},
  '& pre': {padding: 'control.inline', overflowX: 'auto', whiteSpace: 'pre'},
  '& blockquote': {
    borderInlineStartWidth: 'control',
    borderInlineStartStyle: 'solid',
    borderColor: 'border',
    paddingInlineStart: 'control.inline'
  },
  // Deeper quotes must leave a phone's remaining text column readable.
  '& blockquote blockquote blockquote blockquote': {
    paddingInlineStart: 'none',
    borderInlineStartWidth: 'none'
  },
  '& table': {display: 'block', overflowX: 'auto', overflowWrap: 'normal', borderCollapse: 'collapse'},
  '& th, & td': {padding: 'field.block', borderWidth: 'control', borderStyle: 'solid', borderColor: 'border'},
  '& data.live-value': {fontVariantNumeric: 'tabular-nums', whiteSpace: 'pre-wrap'},
  '& :where([data-pending=true])': {color: 'text.muted'},
  '& .formula[data-stale=true], & .diagram[data-state=stale]': {opacity: 'busy'},
  '& .math-error, & .math-problem, & .diagram-problem, & .text-problem': {color: 'danger'},
  '& .diagram': {overflowX: 'auto', maxWidth: 'fill'},
  '& img': {height: 'auto'},
  '& ol.notes': {color: 'text.muted', paddingInlineStart: 'control.inline'},
  '& .katex-display': {overflowX: 'auto', overflowY: 'hidden'},
  // A single math box cannot break across lines.
  '& :is(p, li):has(.katex)': {overflowX: 'auto', overflowY: 'hidden'},
  _highContrast: {'& .diagram': {borderWidth: 'control', borderStyle: 'solid', borderColor: 'text'}}
});
