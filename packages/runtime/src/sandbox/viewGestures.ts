/*
 * A view's 3D surface on a phone and with a wheel, whichever library turns it. Camera controls such
 * as three.js's take every touch on their canvas (`touch-action: none`) and every turn of the wheel,
 * so a model as tall as the screen traps a reader scrolling past it. The view takes the gesture first,
 * as `<model-viewer>` does with `touch-action="pan-y"`:
 *
 * - One finger turns the model when its first move is sideways, and scrolls the page when it is
 *   upright. Once decided, a gesture keeps its mode to the end. Two fingers zoom the model.
 * - A plain wheel scrolls the page, and Ctrl or ⌘ with the wheel zooms the model, as a chart's does,
 *   with the same hint. WebKit scrolls nothing from a WebGL canvas that has a wheel listener able to
 *   cancel, which every camera control adds, so there a plain wheel only leaves the model as it is.
 *
 * A surface is an element a library set `touch-action: none` on inline, which every camera control
 * does to the element it listens on. An author's own `touch-action: none` in CSS, for a canvas they
 * steer themselves, is left as it is.
 */

import {PRESS_SLOP} from '#/sandbox/display/chartPicking.ts';
import {computeWheelHint, createGestureHint, GESTURE_HINT_CSS} from '#/sandbox/gestureHint.ts';
import type {ViewWindow} from '#/sandbox/views.ts';

/*
 * Types.
 */

/** What a finger on a surface turned out to be, which holds until it lifts. */
type TouchMode = 'undecided' | 'turn' | 'scroll';

type TouchTrack = {
  readonly x: number;
  readonly y: number;
  /** A finger the library never heard go down, so it hears nothing of it. */
  readonly isHidden: boolean;
  mode: TouchMode;
};

/*
 * Constants.
 */

const VIEW_GESTURES_CSS = `${GESTURE_HINT_CSS}
[data-gesture-hint] { position: fixed; }`;

/*
 * Helpers.
 */

/**
 * Takes touches and wheel turns over `view`'s 3D surfaces before their library hears them. Call after
 * each mount, since writing a view's document clears its listeners.
 * @sideEffect Adds listeners and an observer to the view's document.
 */
