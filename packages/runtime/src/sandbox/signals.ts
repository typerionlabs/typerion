/*
 * A small signal system shaped like the TC39 Signals proposal. Cells see only the signals, never the
 * graph's bookkeeping.
 */

import {freezeOwnedData} from '#/sandbox/ownedData.ts';

/*
 * Types.
 */

export type Signal<T> = {readonly get: () => T};

export type StateSignal<T> = Signal<T> & {readonly set: (value: T) => void};

type Source = {
  /** The signal a cell holds, which names the source in a problem's words. */
  readonly handle: Signal<unknown>;
  readonly observers: Set<Consumer>;
  version: number;
  readonly refresh: () => void;
  readonly activate?: () => void;
  readonly deactivate?: () => void;
};

type Consumer = {
  reads: Map<Source, number>;
  /** Effects can retire while an authored dependency refresh or callback is still on the stack. */
  isDisposed?: boolean;
  /** An unobserved computed keeps its cached read versions without subscribing to them. */
  isLive?: boolean;
  previousReads?: Map<Source, number>;
  readonly notify: () => void;
};

/*
 * Constants.
 */

const registry = new WeakSet<object>();

/** How many flushes in a row may leave effects more to run before they're stopped as a loop. */
const MAX_CHAINED_FLUSHES = 1000;

const LOOP_MESSAGE =
  'Effects kept setting signals for one another without settling, so they stopped. An effect can set a signal another reads, as long as nothing it sets leads back to what it reads.';

const graph: {
  /** Grows on every state change, so a computed can skip re-checking its dependencies within one epoch. */
  epoch: number;
  activeConsumer: Consumer | undefined;
  queue: (() => void)[];
  isFlushScheduled: boolean;
  chainedFlushes: number;
  reportEffectError: (error: unknown) => void;
} = {
  epoch: 0,
  activeConsumer: undefined,
  queue: [],
  isFlushScheduled: false,
  chainedFlushes: 0,
  reportEffectError: error => console.error(error)
};

/**
 * Plain-data payloads become snapshots at creation and each replacement.
 * @sideEffect Freezes payloads and registers reactive state.
 */
export function signal<T>(initial: T, options?: {readonly equals?: (a: T, b: T) => boolean}): StateSignal<T> {
  const equals = options?.equals ?? Object.is;
  freezeOwnedData([initial]);
  const state = {value: initial};
  const handle: StateSignal<T> = {
    get() {
      trackRead(node);
      return state.value;
    },
    set(next) {
      if (equals(state.value, next)) {
        return;
      }
      freezeOwnedData([next]);
      state.value = next;
      node.version += 1;
      graph.epoch += 1;
      notifyObservers(node);
    }
  };
  const node: Source = {handle, observers: new Set(), version: 0, refresh: noop};
  registry.add(handle);
  return handle;
}

/**
 * Plain-data results become snapshots on each recomputation.
 * @sideEffect Registers lazy reactive state and freezes computed results.
 */
export function computed<T>(
  compute: () => T,
  options?: {readonly equals?: (a: T, b: T) => boolean}
): Signal<T> {
  const equals = options?.equals ?? Object.is;
  const state: {value: T | undefined; hasValue: boolean; checkedEpoch: number} = {
    value: undefined,
    hasValue: false,
    checkedEpoch: -1
  };
  const consumer: Consumer = {
    reads: new Map(),
    isLive: false,
    previousReads: undefined,
    notify: () => notifyObservers(node)
  };

  const recompute = (): void => {
    const previous = consumer.reads;
    consumer.previousReads = previous;
    consumer.reads = new Map();
    try {
      const next = runAs(consumer, compute);
      freezeOwnedData([next]);
      if (!state.hasValue || !equals(state.value as T, next)) {
        state.value = next;
        state.hasValue = true;
        node.version += 1;
      }
    } catch (error) {
      // A failed compute must not serve its stale value next time.
      state.hasValue = false;
      node.version += 1;
      throw error;
    } finally {
      try {
        if (consumer.isLive) {
          relink(consumer, previous);
        }
      } finally {
        consumer.previousReads = undefined;
      }
    }
  };

  const refresh = (): void => {
    if (state.hasValue && state.checkedEpoch === graph.epoch) {
      return;
    }
    if (!state.hasValue || readHasChangedDependency(consumer.reads)) {
      state.checkedEpoch = graph.epoch;
      recompute();
    }
    state.checkedEpoch = graph.epoch;
  };

  const handle: Signal<T> = {
    get() {
      try {
        refresh();
      } finally {
        trackRead(node);
      }
      return state.value as T;
    }
  };
  // Listening only while observed lets an unread computed be collected.
  const node: Source = {
    handle,
    observers: new Set(),
    version: 0,
    refresh,
    activate() {
      refresh();
      if (node.observers.size === 0) {
        return;
      }
      consumer.isLive = true;
      subscribeReads(consumer);
    },
    deactivate() {
      consumer.isLive = false;
      detachReads(consumer);
    }
  };
  registry.add(handle);
  return handle;
}

