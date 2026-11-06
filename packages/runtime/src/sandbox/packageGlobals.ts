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
 *   and a `signal` that removes it everywhere. One added while a cell's body runs ends with that run,
 *   so a cell that runs again doesn't pile up its old closures.
 * - Chromium and Firefox give the hidden frame no animation frames at all, so an animation driven by
 *   the global `requestAnimationFrame` never started. A frame is asked of every view too, and the
 *   first one painted runs the callback.
 * - For the same reason, a `ResizeObserver` made in the hidden frame never reported a size. Each
 *   element is observed from its own window instead.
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

type FrameRequest = readonly {readonly window: Window; readonly id: number}[];

type NativeListeners = {
  readonly add: EventTarget['addEventListener'];
  readonly remove: EventTarget['removeEventListener'];
};

/**
 * Wraps `source`'s window and document, so listeners and animation frames reach the attached views.
 * Install it after the runtime's own listeners, which are for the runtime alone. `readOwner` names
 * whoever owns what a package adds now, such as a cell's run, which removes it as it ends.
 * @sideEffect Replaces `addEventListener` and `removeEventListener` on `source` and its document, and
 * `requestAnimationFrame`, `cancelAnimationFrame`, and `ResizeObserver` on `source`.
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
  const mirror = {listenings, natives, forEachView, readOwner};
  mirrorListeners(source, 'window', mirror);
  mirrorListeners(source.document, 'document', mirror);
  shareAnimationFrames(source, forEachView);
  observeResizesWhereTheyHappen(source);

  return {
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
    }
  };
}

/*
 * Helpers.
 */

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

/**
 * Asks every view, and the runtime, for each animation frame. The first window to paint runs the
 * callback and the others are cancelled, so a callback runs once, as soon as any frame on the page
 * paints. The timestamp is the runtime's clock, which the package compares with its own `performance`.
 * @sideEffect Replaces `source`'s `requestAnimationFrame` and `cancelAnimationFrame`.
 */
function shareAnimationFrames(
  source: Window,
  forEachView: (call: (view: ViewTargets) => void) => void
): void {
  const request = source.requestAnimationFrame.bind(source);
  const cancel = source.cancelAnimationFrame.bind(source);
  const requestById = new Map<number, FrameRequest>();
  // `let` for the one counter that names each shared request.
  let nextId = 1;

  const cancelShared = (id: number): void => {
    for (const asked of requestById.get(id) ?? []) {
      try {
        if (asked.window === source) {
          cancel(asked.id);
        } else {
          asked.window.cancelAnimationFrame(asked.id);
        }
      } catch {
        // A view that left the page has no frame to cancel.
      }
    }
    requestById.delete(id);
  };

  Object.defineProperties(source, {
    requestAnimationFrame: {
      configurable: true,
      writable: true,
      value: (callback: FrameRequestCallback): number => {
        const id = nextId++;
        const run = (): void => {
          if (!requestById.has(id)) {
            return;
          }
          cancelShared(id);
          callback(source.performance.now());
        };
        const asked: {window: Window; id: number}[] = [{window: source, id: request(run)}];
        forEachView(view => {
          asked.push({window: view.window, id: view.window.requestAnimationFrame(run)});
        });
        requestById.set(id, asked);
        return id;
      }
    },
    cancelAnimationFrame: {
      configurable: true,
      writable: true,
      value: cancelShared
    }
  });
}

/**
 * Makes the global `ResizeObserver` observe each element from the element's own window, which paints,
 * and report to the one callback the caller gave. Entries from different windows come in separate calls.
 * @sideEffect Replaces `source`'s `ResizeObserver`.
 */
function observeResizesWhereTheyHappen(source: Window): void {
  const Native = (source as ObservingWindow).ResizeObserver;

  class RoutedResizeObserver {
    readonly #callback: ResizeObserverCallback;
    readonly #byWindow = new Map<Window, ResizeObserver>();

    constructor(callback: ResizeObserverCallback) {
      this.#callback = callback;
    }

    observe(target: Element, options?: ResizeObserverOptions): void {
      const owner = target.ownerDocument.defaultView ?? source;
      const known = this.#byWindow.get(owner);
      if (known !== undefined) {
        known.observe(target, options);
        return;
      }
      const Observer = owner === source ? Native : (owner as ObservingWindow).ResizeObserver;
      const observer = new Observer(entries => this.#callback(entries, this as unknown as ResizeObserver));
      this.#byWindow.set(owner, observer);
      observer.observe(target, options);
    }

    unobserve(target: Element): void {
      this.#byWindow.get(target.ownerDocument.defaultView ?? source)?.unobserve(target);
    }

    disconnect(): void {
      for (const observer of this.#byWindow.values()) {
        observer.disconnect();
      }
      this.#byWindow.clear();
    }
  }

  Object.defineProperty(source, 'ResizeObserver', {
    configurable: true,
    writable: true,
    value: RoutedResizeObserver
  });
}

/** Whether listener options ask for the capture phase, which is what tells two listenings apart. */
function readCapture(options: boolean | EventListenerOptions | undefined): boolean {
  return typeof options === 'boolean' ? options : (options?.capture ?? false);
}
