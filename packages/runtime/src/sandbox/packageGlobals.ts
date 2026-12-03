/*
 * The page-wide globals a package reaches for, made to work from the hidden runtime frame. A package's
 * code runs in the runtime's realm, so its `window`, `document`, and `requestAnimationFrame` are the
 * runtime's, and that frame is never seen or touched:
 *
 * - A listener on the runtime's `window` or `document` hears nothing a reader does. Camera controls
 *   that follow a drag on `window`, and frameworks that hear every click on `document`, saw the press
 *   and never the rest. Each such listener is added to every view's `window` or `document` as well, so
 *   the package hears real events from the view, with their real targets. It keeps the browser's own
 *   rules across all of them: one listener per type and phase, a `once` listener heard once in all,
 *   and a `signal` that removes it everywhere. Listeners, animation requests, and resize observers
 *   created in a cell's run, including its animation and resize callbacks, end with that run.
 * - Chromium and Firefox give the hidden frame no animation frames at all, so an animation driven by
 *   the global `requestAnimationFrame` never started. A frame is asked of every view too, and the
 *   first one painted runs the callback.
 * - For the same reason, a `ResizeObserver` made in the hidden frame never reported a size. Each
 *   element is observed from its own window instead.
 * - Firefox resolves a view element's computed styles to empty strings when read from the hidden
 *   runtime. Style reads use the element's own window, so graphics receive the view's actual colors.
 *
 * An author never hands a library the view's document or window, and never learns the frames exist.
 */

/*
 * Types.
 */

export type PackageGlobals = {
  /**
   * Gives `view` every listener the packages hold on the runtime's window and document, every one they
   * add from now on, and a part in animation frames. Call after each mount, since writing a view's
   * document clears its listeners.
   */
  readonly attach: (view: {readonly window: Window; readonly document: Document}) => void;
  readonly detach: (view: {readonly window: Window; readonly document: Document}) => void;
  readonly setVisibility: (owner: (dispose: () => void) => void, visibility: 'visible' | 'hidden') => void;
  /** Keeps shared frame queues available until this run settles or is disposed. */
  readonly beginRun: (owner: (dispose: () => void) => void) => () => void;
};

type TargetName = 'window' | 'document';

type ReadOwner = () => ((dispose: () => void) => void) | undefined;

type Listening = {
  readonly target: TargetName;
  readonly type: string;
  readonly listener: EventListenerOrEventListenerObject;
  readonly capture: boolean;
  // The package's own listener, or for `once`, one that removes itself from every target first.
  readonly added: EventListenerOrEventListenerObject;
  readonly options: {readonly capture: boolean; readonly passive: boolean | undefined};
};

type ViewTargets = {readonly window: Window; readonly document: Document};

type ObservingWindow = Window & {readonly ResizeObserver: typeof ResizeObserver};

type ResourceScope = {
  isRetired: boolean;
  isVisible: boolean;
  readonly disposers: Set<() => void>;
  readonly visibilityListeners: Set<() => void>;
};

type ResourceScopes = {
  readonly capture: () => ResourceScope | undefined;
  readonly readOwner: ReadOwner;
  readonly run: (scope: ResourceScope | undefined, callback: () => void) => void;
  readonly setVisibility: PackageGlobals['setVisibility'];
};

type FrameRequest = {
  readonly asked: Map<Window, {readonly id: number; isActive: boolean}>;
  readonly release: () => void;
  readonly schedule: () => void;
  callback: FrameRequestCallback | undefined;
};

type FrameRouting = {
  readonly detach: (view: Window) => void;
  readonly setActivity: (activity: 'running' | 'idle') => void;
};

type NativeListeners = {
  readonly add: EventTarget['addEventListener'];
  readonly remove: EventTarget['removeEventListener'];
};

