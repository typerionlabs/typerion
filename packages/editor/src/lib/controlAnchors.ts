import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Session = {
  anchor: Element;
  top: number;
  readonly heights: Map<HTMLElement, number>;
  readonly hadOverflowClass: boolean;
  isPressed: boolean;
  lastActivity: number;
  ownScrollY: number | undefined;
};

type DocumentOwner = {
  readonly stop: () => void;
  mountCount: number;
};

/*
 * Constants.
 */

const CONTROLS_ATTRIBUTE = 'data-cell-controls';
const OUTPUT_ATTRIBUTE = 'data-control-output';
const HELD_ATTRIBUTE = 'data-control-held';
const ANCHORING_ATTRIBUTE = 'data-control-anchoring';
const QUIET_ATTRIBUTE = 'data-control-quiet';
const HELD_HEIGHT = '--control-held-height';
const CONTROLS_SELECTOR = `[${CONTROLS_ATTRIBUTE}]`;
const CONTROL_ROW_SELECTOR = `${CONTROLS_SELECTOR} > li`;
const OUTPUT_SELECTOR = `[${OUTPUT_ATTRIBUTE}]`;
const ANCHORING_SELECTOR = `:root[${ANCHORING_ATTRIBUTE}] &` as const;
const HELD_SELECTOR = `&[${HELD_ATTRIBUTE}]` as const;
const SETTLE_MS = 1000;
const DRIFT_PX = 0.5;
const OWN_SCROLL_TOLERANCE_PX = 1;
const ownersByDocument = new WeakMap<Document, DocumentOwner>();

export const CELL_CONTROLS = {[CONTROLS_ATTRIBUTE]: ''} as const;
export const HELD_OUTPUT = {[OUTPUT_ATTRIBUTE]: ''} as const;

/*
 * Styles.
 */

// Each floor includes its padding, and nested outputs measure their own height.
export const heldOutputStyles = css.raw({
  boxSizing: 'border-box',
  [HELD_HEIGHT]: 'initial',
  [ANCHORING_SELECTOR]: {[HELD_SELECTOR]: {minHeight: `var(${HELD_HEIGHT})`}}
});

const anchoring = css({overflowAnchor: 'none'});

/*
 * Helpers.
 */

/**
 * Shares one document session across shells and provider-free readers.
 * @sideEffect Connects on the first mount and removes the document owner after its last release.
 */
export function watchControlAnchors(): () => void {
  const doc = document;
  let owner = ownersByDocument.get(doc);
  if (owner === undefined) {
    owner = {stop: connectControlAnchors(doc), mountCount: 0};
    ownersByDocument.set(doc, owner);
  }
  const current = owner;
  current.mountCount += 1;
  let isReleased = false;
  return () => {
    if (isReleased) {
      return;
    }
    isReleased = true;
    current.mountCount -= 1;
    if (current.mountCount === 0) {
      ownersByDocument.delete(doc);
      current.stop();
    }
  };
}

