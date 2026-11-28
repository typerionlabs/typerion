import type {CheckerWorker} from '#/types/checker.ts';

// The browser's `Worker`, which this package's Node-only types don't declare.
declare const Worker: new (url: URL, options: {readonly type: 'module'}) => CheckerWorker;

/** @sideEffect Starts the browser's checker worker. */
export function startCheckerWorker(): CheckerWorker {
  return new Worker(new URL('./checkerWorker.ts', import.meta.url), {type: 'module'});
}
