import {describe, expect, test, vi} from 'vite-plus/test';

import {attachSvgZoom} from '#/sandbox/display/svgZoom.ts';
import type {ChartLimits, ChartRedraw} from '#/schemas/displays.ts';

/*
 * Types.
 */

type TouchPoint = Pick<Touch, 'identifier' | 'target' | 'clientX' | 'clientY'>;

/*
 * Constants.
 */

const ZOOM = {
  box: {left: 10, top: 10, width: 80, height: 80},
  x: {kind: 'continuous', domain: [0, 10], range: [10, 90], scale: 'linear'},
  y: {kind: 'continuous', domain: [1, 100], range: [90, 10], scale: 'log'},
  isZoomed: false
} as const satisfies ChartRedraw['zoom'];

/*
 * Tests.
 */

describe('attachSvgZoom', () => {
  test('leaves plain wheel to the page and zooms linear and log axes around the actual SVG screen point', () => {
    vi.useFakeTimers();
    const root = createRoot();
    const onLimits = vi.fn<(limits: ChartLimits | undefined) => void>();
    const showHint = vi.fn();
    const driver = attachSvgZoom(root, ZOOM, {onLimits, showHint, isPicked: false});
    try {
      const plain = new WheelEvent('wheel', {cancelable: true});
      root.dispatchEvent(plain);
      expect(plain.defaultPrevented).toBe(false);
      expect(showHint).toHaveBeenCalledOnce();
      const wheel = new WheelEvent('wheel', {
        cancelable: true,
        ctrlKey: true,
        deltaY: -Math.log(2) / 0.01,
        clientX: 80,
        clientY: 80
      });
      root.dispatchEvent(wheel);
      expect(wheel.defaultPrevented).toBe(true);
      vi.advanceTimersByTime(60);
      const limits = onLimits.mock.calls[0]?.[0];
      expect(limits?.x?.[0]).toBeCloseTo(1.25);
      expect(limits?.x?.[1]).toBeCloseTo(6.25);
      expect(limits?.y?.[0]).toBeCloseTo(Math.sqrt(10));
      expect(limits?.y?.[1]).toBeCloseTo(10 * Math.sqrt(10));
    } finally {
      driver.release();
      root.remove();
      vi.useRealTimers();
    }
  });

  test('keeps one finger scrolling and uses two fingers to pinch', () => {
    vi.useFakeTimers();
    const root = createRoot();
    const onLimits = vi.fn<(limits: ChartLimits | undefined) => void>();
    const showHint = vi.fn();
    const driver = attachSvgZoom(root, ZOOM, {onLimits, showHint, isPicked: false});
    try {
      const first = touch(root, 80, 80);
      dispatchTouch(root, 'touchstart', [first]);
      expect(dispatchTouch(root, 'touchmove', [touch(root, 100, 80)]).defaultPrevented).toBe(false);
      expect(showHint).toHaveBeenCalledWith('Use two fingers to move the chart');
      expect(dispatchTouch(root, 'touchstart', [first, touch(root, 160, 80, 1)]).defaultPrevented).toBe(true);
      expect(
        dispatchTouch(root, 'touchmove', [touch(root, 40, 80), touch(root, 200, 80, 1)]).defaultPrevented
      ).toBe(true);
      vi.advanceTimersByTime(60);
      expect(onLimits.mock.calls[0]?.[0]?.x).toEqual([2.5, 7.5]);
    } finally {
      driver.release();
      root.remove();
      vi.useRealTimers();
    }
  });

  test('two fingers pan together and cancellation ends the gesture even with two touches remaining', () => {
    vi.useFakeTimers();
    const root = createRoot();
    const onLimits = vi.fn<(limits: ChartLimits | undefined) => void>();
    const driver = attachSvgZoom(root, ZOOM, {onLimits, showHint: () => {}, isPicked: false});
    try {
      const first = touch(root, 80, 80);
      const second = touch(root, 160, 80, 1);
      dispatchTouch(root, 'touchstart', [first, second]);
      const moved = [touch(root, 96, 80), touch(root, 176, 80, 1)];
      dispatchTouch(root, 'touchmove', moved);
      vi.advanceTimersByTime(60);
      expect(onLimits.mock.calls[0]?.[0]?.x).toEqual([-1, 9]);
      dispatchTouch(root, 'touchcancel', moved);
      dispatchTouch(root, 'touchmove', [touch(root, 112, 80), touch(root, 192, 80, 1)]);
      vi.advanceTimersByTime(60);
      expect(onLimits).toHaveBeenCalledOnce();
    } finally {
      driver.release();
      root.remove();
      vi.useRealTimers();
    }
  });

  test('ignores coincident touch points instead of sending invalid limits', () => {
    vi.useFakeTimers();
    const root = createRoot();
    const onLimits = vi.fn<(limits: ChartLimits | undefined) => void>();
    const driver = attachSvgZoom(root, ZOOM, {onLimits, showHint: () => {}, isPicked: false});
    try {
      dispatchTouch(root, 'touchstart', [touch(root, 100, 80), touch(root, 100, 80, 1)]);
      dispatchTouch(root, 'touchmove', [touch(root, 90, 80), touch(root, 110, 80, 1)]);
      dispatchTouch(root, 'touchstart', [touch(root, 90, 80), touch(root, 110, 80, 1)]);
      dispatchTouch(root, 'touchmove', [touch(root, 100, 80), touch(root, 100, 80, 1)]);
      vi.advanceTimersByTime(60);
      expect(onLimits).not.toHaveBeenCalled();
    } finally {
      driver.release();
      root.remove();
      vi.useRealTimers();
    }
  });

  test('modifier drag pans a picked chart and keyboard zoom uses the updated range', () => {
    vi.useFakeTimers();
    const root = createRoot();
    const onLimits = vi.fn<(limits: ChartLimits | undefined) => void>();
    const driver = attachSvgZoom(root, ZOOM, {onLimits, showHint: () => {}, isPicked: true});
    const point = (x: number) => ({
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: x,
      clientY: 80,
      ctrlKey: true
    });
    try {
      root.dispatchEvent(new PointerEvent('pointerdown', {...point(100), bubbles: true}));
      window.dispatchEvent(new PointerEvent('pointermove', point(116)));
      window.dispatchEvent(new PointerEvent('pointerup', point(116)));
      vi.advanceTimersByTime(60);
      expect(onLimits.mock.calls[0]?.[0]?.x).toEqual([-1, 9]);
      const key = new KeyboardEvent('keydown', {key: '+', bubbles: true, cancelable: true});
      root.dispatchEvent(key);
      expect(key.defaultPrevented).toBe(true);
      vi.advanceTimersByTime(60);
      expect(onLimits.mock.calls[1]?.[0]?.x).toEqual([0, 8]);
    } finally {
      driver.release();
      root.remove();
      vi.useRealTimers();
    }
  });

  test('reserves plain drags for picking and reset cancels a queued pan', () => {
    vi.useFakeTimers();
    const root = createRoot();
    const onLimits = vi.fn<(limits: ChartLimits | undefined) => void>();
    const driver = attachSvgZoom(root, ZOOM, {onLimits, showHint: () => {}, isPicked: true});
    const point = (x: number, ctrlKey = false) => ({
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: x,
      clientY: 80,
      ctrlKey
    });
    try {
      root.dispatchEvent(new PointerEvent('pointerdown', {...point(100), bubbles: true}));
      window.dispatchEvent(new PointerEvent('pointermove', point(120)));
      vi.advanceTimersByTime(60);
      expect(onLimits).not.toHaveBeenCalled();
      root.dispatchEvent(new PointerEvent('pointerdown', {...point(100, true), bubbles: true}));
      window.dispatchEvent(new PointerEvent('pointermove', point(120, true)));
      void driver.reset();
      window.dispatchEvent(new PointerEvent('pointermove', point(140, true)));
      vi.advanceTimersByTime(60);
      expect(onLimits).toHaveBeenCalledExactlyOnceWith(undefined);
    } finally {
      driver.release();
      root.remove();
      vi.useRealTimers();
    }
  });

  test('a cancelled pointer cannot continue panning', () => {
    vi.useFakeTimers();
    const root = createRoot();
    const onLimits = vi.fn<(limits: ChartLimits | undefined) => void>();
    const driver = attachSvgZoom(root, ZOOM, {onLimits, showHint: () => {}, isPicked: false});
    const point = (x: number) => ({pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: 80});
    try {
      root.dispatchEvent(new PointerEvent('pointerdown', {...point(100), bubbles: true}));
      window.dispatchEvent(new PointerEvent('pointercancel', point(100)));
      window.dispatchEvent(new PointerEvent('pointermove', point(120)));
      vi.advanceTimersByTime(60);
      expect(onLimits).not.toHaveBeenCalled();
    } finally {
      driver.release();
      root.remove();
      vi.useRealTimers();
    }
  });

  test('release removes owned listeners, style and attribute and cancels pending keyboard work', () => {
    vi.useFakeTimers();
    const root = createRoot();
    root.setAttribute('data-zoom', 'previous');
    const styles = document.head.querySelectorAll('style').length;
    const onLimits = vi.fn<(limits: ChartLimits | undefined) => void>();
    const driver = attachSvgZoom(root, ZOOM, {onLimits, showHint: () => {}, isPicked: false});
    try {
      root.dispatchEvent(new KeyboardEvent('keydown', {key: '+', bubbles: true, cancelable: true}));
      driver.release();
      driver.release();
      root.dispatchEvent(new KeyboardEvent('keydown', {key: '+', bubbles: true, cancelable: true}));
      void driver.reset();
      vi.advanceTimersByTime(60);
      expect(onLimits).not.toHaveBeenCalled();
      expect(root.getAttribute('data-zoom')).toBe('previous');
      expect(document.head.querySelectorAll('style')).toHaveLength(styles);
    } finally {
      driver.release();
      root.remove();
      vi.useRealTimers();
    }
  });
});

/*
 * Helpers.
 */

function createRoot(): HTMLElement {
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;left:20px;top:30px;width:200px;height:100px';
  root.innerHTML =
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 100 100" preserveAspectRatio="none" style="display:block"></svg>';
  document.body.append(root);
  return root;
}

function touch(root: Element, x: number, y: number, identifier = 0): TouchPoint {
  return {target: root, clientX: x, clientY: y, identifier};
}

function dispatchTouch(root: Element, type: string, touches: readonly TouchPoint[]): Event {
  const event = Object.assign(new Event(type, {bubbles: true, cancelable: true}), {
    touches,
    changedTouches: touches
  });
  root.dispatchEvent(event);
  return event;
}