/**
 * Wraps `source`'s window and document, so listeners and animation frames reach the attached views.
 * Install it after the runtime's own listeners, which are for the runtime alone. `readOwner` names
 * whoever owns what a package adds now, such as a cell's run, which removes it as it ends.
 * @sideEffect Replaces `addEventListener` and `removeEventListener` on `source` and its document, and
 * `getComputedStyle`, `requestAnimationFrame`, `cancelAnimationFrame`, and `ResizeObserver` on `source`.
 */
export function createPackageGlobals(
  source: Window,
  readOwner: () => ((dispose: () => void) => void) | undefined
): PackageGlobals {
  const listenings: Listening[] = [];
  const views = new Set<ViewTargets>();

  /** Calls `call` on each live view, and forgets a view whose frame has left the page. */
  const forEachView = (call: (view: ViewTargets) => void): void => {
    for (const view of views) {
      try {
        call(view);
      } catch {
        views.delete(view);
      }
    }
  };

  const natives: Readonly<Record<TargetName, NativeListeners>> = {
    window: readNativeListeners(source),
    document: readNativeListeners(source.document)
  };
  const scopes = createResourceScopes(readOwner);
  const mirror = {listenings, natives, forEachView, readOwner: scopes.readOwner};
  mirrorListeners(source, 'window', mirror);
  mirrorListeners(source.document, 'document', mirror);
  const frameRouting = shareAnimationFrames(source, forEachView, scopes);
  const pendingRuns = new Set<(dispose: () => void) => void>();
  const detachObservers = observeResizesWhereTheyHappen(source, scopes);
  readStylesWhereTheyLive(source);

  return {
    setVisibility: scopes.setVisibility,
    beginRun: owner => {
      const release = (): void => {
        if (pendingRuns.delete(owner) && pendingRuns.size === 0) {
          frameRouting.setActivity('idle');
        }
      };
      pendingRuns.add(owner);
      if (pendingRuns.size === 1) {
        frameRouting.setActivity('running');
      }
      owner(release);
      return release;
    },
    attach: view => {
      for (const known of views) {
        if (known.window === view.window) {
          views.delete(known);
        }
      }
      views.add(view);
      for (const {target, type, added, options} of listenings) {
        view[target].addEventListener(type, added, options);
      }
    },
    detach: view => {
      for (const known of views) {
        if (known.window === view.window) {
          views.delete(known);
        }
      }
      for (const {target, type, added, options} of listenings) {
        view[target].removeEventListener(type, added, options.capture);
      }
      frameRouting.detach(view.window);
      detachObservers(view.window);
    }
  };
}

/*
 * Helpers.
 */

/**
 * @sideEffect Replaces `source.getComputedStyle` with reads from each element's own window.
 */
function readStylesWhereTheyLive(source: Window): void {
  const readNative = source.getComputedStyle.bind(source);
  Object.defineProperty(source, 'getComputedStyle', {
    configurable: true,
    writable: true,
    value: (element: Element, pseudoElement?: string | null): CSSStyleDeclaration => {
      const owner = element.ownerDocument.defaultView;
      if (owner === null || owner === source) {
        return readNative(element, pseudoElement);
      }
      return owner.getComputedStyle(element, pseudoElement);
    }
  });
}

/**
 * Adds and removes every listener on `eventTarget` on each view's matching target as well, and keeps
 * a list of them for views attached later.
 * @sideEffect Replaces `eventTarget`'s own `addEventListener` and `removeEventListener`, and writes
 * `listenings`.
 */
