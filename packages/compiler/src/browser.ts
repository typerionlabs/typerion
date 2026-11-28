import {startCheckerWorker} from '#/browserWorker.ts';
import {createCheckerClient} from '#/checkerClient.ts';
import type {NotebookChecker} from '#/checkerClient.ts';
import type {DependencyResolver} from '#/types/compile.ts';

export type {LanguageOutcome, NotebookChecker, QuestionOptions, TriggeredOptions} from '#/checkerClient.ts';
export type {CheckOutcome} from '#/types/checker.ts';
export {findPackageVersions, listPackageVersions} from '#/lib/packageRegistry.ts';

/*
 * Types.
 */

export type CheckerOptions = {
  /**
   * Runs on the page, so it can reach the app's stores.
   */
  readonly resolve: DependencyResolver;
};

/**
 * The editor's checker and language service. Its worker loads on the first check or question, never
 * on import.
 * @sideEffect The returned checker starts a Web Worker on its first check or question.
 */
export function createNotebookChecker(options: CheckerOptions): NotebookChecker {
  return createCheckerClient(() => {
    if (import.meta.env.SSR) {
      throw new Error('Notebook checking runs in a browser worker, not during server rendering.');
    }
    return startCheckerWorker();
  }, options.resolve);
}
