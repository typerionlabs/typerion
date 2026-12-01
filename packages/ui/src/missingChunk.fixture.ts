import {onTestFinished} from 'vitest';

import {LATE_CODE_FAILED_EVENT} from '#/lateCode.ts';

/*
 * Types.
 */

/** A chunk that is gone, as on a page left open across a deploy, until the test brings it back. */
export type MissingChunk = {isGone: boolean; loads: number};

/*
 * Helpers.
 */

/**
 * `module` with its export `name` as a missing chunk would load it, for a `vi.mock` factory. A module
 * that fails as it loads stays failed, as the browser keeps it, so a test can't bring it back. Instead the
 * export is a thenable, which a part's `import(…).then(module => module[name])` adopts: it fails while
 * `chunk.isGone`, and answers with the real export once the chunk is back.
 * @sideEffect Counts each load on `chunk`.
 */
export function withGoneExport<Module extends object>(
  chunk: MissingChunk,
  module: Module,
  name: keyof Module & string
): Module {
  const load: PromiseLike<unknown> = {
    then: (arrive, fail) => {
      chunk.loads += 1;
      if (chunk.isGone) {
        return Promise.reject(new TypeError('Failed to fetch dynamically imported module')).then(
          arrive,
          fail
        );
      }
      return Promise.resolve(module[name]).then(arrive, fail);
    }
  };
  return {...module, [name]: load};
}

/**
 * How many times the page has said a part's code didn't arrive, until the test ends.
 * @sideEffect Listens on `window` until the test ends.
 */
export function countLateCodeReports(): {readonly count: number} {
  const reports = {count: 0};
  const hear = (): void => {
    reports.count += 1;
  };
  window.addEventListener(LATE_CODE_FAILED_EVENT, hear);
  onTestFinished(() => window.removeEventListener(LATE_CODE_FAILED_EVENT, hear));
  return reports;
}