function mirrorListeners(
  eventTarget: EventTarget,
  target: TargetName,
  mirror: {
    readonly listenings: Listening[];
    readonly natives: Readonly<Record<TargetName, NativeListeners>>;
    readonly forEachView: (call: (view: ViewTargets) => void) => void;
    readonly readOwner: ReadOwner;
  }
): void {
  const {listenings, natives, forEachView, readOwner} = mirror;
  const native = natives[target];
  const find = (type: string, listener: EventListenerOrEventListenerObject, capture: boolean) =>
    listenings.find(
      listening =>
        listening.target === target &&
        listening.type === type &&
        listening.listener === listener &&
        listening.capture === capture
    );
  const forget = (listening: Listening): void => {
    const index = listenings.indexOf(listening);
    if (index === -1) {
      return;
    }
    listenings.splice(index, 1);
    const {type, added, capture} = listening;
    native.remove(type, added, capture);
    forEachView(view => view[target].removeEventListener(type, added, capture));
  };
  Object.defineProperties(eventTarget, {
    addEventListener: {
      configurable: true,
      writable: true,
      value: (
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | AddEventListenerOptions
      ) => {
        const {capture, passive, signal, isOnce} = readAddOptions(options);
        if (listener === null || signal?.aborted === true || find(type, listener, capture) !== undefined) {
          return;
        }
        const once = (event: Event): void => {
          forget(listening);
          callListener(listener, event);
        };
        const added = isOnce ? once : listener;
        const listening: Listening = {target, type, listener, capture, added, options: {capture, passive}};
        listenings.push(listening);
        native.add(type, added, listening.options);
        forEachView(view => view[target].addEventListener(type, added, listening.options));
        signal?.addEventListener('abort', () => forget(listening), {once: true});
        readOwner()?.(() => forget(listening));
      }
    },
    removeEventListener: {
      configurable: true,
      writable: true,
      value: (
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | EventListenerOptions
      ) => {
        if (listener === null) {
          return;
        }
        const listening = find(type, listener, readCapture(options));
        if (listening === undefined) {
          // One added before the mirror was installed, as the runtime's own are.
          native.remove(type, listener, options);
          return;
        }
        forget(listening);
      }
    }
  });
}

/** `once` and `signal` are the mirror's to keep, since it adds the listener to several targets. */
function readAddOptions(options: boolean | AddEventListenerOptions | undefined): {
  readonly capture: boolean;
  readonly passive: boolean | undefined;
  readonly signal: AbortSignal | undefined;
  readonly isOnce: boolean;
} {
  if (typeof options !== 'object') {
    return {capture: options === true, passive: undefined, signal: undefined, isOnce: false};
  }
  return {
    capture: options.capture ?? false,
    passive: options.passive,
    signal: options.signal,
    isOnce: options.once ?? false
  };
}

/** The target's own methods, bound before the mirror replaces them. */
function readNativeListeners(eventTarget: EventTarget): NativeListeners {
  return {
    add: eventTarget.addEventListener.bind(eventTarget),
    remove: eventTarget.removeEventListener.bind(eventTarget)
  };
}

/**
 * Calls a listener as the browser would, as a function on the current target or an object's
 * `handleEvent`.
 */
function callListener(listener: EventListenerOrEventListenerObject, event: Event): void {
  if (typeof listener === 'function') {
    listener.call(event.currentTarget, event);
    return;
  }
  listener.handleEvent(event);
}

/** Keeps callback-created resources in the creating run, not whichever body happens to be running. */
function createResourceScopes(readOwner: ReadOwner): ResourceScopes {
  const byOwner = new WeakMap<(dispose: () => void) => void, ResourceScope>();
  const hiddenOwners = new WeakSet<(dispose: () => void) => void>();
  const context: {current: {readonly scope: ResourceScope | undefined} | undefined} = {current: undefined};
  const capture = (): ResourceScope | undefined => {
    if (context.current !== undefined) {
      return context.current.scope;
    }
    const owner = readOwner();
    if (owner === undefined) {
      return undefined;
    }
    const known = byOwner.get(owner);
    if (known !== undefined) {
      return known;
    }
    const scope: ResourceScope = {
      isRetired: false,
      isVisible: !hiddenOwners.has(owner),
      disposers: new Set(),
      visibilityListeners: new Set()
    };
    byOwner.set(owner, scope);
    owner(() => {
      scope.isRetired = true;
      for (const dispose of scope.disposers) {
        dispose();
      }
      scope.disposers.clear();
      scope.visibilityListeners.clear();
    });
    return scope;
  };
  return {
    capture,
    setVisibility: (owner, visibility) => {
      const isVisible = visibility === 'visible';
      if (isVisible) {
        hiddenOwners.delete(owner);
      } else {
        hiddenOwners.add(owner);
      }
      const scope = byOwner.get(owner);
      if (scope === undefined || scope.isVisible === isVisible) {
        return;
      }
      scope.isVisible = isVisible;
      for (const listener of scope.visibilityListeners) {
        listener();
      }
    },
    readOwner: () => {
      const scope = capture();
      if (scope === undefined) {
        return undefined;
      }
      return dispose => {
        if (scope.isRetired) {
          dispose();
          return;
        }
        scope.disposers.add(dispose);
      };
    },
    run: (scope, callback) => {
      if (scope?.isRetired === true) {
        return;
      }
      const previous = context.current;
      context.current = {scope};
      try {
        callback();
      } finally {
        context.current = previous;
      }
    }
  };
}