/**
 * A signal it sets as it runs doesn't run it again, so an effect can keep a count of its own runs: it
 * ignores changes while it runs, and takes what it read as it stands at its end.
 * @sideEffect Runs `run`, now and on each change it read.
 */
export function effect(run: () => void | (() => void)): () => void {
  const state: {
    cleanup: (() => void) | undefined;
    isQueued: boolean;
    isRunning: boolean;
    hasRun: boolean;
  } = {cleanup: undefined, isQueued: false, isRunning: false, hasRun: false};

  const runCleanup = (): void => {
    const current = state.cleanup;
    state.cleanup = undefined;
    try {
      current?.();
    } catch (error) {
      graph.reportEffectError(error);
    }
  };

  const consumer: Consumer = {
    reads: new Map(),
    isDisposed: false,
    previousReads: undefined,
    notify() {
      if (!consumer.isDisposed && !state.isQueued && !state.isRunning) {
        state.isQueued = true;
        enqueue(execute);
      }
    }
  };

  const execute = (): void => {
    state.isQueued = false;
    if (consumer.isDisposed || (state.hasRun && !readHasChangedDependency(consumer.reads))) {
      return;
    }
    if (consumer.isDisposed) {
      return;
    }
    state.hasRun = true;
    runCleanup();
    if (consumer.isDisposed) {
      return;
    }
    const previous = consumer.reads;
    consumer.previousReads = previous;
    consumer.reads = new Map();
    state.isRunning = true;
    try {
      const result = runAs(consumer, run);
      state.cleanup = typeof result === 'function' ? result : undefined;
    } catch (error) {
      graph.reportEffectError(error);
    } finally {
      state.isRunning = false;
      settleEffect(consumer, previous, runCleanup);
    }
  };

  execute();
  return () => {
    if (consumer.isDisposed) {
      return;
    }
    consumer.isDisposed = true;
    runCleanup();
    unlinkAll(consumer);
  };
}

export function untrack<T>(read: () => T): T {
  return runAs(undefined, read);
}

/**
 * The handle's `get` must read the signals it is built on, so readers subscribe to them.
 * @sideEffect Adds `handle` to the registry of signals.
 */
export function registerSignal(handle: Signal<unknown>): void {
  registry.add(handle);
}

export function checkIsSignal(value: unknown): value is Signal<unknown> {
  return typeof value === 'object' && value !== null && registry.has(value);
}

/**
 * Tracks the reads of a module body, which the runtime can't wrap in a function. The first change to
 * any read calls `onInvalidate` once, with the signals that changed: `during-body` when it came before
 * `end`, as the body's own set of what it read does, and `after-body` otherwise.
 * @sideEffect Makes the tracker the active consumer until `end`.
 */
export function beginTracking(
  onInvalidate: (change: {
    readonly timing: 'during-body' | 'after-body';
    readonly signals: readonly Signal<unknown>[];
  }) => void
): {
  readonly end: () => void;
  readonly dispose: () => void;
} {
  const state = {isQueued: false};

  const dispose = (): void => {
    consumer.isDisposed = true;
    unlinkAll(consumer);
  };

  const invalidate = (timing: 'during-body' | 'after-body'): void => {
    const signals = listChangedSignals(consumer.reads);
    if (consumer.isDisposed || signals.length === 0) {
      return;
    }
    dispose();
    try {
      onInvalidate({timing, signals});
    } catch (error) {
      graph.reportEffectError(error);
    }
  };

  const fire = (): void => {
    state.isQueued = false;
    invalidate('after-body');
  };

  const consumer: Consumer = {
    reads: new Map(),
    isDisposed: false,
    notify() {
      if (!consumer.isDisposed && !state.isQueued) {
        state.isQueued = true;
        enqueue(fire);
      }
    }
  };
  const previous = graph.activeConsumer;
  graph.activeConsumer = consumer;
  return {
    end: () => {
      graph.activeConsumer = previous;
      if (consumer.isDisposed) {
        return;
      }
      relink(consumer, new Map());
      // A change that came before the subscription, such as the body's own set, invalidates now.
      invalidate('during-body');
    },
    dispose
  };
}

/*
 * Helpers.
 */

/** @sideEffect Sets the page's effect error handler. */
export function setEffectErrorHandler(handler: (error: unknown) => void): void {
  graph.reportEffectError = handler;
}

function noop(): void {}

/** @sideEffect Swaps the active consumer for the length of `read`, even if it throws. */
function runAs<T>(consumer: Consumer | undefined, read: () => T): T {
  const previous = graph.activeConsumer;
  graph.activeConsumer = consumer;
  try {
    return read();
  } finally {
    graph.activeConsumer = previous;
  }
}

/** @sideEffect Records `source` on the active consumer. */
function trackRead(source: Source): void {
  const consumer = graph.activeConsumer;
  if (consumer !== undefined && !consumer.isDisposed && !consumer.reads.has(source)) {
    consumer.reads.set(source, source.version);
  }
}

/** @sideEffect Notifies every consumer of `source`. */
function notifyObservers(source: Source): void {
  for (const observer of source.observers) {
    observer.notify();
  }
}

