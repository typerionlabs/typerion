import {afterEach, expect, test, vi} from 'vite-plus/test';

import {attachViewGestures} from '#/sandbox/viewGestures.ts';
import type {ViewWindow} from '#/sandbox/views.ts';

/*
 * Types.
 */

type View = {readonly window: ViewWindow; readonly document: Document; readonly surface: HTMLCanvasElement};

/*
 * Constants.
 */

/** Past the press slop, so a finger's first move decides its gesture. */
const DECIDING_MOVE = 20;

const frames: HTMLIFrameElement[] = [];

/*
 * Tests.
 */

afterEach(() => {
  for (const frame of frames.splice(0)) {
    frame.remove();
  }
});

test("a camera control's surface lets upright swipes through, and so does the author's box around it", async () => {
  const view = await openView({boxTouchAction: 'none'});

  expect(view.surface.style.touchAction).toBe('pan-y');
  expect(view.surface.parentElement?.style.touchAction).toBe('pan-y');
});

test('a finger whose first move is upright scrolls the page and never turns the model', async () => {
  const view = await openView();
  const heard = listenAsLibrary(view, 'pointermove');

  touch(view, 'pointerdown', 1, {x: 100, y: 100});
  touch(view, 'pointermove', 1, {x: 102, y: 100 + DECIDING_MOVE});
  touch(view, 'pointermove', 1, {x: 140, y: 100 + DECIDING_MOVE});

  expect(heard).not.toHaveBeenCalled();
});

test('a finger whose first move is sideways turns the model to the end of the gesture', async () => {
  const view = await openView();
  const heard = listenAsLibrary(view, 'pointermove');

  touch(view, 'pointerdown', 1, {x: 100, y: 100});
  touch(view, 'pointermove', 1, {x: 100 + DECIDING_MOVE, y: 102});
  touch(view, 'pointermove', 1, {x: 100 + DECIDING_MOVE, y: 160});

  expect(heard).toHaveBeenCalledTimes(2);
});

test('a second finger zooms the model, and the first finger moves it too', async () => {
  const view = await openView();
  const heard = listenAsLibrary(view, 'pointermove');

  touch(view, 'pointerdown', 1, {x: 100, y: 100});
  touch(view, 'pointerdown', 2, {x: 200, y: 200});
  touch(view, 'pointermove', 1, {x: 100, y: 100 + DECIDING_MOVE});
  touch(view, 'pointermove', 2, {x: 200, y: 200 - DECIDING_MOVE});

  expect(heard).toHaveBeenCalledTimes(2);
});

test('a plain wheel scrolls past a model that zooms, and says how to zoom it', async () => {
  const view = await openView();
  const heard = listenAsLibrary(view, 'wheel', event => event.preventDefault());

  const wheel = spin(view, {deltaY: 120});

  expect(heard.mock.calls.map(([event]) => (event as WheelEvent).deltaY)).toEqual([0]);
  expect(wheel.defaultPrevented).toBe(false);
  const hint = view.document.querySelector('[data-gesture-hint]');
  expect(hint?.textContent).toMatch(/^Use (?:⌘|Ctrl) \+ scroll to zoom the model$/);
  expect(hint?.getAttribute('role')).toBe('status');
});

test('Ctrl or ⌘ with the wheel zooms the model, handed on as the plain wheel its library reads', async () => {
  const view = await openView();
  const heard = listenAsLibrary(view, 'wheel', event => event.preventDefault());

  const wheel = spin(view, {deltaY: 120, ctrlKey: true});

  const handed = heard.mock.calls.map(([event]) => event as WheelEvent);
  expect(handed.map(event => [event.deltaY, event.ctrlKey])).toEqual([[120, false]]);
  expect(wheel.defaultPrevented).toBe(true);
  expect(view.document.querySelector('[data-gesture-hint]')).toBeNull();
});

/*
 * Helpers.
 */

/**
 * A view whose canvas a camera control has claimed, as three.js's OrbitControls does.
 * @sideEffect Adds a frame to the page.
 */
async function openView(options: {readonly boxTouchAction?: 'none'} = {}): Promise<View> {
  const frame = document.createElement('iframe');
  frames.push(frame);
  document.body.append(frame);
  const viewWindow = frame.contentWindow as ViewWindow;
  const viewDocument = viewWindow.document;
  viewDocument.body.innerHTML = '<div><canvas width="200" height="200"></canvas></div>';
  const surface = viewDocument.querySelector('canvas')!;
  if (options.boxTouchAction !== undefined) {
    surface.parentElement!.style.cssText = `touch-action: ${options.boxTouchAction}`;
  }
  attachViewGestures({window: viewWindow, document: viewDocument});
  surface.style.touchAction = 'none';
  // The observer that adopts the surface reports after this task's microtasks.
  await Promise.resolve();
  return {window: viewWindow, document: viewDocument, surface};
}

/** A listener on the surface, where a camera control listens. */
function listenAsLibrary(
  view: View,
  type: 'pointermove' | 'wheel',
  answer: (event: Event) => void = () => undefined
) {
  const heard = vi.fn(answer);
  view.surface.addEventListener(type, heard);
  return heard;
}

/** @sideEffect Dispatches a finger's pointer event on the surface. */
function touch(
  view: View,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  pointerId: number,
  at: {readonly x: number; readonly y: number}
): void {
  view.surface.dispatchEvent(
    new view.window.PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerType: 'touch',
      pointerId,
      clientX: at.x,
      clientY: at.y
    })
  );
}

/** @sideEffect Dispatches a wheel turn on the surface. Returns it, to read whether it was taken. */
function spin(view: View, init: {readonly deltaY: number; readonly ctrlKey?: boolean}): WheelEvent {
  const wheel = new view.window.WheelEvent('wheel', {bubbles: true, cancelable: true, ...init});
  view.surface.dispatchEvent(wheel);
  return wheel;
}
