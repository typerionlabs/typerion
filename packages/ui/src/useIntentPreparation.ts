import {useEffect, useEffectEvent} from 'react';

/*
 * Types.
 */

/**
 * When a surface prepares besides on intent. `first` joins the idle queue ahead of `idle`, for what a
 * page's own bar offers. `intent` never prepares at idle, for code too large to fetch on speculation.
 */
export type PreparationTiming = 'first' | 'idle' | 'intent';

type Waiting = {readonly prepare: () => unknown; readonly timing: Exclude<PreparationTiming, 'intent'>};

/*
 * Constants.
 */

/** Browsers without `requestIdleCallback`, such as Safari, wait this long after paint instead. */
const IDLE_FALLBACK_MS = 1000;

/** A load that hangs, as on a stalled connection, stops holding up the rest of the queue after this. */
const LOAD_WAIT_LIMIT_MS = 5000;

/**
 * Every page's idle preparations, run one at a time after the page has loaded and painted, so many
 * prepared surfaces never compete with each other or with a visitor's first press.
 */
const queue: {
  waiting: Waiting[];
  isBusy: boolean;
  hasPainted: boolean;
  /** Cancels the wait for load, paint or idle before the next run, while there is one. */
  cancelWait: (() => void) | undefined;
} = {waiting: [], isBusy: false, hasPainted: false, cancelWait: undefined};

/*
 * Hooks.
 */

/**
 * Prepares a surface on intent, and at idle after the page's first paint unless `timing` is `intent`.
 * Idle preparations share one queue, which a visitor who asked to save data never starts. A `prepare`
 * that answers with its load holds the queue until that load settles.
 * @sideEffect Queues `prepare` until unmount.
 */
export function useIntentPreparation(
  prepare: (() => unknown) | undefined,
  timing: PreparationTiming = 'idle'
) {
  const prepareIdle = useEffectEvent(() => prepare?.());
  const hasPreparation = prepare !== undefined;
  useEffect(() => {
    if (!hasPreparation || timing === 'intent' || checkSavesData()) {
      return;
    }
    const waiting: Waiting = {prepare: prepareIdle, timing};
    enqueue(waiting);
    return () => dequeue(waiting);
  }, [hasPreparation, timing]);
  return {onPointerEnter: prepare, onFocus: prepare, onTouchStart: prepare};
}

/*
 * Helpers.
 */

/** @sideEffect Adds `waiting` after every entry it doesn't outrank, and starts the queue. */
function enqueue(waiting: Waiting): void {
  const later = waiting.timing === 'first' ? queue.waiting.findIndex(entry => entry.timing === 'idle') : -1;
  queue.waiting = later === -1 ? [...queue.waiting, waiting] : queue.waiting.toSpliced(later, 0, waiting);
  scheduleNext();
}

/** @sideEffect Removes `waiting`, and stops waiting for idle once nothing is left to prepare. */
function dequeue(waiting: Waiting): void {
  queue.waiting = queue.waiting.filter(entry => entry !== waiting);
  if (queue.waiting.length > 0 || queue.cancelWait === undefined) {
    return;
  }
  queue.cancelWait();
  queue.cancelWait = undefined;
  queue.isBusy = false;
}

/** @sideEffect Runs the next preparation once the page has loaded, painted and gone idle. */
function scheduleNext(): void {
  if (queue.isBusy || queue.waiting.length === 0) {
    return;
  }
  queue.isBusy = true;
  whenLoaded(() => afterPaint(() => whenIdle(runNext)));
}

/** @sideEffect Runs one preparation, then schedules the next once its load settles. */
function runNext(): void {
  queue.cancelWait = undefined;
  const [next, ...rest] = queue.waiting;
  queue.waiting = rest;
  const settle = (): void => {
    queue.isBusy = false;
    scheduleNext();
  };
  if (next === undefined) {
    settle();
    return;
  }
  // A failed preparation is retried by the press that wants it, which reports its own failure.
  const loading = Promise.resolve()
    .then(next.prepare)
    .catch(() => undefined);
  const limit = new Promise(resolve => {
    window.setTimeout(resolve, LOAD_WAIT_LIMIT_MS);
  });
  void Promise.race([loading, limit]).finally(settle);
}

function whenLoaded(run: () => void): void {
  if (document.readyState === 'complete') {
    run();
    return;
  }
  window.addEventListener('load', run, {once: true});
  queue.cancelWait = () => window.removeEventListener('load', run);
}

/** Two frames, so the first paint is on screen before anything is fetched. */
function afterPaint(run: () => void): void {
  if (queue.hasPainted) {
    run();
    return;
  }
  const frame = {id: 0};
  frame.id = requestAnimationFrame(() => {
    frame.id = requestAnimationFrame(() => {
      queue.hasPainted = true;
      run();
    });
  });
  queue.cancelWait = () => cancelAnimationFrame(frame.id);
}

function whenIdle(run: () => void): void {
  if (typeof window.requestIdleCallback === 'function') {
    const idle = window.requestIdleCallback(run);
    queue.cancelWait = () => window.cancelIdleCallback(idle);
    return;
  }
  const timer = window.setTimeout(run, IDLE_FALLBACK_MS);
  queue.cancelWait = () => window.clearTimeout(timer);
}

/** A visitor's data-saving setting, which only Chromium reports, so its absence means no preference. */
function checkSavesData(): boolean {
  const connection: unknown = Reflect.get(navigator, 'connection');
  return (
    typeof connection === 'object' && connection !== null && Reflect.get(connection, 'saveData') === true
  );
}
