import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {createPackageGlobals} from '#/sandbox/packageGlobals.ts';

/*
 * Constants.
 */

const NO_OWNER = (): undefined => undefined;

/** Each test's frames, removed after it. */
const frames: HTMLIFrameElement[] = [];

/*
 * Tests.
 */

afterEach(() => {
  for (const frame of frames.splice(0)) {
    frame.remove();
  }
});

describe('createPackageGlobals', () => {
  test("a listener on the runtime's window or document hears a view's events, added before or after the view", () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const globals = createPackageGlobals(runtime, NO_OWNER);
    const early = vi.fn();
    const late = vi.fn();

    runtime.addEventListener('pointerup', early);
    globals.attach(view);
    runtime.document.addEventListener('click', late);
    view.dispatchEvent(new view.Event('pointerup'));
    view.document.body.dispatchEvent(new view.Event('click', {bubbles: true}));

    expect(early).toHaveBeenCalledOnce();
    expect(late.mock.calls[0]?.[0]).toHaveProperty('target', view.document.body);
  });

  test('a listener a package removes hears nothing more from a view', () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const globals = createPackageGlobals(runtime, NO_OWNER);
    const listener = vi.fn();
    globals.attach(view);

    runtime.addEventListener('keydown', listener);
    runtime.removeEventListener('keydown', listener);
    view.dispatchEvent(new view.Event('keydown'));

    expect(listener).not.toHaveBeenCalled();
  });

  test('keeps one listener per type and phase, as the browser does, so a duplicate add then remove leaves none', () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const globals = createPackageGlobals(runtime, NO_OWNER);
    const listener = vi.fn();

    runtime.addEventListener('keydown', listener);
    runtime.addEventListener('keydown', listener);
    runtime.removeEventListener('keydown', listener);
    globals.attach(view);
    view.dispatchEvent(new view.Event('keydown'));

    expect(listener).not.toHaveBeenCalled();
  });

  test('a `once` listener is heard once in all, across views and a view mounted again', () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const other = addWindow('shown');
    const globals = createPackageGlobals(runtime, NO_OWNER);
    const listener = vi.fn();
    runtime.addEventListener('click', listener, {once: true});
    globals.attach(view);
    globals.attach(other);

    view.dispatchEvent(new view.Event('click'));
    globals.attach(view);
    view.dispatchEvent(new view.Event('click'));
    other.dispatchEvent(new other.Event('click'));

    expect(listener).toHaveBeenCalledOnce();
  });

  test('an aborted signal, or the end of the run that added it, removes a listener from every view', () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const disposers: (() => void)[] = [];
    const owner = {isRunning: true};
    const globals = createPackageGlobals(runtime, () =>
      owner.isRunning ? (dispose: () => void) => disposers.push(dispose) : undefined
    );
    globals.attach(view);
    const owned = vi.fn();
    const signalled = vi.fn();
    const controller = new AbortController();

    runtime.addEventListener('pointerdown', owned);
    owner.isRunning = false;
    runtime.addEventListener('pointerdown', signalled, {signal: controller.signal});
    controller.abort();
    for (const dispose of disposers) {
      dispose();
    }
    view.dispatchEvent(new view.Event('pointerdown'));
    globals.attach(view);
    view.dispatchEvent(new view.Event('pointerdown'));

    expect([owned.mock.calls.length, signalled.mock.calls.length]).toEqual([0, 0]);
  });

  test('an animation frame asked of a hidden runtime runs once, as a view paints', async () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    createPackageGlobals(runtime, NO_OWNER).attach(view);
    const callback = vi.fn();

    runtime.requestAnimationFrame(callback);
    await waitForFrames(view, 3);

    expect(callback).toHaveBeenCalledOnce();
  });

  test("a ResizeObserver made in the runtime reports an element in a view, from the view's window", async () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const box = view.document.createElement('div');
    box.style.width = '40px';
    view.document.body.append(box);
    createPackageGlobals(runtime, NO_OWNER);

    const reported = new Promise<number>(resolve => {
      new runtime.ResizeObserver(entries => resolve(entries[0]?.contentRect.width ?? 0)).observe(box);
    });

    expect(await reported).toBe(40);
  });
});

/*
 * Helpers.
 */

/**
 * A same-origin frame's window, hidden as the runtime's frame is, or shown as a view's.
 * @sideEffect Adds a frame to the page, removed after the test.
 */
function addWindow(visibility: 'hidden' | 'shown'): Window & typeof globalThis {
  const frame = document.createElement('iframe');
  if (visibility === 'hidden') {
    frame.style.display = 'none';
  }
  document.body.append(frame);
  frames.push(frame);
  const frameWindow = frame.contentWindow;
  if (frameWindow === null) {
    throw new Error('A frame on the page has a window.');
  }
  return frameWindow as Window & typeof globalThis;
}

function waitForFrames(target: Window, count: number): Promise<void> {
  return new Promise(resolve => {
    const step = (left: number): void => {
      if (left === 0) {
        resolve();
        return;
      }
      target.requestAnimationFrame(() => step(left - 1));
    };
    step(count);
  });
}