export function attachViewGestures(view: {readonly window: ViewWindow; readonly document: Document}): void {
  const {window: viewWindow, document: viewDocument} = view;
  const center = {x: 0, y: 0};
  // The hint and its look join the view only once a model there zooms, so a view without one keeps
  // just the author's own elements.
  const hint: {show: ((text: string) => void) | undefined} = {show: undefined};
  const surfaces = new WeakSet<Element>();
  const zoomable = new WeakMap<Element, boolean>();
  const tracks = new Map<number, TouchTrack>();
  // Our own wheel, handed to the library in place of the reader's, passes straight through.
  const handedOn = new WeakSet<Event>();

  function adopt(element: HTMLElement): void {
    if (element.style.touchAction !== 'none') {
      return;
    }
    // Upright swipes go to the browser, so it scrolls the page itself, with its own momentum.
    element.style.touchAction = 'pan-y';
    surfaces.add(element);
    element.addEventListener('touchmove', holdPage, {passive: false});
    // On the surface, not the window: WebKit keeps a frame's wheel from scrolling the page at all
    // while its window has a wheel listener that can cancel. Capture runs it before the library's.
    element.addEventListener('wheel', onWheel, {capture: true, passive: false});
    loosenAncestors(element, viewWindow);
  }

  function findSurface(target: EventTarget | null): HTMLElement | undefined {
    const node = target as Node | null;
    if (node === null) {
      return undefined;
    }
    if (surfaces.has(node as Element)) {
      return node as HTMLElement;
    }
    return findSurface(node.parentNode);
  }

  /** Keeps a touch that turns or zooms the model from scrolling the page, which iOS does mid-gesture. */
  function holdPage(event: TouchEvent): void {
    if (event.touches.length > 1 || [...tracks.values()].some(track => track.mode === 'turn')) {
      event.preventDefault();
    }
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.pointerType !== 'touch') {
      return;
    }
    if (findSurface(event.target) === undefined) {
      return;
    }
    if ([...tracks.values()].some(track => track.mode === 'scroll')) {
      // The page is scrolling under the first finger, so a second one doesn't reach the model.
      event.stopImmediatePropagation();
      tracks.set(event.pointerId, {x: event.clientX, y: event.clientY, isHidden: true, mode: 'scroll'});
      return;
    }
    // A second finger zooms, and turns the first one's gesture into the model's too.
    const mode: TouchMode = tracks.size > 0 ? 'turn' : 'undecided';
    for (const track of tracks.values()) {
      track.mode = 'turn';
    }
    tracks.set(event.pointerId, {x: event.clientX, y: event.clientY, isHidden: false, mode});
  }

  function onPointerMove(event: PointerEvent): void {
    const track = tracks.get(event.pointerId);
    if (track === undefined || track.mode === 'turn') {
      return;
    }
    if (track.isHidden) {
      event.stopImmediatePropagation();
      return;
    }
    if (track.mode === 'undecided') {
      const dx = Math.abs(event.clientX - track.x);
      const dy = Math.abs(event.clientY - track.y);
      if (Math.max(dx, dy) >= PRESS_SLOP) {
        track.mode = dy > dx ? 'scroll' : 'turn';
      }
    }
    // Until the gesture is decided, and for the whole of a scroll, the model holds still.
    if (track.mode !== 'turn') {
      event.stopImmediatePropagation();
    }
  }

  function onPointerEnd(event: PointerEvent): void {
    const track = tracks.get(event.pointerId);
    tracks.delete(event.pointerId);
    // A finger the library heard go down is heard lifting, so it never holds a drag open.
    if (track?.isHidden === true) {
      event.stopImmediatePropagation();
    }
  }

  function onWheel(event: WheelEvent): void {
    if (handedOn.has(event)) {
      return;
    }
    const surface = event.currentTarget as HTMLElement;
    event.stopImmediatePropagation();
    if (event.ctrlKey || event.metaKey) {
      // Libraries zoom on a plain wheel and read Ctrl or ⌘ as something else, so they hear a plain one.
      if (handWheel(event, event.deltaX, event.deltaY)) {
        event.preventDefault();
        zoomable.set(surface, true);
      }
      return;
    }
    // A plain wheel scrolls the page. A model that zooms says how, once, the first time it's asked.
    if (!zoomable.has(surface)) {
      zoomable.set(surface, handWheel(event, 0, 0));
    }
    if (zoomable.get(surface) === true) {
      const box = surface.getBoundingClientRect();
      center.x = box.left + box.width / 2;
      center.y = box.top + box.height / 2;
      hint.show ??= createViewHint(viewDocument, () => center);
      hint.show(computeWheelHint('model'));
    }
  }

  /** True when the library took a plain wheel like `event`, moved by `deltaX` and `deltaY`. */
  function handWheel(event: WheelEvent, deltaX: number, deltaY: number): boolean {
    const plain = new viewWindow.WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: event.clientX,
      clientY: event.clientY,
      screenX: event.screenX,
      screenY: event.screenY,
      deltaX,
      deltaY,
      deltaMode: event.deltaMode
    });
    handedOn.add(plain);
    event.target?.dispatchEvent(plain);
    return plain.defaultPrevented;
  }

  new viewWindow.MutationObserver(records => {
    for (const record of records) {
      adopt(record.target as HTMLElement);
    }
  }).observe(viewDocument.body, {attributes: true, attributeFilter: ['style'], subtree: true});
  for (const element of viewDocument.body.querySelectorAll<HTMLElement>('[style]')) {
    adopt(element);
  }
  viewWindow.addEventListener('pointerdown', onPointerDown, {capture: true});
  viewWindow.addEventListener('pointermove', onPointerMove, {capture: true});
  viewWindow.addEventListener('pointerup', onPointerEnd, {capture: true});
  viewWindow.addEventListener('pointercancel', onPointerEnd, {capture: true});
}

/**
 * The wheel's hint, over the model at `readCenter`, in the chart's look.
 * @sideEffect Adds the hint and its stylesheet to the view's document. Returns how to show it.
 */
function createViewHint(
  viewDocument: Document,
  readCenter: () => {readonly x: number; readonly y: number}
): (text: string) => void {
  const style = viewDocument.createElement('style');
  style.textContent = VIEW_GESTURES_CSS;
  viewDocument.head.append(style);
  return createGestureHint(viewDocument.body, readCenter);
}

/**
 * Lets upright swipes through an author's element around a surface that blocked every touch, which
 * they wrote for the camera control. A browser allows only the touch actions every element up to the
 * scrolling one allows.
 * @sideEffect Writes the inline `touch-action` of those elements.
 */
function loosenAncestors(surface: HTMLElement, viewWindow: ViewWindow): void {
  const parent = surface.parentElement;
  if (parent === null) {
    return;
  }
  if (viewWindow.getComputedStyle(parent).touchAction === 'none') {
    parent.style.touchAction = 'pan-y';
  }
  loosenAncestors(parent, viewWindow);
}