/**
 * Asks every view, and the runtime, for each animation frame. The first window to paint runs the
 * callback and the others are cancelled, so a callback runs once, as soon as any frame on the page
 * paints. The timestamp is the runtime's clock, which the package compares with its own `performance`.
 * @sideEffect Replaces `source`'s `requestAnimationFrame` and `cancelAnimationFrame`.
 */
function shareAnimationFrames(
  source: Window,
  forEachView: (call: (view: ViewTargets) => void) => void,
  scopes: ResourceScopes
): FrameRouting {
  const request = source.requestAnimationFrame.bind(source);
  const cancel = source.cancelAnimationFrame.bind(source);
  const requestById = new Map<number, FrameRequest>();
  const sequence = {nextId: 1};
  const activity = {isRunning: false};

  const cancelNative = (window: Window, id: number): void => {
    try {
      if (window === source) {
        cancel(id);
      } else {
        window.cancelAnimationFrame(id);
      }
    } catch {
      // A view that left the page has no frame to cancel.
    }
  };
  const cancelShared = (id: number): void => {
    const pending = requestById.get(id);
    if (pending === undefined) {
      return;
    }
    requestById.delete(id);
    for (const [window, asked] of pending.asked) {
      asked.isActive = false;
      cancelNative(window, asked.id);
    }
    pending.asked.clear();
    pending.callback = undefined;
    pending.release();
  };

  Object.defineProperties(source, {
    requestAnimationFrame: {
      configurable: true,
      writable: true,
      value: (callback: FrameRequestCallback): number => {
        const scope = scopes.capture();
        const id = sequence.nextId++;
        if (scope?.isRetired === true) {
          return id;
        }
        const dispose = (): void => cancelShared(id);
        const schedule = (): void => {
          const shouldRun =
            pending.callback !== undefined && (scope?.isVisible !== false || activity.isRunning);
          if (shouldRun === pending.asked.size > 0) {
            return;
          }
          for (const [window, asked] of pending.asked) {
            asked.isActive = false;
            cancelNative(window, asked.id);
          }
          pending.asked.clear();
          if (!shouldRun) {
            return;
          }
          ask(source, request);
          forEachView(view => ask(view.window, view.window.requestAnimationFrame.bind(view.window)));
        };
        const pending: FrameRequest = {
          asked: new Map(),
          release: () => {
            scope?.disposers.delete(dispose);
            scope?.visibilityListeners.delete(schedule);
          },
          callback,
          schedule
        };
        const run = (): void => {
          const call = pending.callback;
          if (call === undefined) {
            return;
          }
          dispose();
          scopes.run(scope, () => call(source.performance.now()));
        };
        requestById.set(id, pending);
        scope?.disposers.add(dispose);
        const ask = (window: Window, requestFrame: typeof request): void => {
          const delivery = {id: 0, isActive: true};
          delivery.id = requestFrame(() => {
            if (delivery.isActive) {
              run();
            }
          });
          pending.asked.set(window, delivery);
        };
        scope?.visibilityListeners.add(schedule);
        schedule();
        return id;
      }
    },
    cancelAnimationFrame: {
      configurable: true,
      writable: true,
      value: cancelShared
    }
  });
  return {
    detach: view => {
      for (const pending of requestById.values()) {
        const asked = pending.asked.get(view);
        if (asked !== undefined) {
          asked.isActive = false;
          cancelNative(view, asked.id);
          pending.asked.delete(view);
        }
      }
    },
    setActivity: next => {
      const isRunning = next === 'running';
      if (activity.isRunning === isRunning) {
        return;
      }
      activity.isRunning = isRunning;
      for (const pending of requestById.values()) {
        pending.schedule();
      }
    }
  };
}