/** @sideEffect Adds `consumer` to `source`'s observers, waking a computed that had none. */
function subscribe(source: Source, consumer: Consumer): void {
  const wasUnobserved = source.observers.size === 0;
  source.observers.add(consumer);
  if (wasUnobserved) {
    try {
      source.activate?.();
    } finally {
      deactivateIfUnobserved(source);
    }
  }
}

/** @sideEffect Removes `consumer` from `source`'s observers, putting a computed left with none to sleep. */
function unsubscribe(source: Source, consumer: Consumer): void {
  if (source.observers.delete(consumer)) {
    deactivateIfUnobserved(source);
  }
}

/** An activating computed can lose its last observer during its authored refresh. */
function deactivateIfUnobserved(source: Source): void {
  if (source.observers.size === 0) {
    source.deactivate?.();
  }
}

/** @sideEffect Moves `consumer`'s subscriptions from its `previous` reads to its current reads. */
function relink(consumer: Consumer, previous: ReadonlyMap<Source, number>): void {
  for (const source of previous.keys()) {
    if (!consumer.reads.has(source)) {
      unsubscribe(source, consumer);
    }
  }
  subscribeReads(consumer);
}

/** @sideEffect Subscribes only while the consumer still owns its current read set. */
function subscribeReads(consumer: Consumer): void {
  for (const source of consumer.reads.keys()) {
    if (consumer.isDisposed || consumer.isLive === false) {
      return;
    }
    subscribe(source, consumer);
  }
}

/** @sideEffect Detaches both sides of a read-set swap without invalidating a computed's cache. */
function detachReads(consumer: Consumer): void {
  for (const source of consumer.reads.keys()) {
    unsubscribe(source, consumer);
  }
  if (consumer.previousReads !== undefined) {
    for (const source of consumer.previousReads.keys()) {
      unsubscribe(source, consumer);
    }
  }
}

/** @sideEffect Ends every subscription of `consumer`. */
function unlinkAll(consumer: Consumer): void {
  detachReads(consumer);
  // Clearing in place also ends any dependency iterator whose authored refresh disposed this reader.
  consumer.reads.clear();
  if (consumer.previousReads !== undefined) {
    consumer.previousReads.clear();
    consumer.previousReads = undefined;
  }
}

/** A source that throws counts as changed. */
function listChangedSignals(reads: ReadonlyMap<Source, number>): readonly Signal<unknown>[] {
  const changed: Signal<unknown>[] = [];
  for (const [source, seenVersion] of reads) {
    try {
      source.refresh();
      if (source.version !== seenVersion) {
        changed.push(source.handle);
      }
    } catch {
      changed.push(source.handle);
    }
  }
  return changed;
}

/** @sideEffect Records each of `consumer`'s reads at its version now. */
function markReadsCurrent(consumer: Consumer): void {
  for (const source of consumer.reads.keys()) {
    const version = readCurrentVersion(source);
    if (consumer.isDisposed) {
      return;
    }
    consumer.reads.set(source, version);
  }
}

/** A source that throws as it refreshes has already moved its version on. */
function readCurrentVersion(source: Source): number {
  try {
    source.refresh();
  } catch {
    return source.version;
  }
  return source.version;
}

/** A source that throws counts as changed. */
function readHasChangedDependency(reads: ReadonlyMap<Source, number>): boolean {
  for (const [source, seenVersion] of reads) {
    try {
      source.refresh();
    } catch {
      return true;
    }
    if (source.version !== seenVersion) {
      return true;
    }
  }
  return false;
}

/**
 * Jobs queued in one microtask run together, so an effect fed by several changed signals runs once.
 * @sideEffect Queues `job`, and a flush when none is queued.
 */
function enqueue(job: () => void): void {
  graph.queue.push(job);
  if (!graph.isFlushScheduled) {
    graph.isFlushScheduled = true;
    queueMicrotask(flush);
  }
}

/**
 * Effects that set what each other read would never let the page take a turn, so a run of flushes that
 * never settles stops them.
 * @sideEffect Runs the queued jobs.
 */
function flush(): void {
  graph.isFlushScheduled = false;
  const jobs = graph.queue;
  graph.queue = [];
  for (const job of jobs) {
    job();
  }
  if (graph.queue.length === 0) {
    graph.chainedFlushes = 0;
    return;
  }
  graph.chainedFlushes += 1;
  if (graph.chainedFlushes < MAX_CHAINED_FLUSHES) {
    return;
  }
  graph.chainedFlushes = 0;
  graph.queue = [];
  graph.reportEffectError(new Error(LOOP_MESSAGE));
}

/** @sideEffect Settles reads and releases work created while the effect was being disposed. */
function settleEffect(consumer: Consumer, previous: Map<Source, number>, runCleanup: () => void): void {
  try {
    if (!consumer.isDisposed) {
      markReadsCurrent(consumer);
    }
    if (!consumer.isDisposed) {
      relink(consumer, previous);
    }
  } finally {
    if (consumer.isDisposed) {
      runCleanup();
      unlinkAll(consumer);
    }
    consumer.previousReads = undefined;
  }
}
