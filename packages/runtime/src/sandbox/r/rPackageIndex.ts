/*
 * webR's package catalog, read off-thread for dependency lookup and pre-run checks without starting R.
 */

import {CRAN_PACKAGE_NAME_PATTERN, CRAN_PACKAGE_VERSION_PATTERN} from '@typerionlabs/format/cran-packages';
import * as v from 'valibot';

import type {RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Types.
 */

/** The packages the index lacks, or that it couldn't be read, as the sandbox's answer carries it. */
export type RPackageCheck = Extract<RuntimeMessage, {readonly type: 'r-packages-checked'}>['answer'];

/*
 * Constants.
 */

/**
 * How long a failed read waits before a later question
 * reads again, so a broken repository isn't asked each edit.
 */
const RETRY_AFTER_MS = 60_000;

const UNCHECKED: RPackageCheck = {outcome: 'unchecked'};

/*
 * Schemas.
 */

const indexReplySchema = v.variant('outcome', [
  v.strictObject({
    outcome: v.literal('read'),
    packages: v.map(
      v.pipe(v.string(), v.regex(CRAN_PACKAGE_NAME_PATTERN)),
      v.pipe(v.string(), v.regex(CRAN_PACKAGE_VERSION_PATTERN))
    )
  }),
  v.strictObject({outcome: v.literal('failed'), reason: v.string()})
]);

/*
 * Helpers.
 */

/**
 * Checks each name against the index's names, read once for the page and again a while after a read
 * that failed.
 * @sideEffect Reads the index on first need.
 */
export function createRPackageChecker(
  readIndex: () => Promise<ReadonlyMap<string, string>>,
  now: () => number = Date.now
): (names: readonly string[]) => Promise<RPackageCheck> {
  const state: {
    index: Promise<ReadonlyMap<string, string> | undefined> | undefined;
    failedAt: number | undefined;
  } = {
    index: undefined,
    failedAt: undefined
  };
  const forget = (): undefined => {
    state.index = undefined;
    state.failedAt = now();
    return undefined;
  };
  const readCurrentIndex = (): Promise<ReadonlyMap<string, string> | undefined> => {
    if (state.failedAt !== undefined && now() - state.failedAt < RETRY_AFTER_MS) {
      return Promise.resolve(undefined);
    }
    state.index ??= readIndex().then(
      // An index of no packages at all is a broken one, which would call every package missing.
      index => (index.size === 0 ? forget() : index),
      forget
    );
    return state.index;
  };
  return async names => {
    const index = await readCurrentIndex();
    if (index === undefined) {
      return UNCHECKED;
    }
    return {outcome: 'checked', missing: names.filter(name => !index.has(name))};
  };
}

/**
 * The package versions, read by a Worker started for this one read and ended once it answers.
 * @sideEffect Starts a Worker, which downloads the index.
 * @throws When the Worker can't read it.
 */
export async function readPackageIndexInWorker(): Promise<ReadonlyMap<string, string>> {
  const worker = new Worker(new URL('./rPackageIndexWorker.ts', import.meta.url), {
    type: 'module',
    credentials: 'omit'
  });
  try {
    return await new Promise((resolve, reject) => {
      worker.addEventListener('message', event => {
        const parsed = v.safeParse(indexReplySchema, event.data);
        if (!parsed.success) {
          reject(new Error(`The index's Worker sent an unreadable reply: ${parsed.issues[0].message}`));
          return;
        }
        if (parsed.output.outcome === 'failed') {
          reject(new Error(parsed.output.reason));
          return;
        }
        resolve(parsed.output.packages);
      });
      worker.addEventListener('error', () => reject(new Error("The index's Worker failed to start.")));
      worker.addEventListener('messageerror', () =>
        reject(new Error("The index's Worker sent an unreadable reply."))
      );
    });
  } finally {
    worker.terminate();
  }
}