/**
 * Makes the global `ResizeObserver` observe each element from the element's own window, which paints,
 * and report to the one callback the caller gave. Entries from different windows come in separate calls.
 * @sideEffect Replaces `source`'s `ResizeObserver`.
 */
function observeResizesWhereTheyHappen(source: Window, scopes: ResourceScopes): (view: Window) => void {
  const Native = (source as ObservingWindow).ResizeObserver;
  const observing = new Set<RoutedResizeObserver>();

  class RoutedResizeObserver {
    #callback: ResizeObserverCallback | undefined;
    readonly #scope: ResourceScope | undefined;
    readonly #byWindow = new Map<
      Window,
      {
        readonly observer: ResizeObserver;
        readonly targets: Set<Element>;
        readonly delivery: {isActive: boolean};
      }
    >();
    readonly #retire = (): void => {
      this.disconnect();
      this.#callback = undefined;
      this.#scope?.disposers.delete(this.#retire);
    };

    constructor(callback: ResizeObserverCallback) {
      this.#callback = callback;
      this.#scope = scopes.capture();
      if (this.#scope?.isRetired === true) {
        this.#callback = undefined;
        return;
      }
    }

    observe(target: Element, options?: ResizeObserverOptions): void {
      if (this.#scope?.isRetired === true) {
        throw new Error('Cannot observe with a ResizeObserver from a retired cell run.');
      }
      const owner = target.ownerDocument.defaultView ?? source;
      const known = this.#byWindow.get(owner);
      if (known !== undefined) {
        known.observer.observe(target, options);
        known.targets.add(target);
        return;
      }
      const Observer = owner === source ? Native : (owner as ObservingWindow).ResizeObserver;
      const delivery = {isActive: true};
      const observer = new Observer(entries => {
        const callback = this.#callback;
        if (callback === undefined || !delivery.isActive) {
          return;
        }
        scopes.run(this.#scope, () => {
          const observer = this as unknown as ResizeObserver;
          callback.call(observer, entries, observer);
        });
      });
      observer.observe(target, options);
      this.#byWindow.set(owner, {observer, targets: new Set([target]), delivery});
      observing.add(this);
      this.#scope?.disposers.add(this.#retire);
    }

    unobserve(target: Element): void {
      const owner = target.ownerDocument.defaultView ?? source;
      const known = this.#byWindow.get(owner);
      if (known === undefined) {
        return;
      }
      known.observer.unobserve(target);
      known.targets.delete(target);
      if (known.targets.size === 0) {
        this.detach(owner);
      }
    }

    disconnect(): void {
      for (const owner of this.#byWindow.keys()) {
        this.detach(owner);
      }
    }

    detach(owner: Window): void {
      const known = this.#byWindow.get(owner);
      if (known !== undefined) {
        known.delivery.isActive = false;
        known.observer.disconnect();
        known.targets.clear();
        this.#byWindow.delete(owner);
      }
      if (this.#byWindow.size === 0) {
        observing.delete(this);
        this.#scope?.disposers.delete(this.#retire);
      }
    }
  }

  Object.defineProperty(source, 'ResizeObserver', {
    configurable: true,
    writable: true,
    value: RoutedResizeObserver
  });
  return view => {
    for (const observer of observing) {
      observer.detach(view);
    }
  };
}

/** Whether listener options ask for the capture phase, which is what tells two listenings apart. */
function readCapture(options: boolean | EventListenerOptions | undefined): boolean {
  return typeof options === 'boolean' ? options : (options?.capture ?? false);
}
