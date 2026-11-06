import {createCheckerClient} from '#/checkerClient.ts';
import type {NotebookChecker} from '#/checkerClient.ts';
import type {CheckerWorker} from '#/types/checker.ts';
import type {DependencyResolver} from '#/types/compile.ts';

export type {NotebookChecker} from '#/checkerClient.ts';
export type {CheckOutcome} from '#/types/checker.ts';

/*
 * Types.
 */

export type CheckerOptions = {
  /**
   * Runs on the page, so it can reach the app's stores.
   */
  readonly resolve: DependencyResolver;
};

// The browser's `Worker`, which this package's Node-only types don't declare.
declare const Worker: new (url: URL, options: {readonly type: 'module'}) => CheckerWorker;

/**
 * The editor's checker. Its worker, and the WebAssembly in it, load on the first check, never on import.
 * @sideEffect The returned checker starts a Web Worker on its first check.
 */
export function createNotebookChecker(options: CheckerOptions): NotebookChecker {
  return createCheckerClient(
    () => new Worker(new URL('./checkerWorker.ts', import.meta.url), {type: 'module'}),
    options.resolve
  );
}