/** @sideEffect Owns the document listeners, output floors and active frame loop. */
function connectControlAnchors(document: Document): () => void {
  const window = document.defaultView;
  if (window === null) {
    throw new Error('A control-anchoring document needs its window.');
  }
  let session: Session | undefined;
  let frame: number | undefined;
  const root = document.documentElement;

  const readTop = (anchor: Element): number =>
    anchor.getBoundingClientRect().top - (window.visualViewport?.offsetTop ?? 0);

  const holdOutputs = (current: Session): boolean => {
    let hasGrown = false;
    for (const output of document.querySelectorAll<HTMLElement>(OUTPUT_SELECTOR)) {
      const height = output.getBoundingClientRect().height;
      const tallest = current.heights.get(output) ?? 0;
      if (height > tallest + DRIFT_PX) {
        current.heights.set(output, height);
        output.style.setProperty(HELD_HEIGHT, `${height}px`);
        output.setAttribute(HELD_ATTRIBUTE, '');
        hasGrown = tallest > 0 || hasGrown;
      }
    }
    return hasGrown;
  };

  const keepInPlace = (current: Session): void => {
    const drift = readTop(current.anchor) - current.top;
    if (Math.abs(drift) < DRIFT_PX) {
      return;
    }
    current.lastActivity = window.performance.now();
    current.ownScrollY = window.scrollY + drift;
    window.scrollBy({top: drift, behavior: 'instant'});
  };

  const end = (reason: 'settled' | 'retired'): void => {
    const current = session;
    if (current === undefined) {
      return;
    }
    session = undefined;
    for (const output of current.heights.keys()) {
      output.style.removeProperty(HELD_HEIGHT);
      output.removeAttribute(HELD_ATTRIBUTE);
    }
    root.removeAttribute(ANCHORING_ATTRIBUTE);
    root.removeAttribute(QUIET_ATTRIBUTE);
    // Restore the readout's own minimum before native scroll anchoring takes over.
    if (reason === 'settled' && current.anchor.isConnected) {
      keepInPlace(current);
    }
    if (!current.hadOverflowClass) {
      root.classList.remove(anchoring);
    }
    if (frame !== undefined) {
      window.cancelAnimationFrame(frame);
      frame = undefined;
    }
    resizes.disconnect();
  };

  const correct = (): void => {
    if (session === undefined) {
      return;
    }
    if (!session.anchor.isConnected) {
      end('retired');
      return;
    }
    if (holdOutputs(session)) {
      session.lastActivity = window.performance.now();
    }
    keepInPlace(session);
  };

  const tick = (): void => {
    frame = undefined;
    correct();
    if (session === undefined) {
      return;
    }
    const isQuiet = window.performance.now() - session.lastActivity > SETTLE_MS;
    root.toggleAttribute(QUIET_ATTRIBUTE, isQuiet);
    if (!session.isPressed && isQuiet) {
      end('settled');
      return;
    }
    frame = window.requestAnimationFrame(tick);
  };

  const resizes = new window.ResizeObserver(correct);

  const begin = (anchor: Element, kind: 'press' | 'input'): void => {
    root.removeAttribute(QUIET_ATTRIBUTE);
    if (session !== undefined && !session.anchor.isConnected) {
      end('retired');
    }
    const isPressed = kind === 'press';
    if (session?.anchor === anchor) {
      session.isPressed = isPressed || session.isPressed;
      session.lastActivity = window.performance.now();
      return;
    }
    // A second control inherits the floors, so handing over never shrinks its target.
    if (session !== undefined) {
      session.anchor = anchor;
      session.top = readTop(anchor);
      session.isPressed = isPressed;
      session.lastActivity = window.performance.now();
      return;
    }
    session = {
      anchor,
      top: readTop(anchor),
      heights: new Map(),
      hadOverflowClass: root.classList.contains(anchoring),
      isPressed,
      lastActivity: window.performance.now(),
      ownScrollY: undefined
    };
    root.classList.add(anchoring);
    root.setAttribute(ANCHORING_ATTRIBUTE, '');
    holdOutputs(session);
    resizes.observe(root);
    for (const output of session.heights.keys()) {
      resizes.observe(output);
    }
    frame = window.requestAnimationFrame(tick);
  };

  const readAnchor = (target: EventTarget | null): Element | undefined => {
    if (!(target instanceof window.Element)) {
      return undefined;
    }
    const controls = target.closest(CONTROLS_SELECTOR);
    if (controls === null) {
      return undefined;
    }
    const row = target.closest(CONTROL_ROW_SELECTOR);
    if (row !== null) {
      return row;
    }
    return controls;
  };

  const onPointerDown = (event: PointerEvent): void => {
    const anchor = readAnchor(event.target);
    if (anchor !== undefined) {
      begin(anchor, 'press');
    }
  };
  const onRelease = (): void => {
    if (session !== undefined) {
      session.isPressed = false;
      session.lastActivity = window.performance.now();
    }
  };
  const onCancel = (): void => end('retired');
  const onInput = (event: Event): void => {
    const anchor = readAnchor(event.target);
    if (anchor !== undefined) {
      begin(anchor, 'input');
    }
  };
  const onScroll = (): void => {
    if (session === undefined) {
      return;
    }
    const isOwn =
      session.ownScrollY !== undefined &&
      Math.abs(window.scrollY - session.ownScrollY) < OWN_SCROLL_TOLERANCE_PX;
    session.ownScrollY = undefined;
    if (!isOwn) {
      session.top = readTop(session.anchor);
    }
  };
  const onViewportMove = (): void => {
    if (session !== undefined) {
      session.top = readTop(session.anchor);
    }
  };

  document.addEventListener('pointerdown', onPointerDown, {capture: true});
  document.addEventListener('pointerup', onRelease, {capture: true});
  document.addEventListener('pointercancel', onCancel, {capture: true});
  document.addEventListener('input', onInput, {capture: true});
  window.addEventListener('scroll', onScroll, {passive: true});
  window.addEventListener('blur', onRelease);
  document.addEventListener('visibilitychange', onRelease);
  window.visualViewport?.addEventListener('resize', onViewportMove);
  window.visualViewport?.addEventListener('scroll', onViewportMove);
  return () => {
    end('retired');
    document.removeEventListener('pointerdown', onPointerDown, {capture: true});
    document.removeEventListener('pointerup', onRelease, {capture: true});
    document.removeEventListener('pointercancel', onCancel, {capture: true});
    document.removeEventListener('input', onInput, {capture: true});
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('blur', onRelease);
    document.removeEventListener('visibilitychange', onRelease);
    window.visualViewport?.removeEventListener('resize', onViewportMove);
    window.visualViewport?.removeEventListener('scroll', onViewportMove);
  };
}
