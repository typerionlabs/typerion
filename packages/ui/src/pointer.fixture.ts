import {onTestFinished} from 'vitest';
import {cdp} from 'vitest/browser';

/*
 * Types.
 */

/** A point in the test page's own CSS pixels, as `getBoundingClientRect` gives. */
export type PagePoint = {x: number; y: number};

/*
 * Constants.
 */

/** How many moves a drag or a swipe takes between its ends, enough for a browser to follow it. */
const MOVE_STEPS = 8;

/*
 * Helpers.
 */

/** The point `along` of the way across `element`, from its left edge, at its middle height. */
export function computePointAlong(element: Element, along: number): PagePoint {
  const box = element.getBoundingClientRect();
  return {x: box.left + along * box.width, y: box.top + box.height / 2};
}

/**
 * Makes the browser a touch screen, with a coarse pointer that media emulation alone can't give, until
 * the test ends.
 * @sideEffect Turns on touch emulation.
 */
export async function emulateTouchScreen(): Promise<void> {
  await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 1});
  onTestFinished(async () => {
    await cdp().send('Emulation.setTouchEmulationEnabled', {enabled: false});
  });
}

/** The box a finger's reach past `element`'s face gives it, its `::after`, as width and height in pixels. */
export function readTouchReach(element: Element): {width: number; height: number} {
  const reach = getComputedStyle(element, '::after');
  return {width: Number.parseFloat(reach.width), height: Number.parseFloat(reach.height)};
}

/**
 * Drags a mouse with its left button held from `from` to `to`.
 * @sideEffect Dispatches mouse events to the page.
 */
export async function dragMouse(from: PagePoint, to: PagePoint): Promise<void> {
  await pressMouse(from);
  for (const point of computeSteps(from, to)) {
    await cdp().send('Input.dispatchMouseEvent', {type: 'mouseMoved', ...point, button: 'left', buttons: 1});
  }
  await releaseMouse(to);
}

/**
 * Moves the pointer without pressing, including over an inert page behind an overlay.
 * @sideEffect Dispatches a mouse event to the page.
 */
export async function moveMouse(point: PagePoint): Promise<void> {
  await cdp().send('Input.dispatchMouseEvent', {type: 'mouseMoved', ...toScreen(point)});
}

/**
 * Rests the mouse on `element`'s middle. A test that moves the mouse here hovers here too, never with
 * Playwright's hover, which keeps a pointer of its own that these moves leave behind, so its hover can
 * go unseen.
 * @sideEffect Dispatches a mouse event to the page.
 */
export async function hoverMouse(element: Element): Promise<void> {
  await moveMouse(computePointAlong(element, 1 / 2));
}

/**
 * Moves a mouse to `point` and holds its left button down there.
 * @sideEffect Dispatches mouse events to the page.
 */
export async function pressMouse(point: PagePoint): Promise<void> {
  const start = toScreen(point);
  await cdp().send('Input.dispatchMouseEvent', {type: 'mouseMoved', ...start});
  await cdp().send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    ...start,
    button: 'left',
    clickCount: 1
  });
}

/**
 * Lets a held left mouse button go at `point`.
 * @sideEffect Dispatches a mouse event to the page.
 */
export async function releaseMouse(point: PagePoint): Promise<void> {
  await cdp().send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    ...toScreen(point),
    button: 'left',
    clickCount: 1
  });
}

/**
 * Taps the middle of `element` with a finger, as a touch screen does.
 * @sideEffect Dispatches touch events to the page.
 */
export async function tapFinger(element: Element): Promise<void> {
  const point = toScreen(computePointAlong(element, 1 / 2));
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point]});
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
}

/**
 * Moves one finger from `from` to `to`, as a swipe or a thumb's drag does.
 * @sideEffect Dispatches touch events to the page.
 */
export async function swipeFinger(from: PagePoint, to: PagePoint): Promise<void> {
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [toScreen(from)]});
  for (const point of computeSteps(from, to)) {
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [point]});
  }
  await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
}

/** The points a move passes through after `from`, in the browser window's pixels, ending at `to`. */
function computeSteps(from: PagePoint, to: PagePoint): PagePoint[] {
  return Array.from({length: MOVE_STEPS}, (_, index) => {
    const along = (index + 1) / MOVE_STEPS;
    return toScreen({x: from.x + along * (to.x - from.x), y: from.y + along * (to.y - from.y)});
  });
}

/** The test page sits in a scaled frame of the runner's window, which input events are aimed at. */
function toScreen(point: PagePoint): PagePoint {
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
  return {x: (frame?.left ?? 0) + point.x * scale, y: (frame?.top ?? 0) + point.y * scale};
}
