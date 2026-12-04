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
  test("computed styles follow a view's theme from a hidden runtime, including pseudo-elements", () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const style = view.document.createElement('style');
    style.textContent = `
      :root { color-scheme: light; --ink: light-dark(rgb(97, 101, 108), rgb(164, 169, 174)); }
      span { color: var(--ink); }
      span::before { content: ''; color: inherit; }
    `;
    view.document.head.append(style);
    const mark = runtime.document.createElement('span');
    view.document.body.append(mark);
    createPackageGlobals(runtime, NO_OWNER);

    expect(runtime.getComputedStyle(mark).color).toBe('rgb(97, 101, 108)');
    expect(runtime.getComputedStyle(mark, '::before').color).toBe('rgb(97, 101, 108)');
    view.document.documentElement.style.colorScheme = 'dark';
    expect(runtime.getComputedStyle(mark).color).toBe('rgb(164, 169, 174)');
  });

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

  test('a detached view receives neither existing nor future mirrored listeners', () => {
    const runtime = addWindow('hidden');
    const gone = addWindow('shown');
    const kept = addWindow('shown');
    const globals = createPackageGlobals(runtime, NO_OWNER);
    const early = vi.fn();
    const late = vi.fn();
    globals.attach(gone);
    globals.attach(kept);
    runtime.addEventListener('keydown', early);

    globals.detach(gone);
    runtime.addEventListener('keydown', late);
    gone.dispatchEvent(new gone.Event('keydown'));
    expect(early).not.toHaveBeenCalled();
    expect(late).not.toHaveBeenCalled();
    kept.dispatchEvent(new kept.Event('keydown'));
    expect(early).toHaveBeenCalledOnce();
    expect(late).toHaveBeenCalledOnce();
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

  test('retiring a run cancels its queued frames in every window without cancelling another cell', () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const other = addWindow('shown');
    const queues = [runtime, view, other].map(fakeAnimationFrames);
    const retired = createRunOwner();
    const live = createRunOwner();
    const body = {owner: retired.addDisposer as typeof retired.addDisposer | undefined};
    const globals = createPackageGlobals(runtime, () => body.owner);
    globals.attach(view);
    globals.attach(other);
    const gone = vi.fn();
    const kept = vi.fn();

    runtime.requestAnimationFrame(gone);
    const late = queues.flatMap(queue => [...queue.pending.values()]);
    body.owner = live.addDisposer;
    runtime.requestAnimationFrame(kept);
    body.owner = undefined;
    retired.dispose();
    expect(queues.map(queue => queue.pending.size)).toEqual([1, 1, 1]);
    for (const callback of late) {
      callback(0);
    }
    for (const queue of queues) {
      queue.paint();
    }

    expect(gone).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledOnce();
    expect(queues.map(queue => queue.pending.size)).toEqual([0, 0, 0]);
    live.dispose();
  });

  test('a settled hidden cell pauses its pending frame while another cell paints, then resumes it once', () => {
    const runtime = addWindow('shown');
    const view = addWindow('shown');
    const queues = [runtime, view].map(fakeAnimationFrames);
    const hidden = createRunOwner();
    const visible = createRunOwner();
    const body = {owner: hidden.addDisposer};
    const globals = createPackageGlobals(runtime, () => body.owner);
    globals.attach(view);
    const suspended = vi.fn();
    const painted = vi.fn();
    runtime.requestAnimationFrame(suspended);
    const late = queues.flatMap(queue => [...queue.pending.values()]);

    globals.setVisibility(hidden.addDisposer, 'hidden');
    body.owner = visible.addDisposer;
    runtime.requestAnimationFrame(painted);
    for (const callback of late) {
      callback(0);
    }
    for (const queue of queues) {
      queue.paint();
    }
    expect(suspended).not.toHaveBeenCalled();
    expect(painted).toHaveBeenCalledOnce();

    globals.setVisibility(hidden.addDisposer, 'visible');
    for (const queue of queues) {
      queue.paint();
    }
    expect(suspended).toHaveBeenCalledOnce();
    hidden.dispose();
    visible.dispose();
  });

  test('shared hidden frames stay available until every pending run settles or is disposed', () => {
    const runtime = addWindow('shown');
    const queue = fakeAnimationFrames(runtime);
    const hidden = createRunOwner();
    const first = createRunOwner();
    const second = createRunOwner();
    const globals = createPackageGlobals(runtime, () => hidden.addDisposer);
    const chain = vi.fn(() => runtime.requestAnimationFrame(chain));
    globals.setVisibility(hidden.addDisposer, 'hidden');
    runtime.requestAnimationFrame(chain);
    queue.paint();
    expect(chain).not.toHaveBeenCalled();

    const finishFirst = globals.beginRun(first.addDisposer);
    globals.beginRun(second.addDisposer);
    queue.paint();
    expect(chain).toHaveBeenCalledOnce();
    finishFirst();
    finishFirst();
    queue.paint();
    expect(chain).toHaveBeenCalledTimes(2);
    second.dispose();
    queue.paint();
    expect(chain).toHaveBeenCalledTimes(2);
    hidden.dispose();
    first.dispose();
  });

  test('a self-scheduling frame retains its creating run even while another body runs', () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const runtimeQueue = fakeAnimationFrames(runtime);
    const viewQueue = fakeAnimationFrames(view);
    const retired = createRunOwner();
    const live = createRunOwner();
    const body = {owner: retired.addDisposer as typeof retired.addDisposer | undefined};
    createPackageGlobals(runtime, () => body.owner).attach(view);
    const chain = vi.fn(() => runtime.requestAnimationFrame(chain));
    const kept = vi.fn();

    runtime.requestAnimationFrame(chain);
    body.owner = live.addDisposer;
    viewQueue.paint();
    expect(chain).toHaveBeenCalledOnce();
    runtime.requestAnimationFrame(kept);
    body.owner = undefined;
    retired.dispose();
    viewQueue.paint();
    runtimeQueue.paint();

    expect(chain).toHaveBeenCalledOnce();
    expect(kept).toHaveBeenCalledOnce();
    expect(viewQueue.pending.size).toBe(0);
    live.dispose();
  });

  test('retirement during a frame callback cannot schedule another frame or observer', () => {
    const runtime = addWindow('hidden');
    const queue = fakeAnimationFrames(runtime);
    const observers = fakeResizeObservers(runtime);
    const owner = createRunOwner();
    const body = {owner: owner.addDisposer as typeof owner.addDisposer | undefined};
    createPackageGlobals(runtime, () => body.owner);
    const late = vi.fn();
    const observe = vi.fn();
    runtime.requestAnimationFrame(() => {
      owner.dispose();
      runtime.requestAnimationFrame(late);
      const observer = new runtime.ResizeObserver(late);
      expect(() => observer.observe(runtime.document.body)).toThrow('retired cell run');
      observe();
    });
    body.owner = undefined;

    queue.paint();
    queue.paint();

    expect(observe).toHaveBeenCalledOnce();
    expect(late).not.toHaveBeenCalled();
    expect(queue.pending.size).toBe(0);
    expect(observers.size).toBe(0);
  });

  test('explicit frame cancellation remains one-shot and does not cancel a later request', () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const queues = [runtime, view].map(fakeAnimationFrames);
    createPackageGlobals(runtime, NO_OWNER).attach(view);
    const cancelled = vi.fn();
    const kept = vi.fn();
    const id = runtime.requestAnimationFrame(cancelled);
    const late = queues.flatMap(queue => [...queue.pending.values()]);
    runtime.cancelAnimationFrame(id);
    runtime.cancelAnimationFrame(id);
    runtime.requestAnimationFrame(kept);

    for (const callback of late) {
      callback(0);
    }
    for (const queue of queues) {
      queue.paint();
    }

    expect(cancelled).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledOnce();
    expect(queues.map(queue => queue.cancel.mock.calls.length)).toEqual([2, 2]);
  });

  test('retiring an observer disconnects every native instance and blocks stale delivery and reuse', () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const other = addWindow('shown');
    const queues = [runtime, view, other].map(fakeAnimationFrames);
    const natives = [runtime, view, other].map(fakeResizeObservers);
    const retired = createRunOwner();
    const live = createRunOwner();
    const body = {owner: retired.addDisposer as typeof retired.addDisposer | undefined};
    createPackageGlobals(runtime, () => body.owner);
    const callback = vi.fn(() => runtime.requestAnimationFrame(vi.fn()));
    const observer = new runtime.ResizeObserver(callback);
    for (const target of [runtime, view, other]) {
      observer.observe(target.document.body);
    }
    const oldInstances = natives.flatMap(instances => [...instances]);
    body.owner = live.addDisposer;
    const kept = vi.fn();
    const liveObserver = new runtime.ResizeObserver(kept);
    liveObserver.observe(view.document.body);
    body.owner = undefined;

    retired.dispose();
    for (const native of oldInstances) {
      expect(native.disconnect).toHaveBeenCalledOnce();
      expect(native.targets.size).toBe(0);
      native.deliver();
    }
    for (const native of natives[1] ?? []) {
      native.deliver();
    }
    expect(callback).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledOnce();
    expect(queues.map(queue => queue.pending.size)).toEqual([0, 0, 0]);
    expect(() => observer.observe(view.document.body)).toThrow('retired cell run');
    observer.unobserve(view.document.body);
    observer.disconnect();
    expect(natives.map(instances => instances.size)).toEqual([1, 2, 1]);
    live.dispose();
  });

  test('observer callbacks keep newly created observers, frames, and listeners in their run', () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const queue = fakeAnimationFrames(runtime);
    fakeAnimationFrames(view);
    const natives = fakeResizeObservers(view);
    const retired = createRunOwner();
    const live = createRunOwner();
    const body = {owner: retired.addDisposer as typeof retired.addDisposer | undefined};
    createPackageGlobals(runtime, () => body.owner).attach(view);
    const frame = vi.fn();
    const resize = vi.fn();
    const listener = vi.fn();
    const observer = new runtime.ResizeObserver(() => {
      runtime.requestAnimationFrame(frame);
      new runtime.ResizeObserver(resize).observe(view.document.body);
      runtime.addEventListener('click', listener);
    });
    observer.observe(view.document.body);
    const initial = [...natives];
    body.owner = live.addDisposer;
    for (const native of initial) {
      native.deliver();
    }
    const kept = vi.fn();
    runtime.requestAnimationFrame(kept);
    body.owner = undefined;

    retired.dispose();
    queue.paint();
    for (const native of natives) {
      expect(native.disconnect).toHaveBeenCalledOnce();
      native.deliver();
    }
    view.dispatchEvent(new view.Event('click'));

    expect(frame).not.toHaveBeenCalled();
    expect(resize).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledOnce();
    live.dispose();
  });

  test.each(['disconnect', 'unobserve', 'detach', 'never observed'] as const)(
    'an inactive observer still rejects reuse after its original run retires: %s',
    inactive => {
      const runtime = addWindow('hidden');
      const view = addWindow('shown');
      const natives = fakeResizeObservers(view);
      const owner = createRunOwner();
      const body = {owner: owner.addDisposer as typeof owner.addDisposer | undefined};
      const globals = createPackageGlobals(runtime, () => body.owner);
      globals.attach(view);
      const callback = vi.fn();
      const observer = new runtime.ResizeObserver(callback);
      if (inactive !== 'never observed') {
        observer.observe(view.document.body);
      }
      if (inactive === 'disconnect') {
        observer.disconnect();
      }
      if (inactive === 'unobserve') {
        observer.unobserve(view.document.body);
      }
      if (inactive === 'detach') {
        globals.detach(view);
      }
      body.owner = undefined;
      owner.dispose();

      expect(() => observer.observe(view.document.body)).toThrow('retired cell run');
      for (const native of natives) {
        expect(native.disconnect).toHaveBeenCalledOnce();
        native.deliver();
      }
      expect(callback).not.toHaveBeenCalled();
      expect(natives.size).toBe(inactive === 'never observed' ? 0 : 1);
    }
  );

  test.each(['disconnect', 'unobserve', 'detach'] as const)(
    'reusing an inactive observer retains its original live owner: %s',
    inactive => {
      const runtime = addWindow('hidden');
      const view = addWindow('shown');
      const queue = fakeAnimationFrames(runtime);
      fakeAnimationFrames(view);
      const natives = fakeResizeObservers(view);
      const original = createRunOwner();
      const other = createRunOwner();
      const body = {owner: original.addDisposer as typeof original.addDisposer | undefined};
      const globals = createPackageGlobals(runtime, () => body.owner);
      globals.attach(view);
      const frame = vi.fn();
      const callback = vi.fn(() => runtime.requestAnimationFrame(frame));
      const observer = new runtime.ResizeObserver(callback);
      observer.observe(view.document.body);
      if (inactive === 'disconnect') {
        observer.disconnect();
      }
      if (inactive === 'unobserve') {
        observer.unobserve(view.document.body);
      }
      if (inactive === 'detach') {
        globals.detach(view);
        globals.attach(view);
      }
      body.owner = other.addDisposer;
      observer.observe(view.document.body);
      for (const native of natives) {
        native.deliver();
      }
      expect(callback).toHaveBeenCalledOnce();
      const kept = vi.fn();
      runtime.requestAnimationFrame(kept);
      body.owner = undefined;

      original.dispose();
      queue.paint();
      for (const native of natives) {
        expect(native.disconnect).toHaveBeenCalledOnce();
        native.deliver();
      }
      expect(callback).toHaveBeenCalledOnce();
      expect(frame).not.toHaveBeenCalled();
      expect(kept).toHaveBeenCalledOnce();
      expect(() => observer.observe(view.document.body)).toThrow('retired cell run');
      other.dispose();
    }
  );

  test('disconnect and unobserve release native observations but allow reuse before retirement', () => {
    const runtime = addWindow('hidden');
    const view = addWindow('shown');
    const natives = fakeResizeObservers(view);
    createPackageGlobals(runtime, NO_OWNER);
    const callback = vi.fn();
    const observer = new runtime.ResizeObserver(callback);
    const first = view.document.createElement('div');
    const second = view.document.createElement('div');
    observer.observe(first, {box: 'border-box'});
    observer.observe(second);
    const initial = [...natives];
    observer.unobserve(first);
    for (const native of initial) {
      expect(native.targets.has(first)).toBe(false);
      expect(native.targets.has(second)).toBe(true);
      native.deliver();
    }
    observer.disconnect();
    observer.disconnect();
    for (const native of initial) {
      native.deliver();
      expect(native.disconnect).toHaveBeenCalledOnce();
    }
    observer.observe(first);
    for (const native of natives) {
      native.deliver();
    }
    expect(callback).toHaveBeenCalledTimes(2);
    observer.unobserve(first);
    for (const native of natives) {
      expect(native.targets.size).toBe(0);
    }
    observer.disconnect();
  });

  test('detach releases a view from queued frames and observers while other views continue', () => {
    const runtime = addWindow('hidden');
    const gone = addWindow('shown');
    const kept = addWindow('shown');
    fakeAnimationFrames(runtime);
    const goneQueue = fakeAnimationFrames(gone);
    const keptQueue = fakeAnimationFrames(kept);
    const goneObservers = fakeResizeObservers(gone);
    const keptObservers = fakeResizeObservers(kept);
    const globals = createPackageGlobals(runtime, NO_OWNER);
    globals.attach(gone);
    globals.attach(kept);
    const frame = vi.fn();
    const resize = vi.fn();
    runtime.requestAnimationFrame(frame);
    const staleFrames = [...goneQueue.pending.values()];
    const observer = new runtime.ResizeObserver(resize);
    observer.observe(gone.document.body);
    observer.observe(kept.document.body);

    globals.detach(gone);
    expect(goneQueue.pending.size).toBe(0);
    expect(goneQueue.cancel).toHaveBeenCalledOnce();
    for (const callback of staleFrames) {
      callback(0);
    }
    for (const native of goneObservers) {
      expect(native.disconnect).toHaveBeenCalledOnce();
      expect(native.targets.size).toBe(0);
      native.deliver();
    }
    expect(frame).not.toHaveBeenCalled();
    expect(resize).not.toHaveBeenCalled();
    keptQueue.paint();
    for (const native of keptObservers) {
      native.deliver();
    }
    expect(frame).toHaveBeenCalledOnce();
    expect(resize).toHaveBeenCalledOnce();
    // Later cancellation and disconnect must not revisit a detached window.
    expect(goneQueue.cancel).toHaveBeenCalledOnce();
    observer.disconnect();
    for (const native of goneObservers) {
      expect(native.disconnect).toHaveBeenCalledOnce();
    }
    runtime.requestAnimationFrame(frame);
    expect(goneQueue.pending.size).toBe(0);
    keptQueue.paint();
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

function createRunOwner(): {
  readonly addDisposer: (dispose: () => void) => void;
  readonly dispose: () => void;
} {
  const disposers = new Set<() => void>();
  const state = {isRetired: false};
  return {
    addDisposer: dispose => {
      if (state.isRetired) {
        dispose();
        return;
      }
      disposers.add(dispose);
    },
    dispose: () => {
      state.isRetired = true;
      for (const dispose of disposers) {
        dispose();
      }
      disposers.clear();
    }
  };
}

function fakeAnimationFrames(target: Window): {
  readonly pending: Map<number, FrameRequestCallback>;
  readonly cancel: ReturnType<typeof vi.fn<(id: number) => void>>;
  readonly paint: () => void;
} {
  const pending = new Map<number, FrameRequestCallback>();
  const sequence = {nextId: 1};
  const cancel = vi.fn((id: number): void => {
    pending.delete(id);
  });
  Object.defineProperties(target, {
    requestAnimationFrame: {
      configurable: true,
      value: (callback: FrameRequestCallback): number => {
        const id = sequence.nextId++;
        pending.set(id, callback);
        return id;
      }
    },
    cancelAnimationFrame: {configurable: true, value: cancel}
  });
  return {
    pending,
    cancel,
    paint: () => {
      const ready = [...pending];
      for (const [id, callback] of ready) {
        if (pending.delete(id)) {
          callback(0);
        }
      }
    }
  };
}

function fakeResizeObservers(target: Window): Set<{
  readonly targets: Set<Element>;
  readonly disconnect: ReturnType<typeof vi.fn<() => void>>;
  readonly deliver: () => void;
}> {
  const instances = new Set<FakeResizeObserver>();
  class FakeResizeObserver {
    readonly targets = new Set<Element>();
    readonly disconnect = vi.fn(() => {
      this.targets.clear();
    });
    readonly #callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.#callback = callback;
      instances.add(this);
    }

    observe(target: Element): void {
      this.targets.add(target);
    }

    unobserve(target: Element): void {
      this.targets.delete(target);
    }

    deliver(): void {
      this.#callback([], this as unknown as ResizeObserver);
    }
  }
  Object.defineProperty(target, 'ResizeObserver', {configurable: true, value: FakeResizeObserver});
  return instances;
}
