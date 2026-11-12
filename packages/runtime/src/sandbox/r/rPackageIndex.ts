/*
 * Which R packages webR's build of CRAN lacks, read from its index in a Worker of the sandbox page, so
 * an author learns it before R runs, and R never starts to answer. The index is read from the address
 * a run reads it from, in the same frame, so the run's own read is the browser's cache hit.
 */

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
  v.strictObject({outcome: v.literal('read'), names: v.set(v.string())}),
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
  readNames: () => Promise<ReadonlySet<string>>,
  now: () => number = Date.now
): (names: readonly string[]) => Promise<RPackageCheck> {
  const state: {index: Promise<ReadonlySet<string> | undefined> | undefined; failedAt: number | undefined} = {
    index: undefined,
    failedAt: undefined
  };
  const forget = (): undefined => {
    state.index = undefined;
    state.failedAt = now();
    return undefined;
  };
  const readIndex = (): Promise<ReadonlySet<string> | undefined> => {
    if (state.failedAt !== undefined && now() - state.failedAt < RETRY_AFTER_MS) {
      return Promise.resolve(undefined);
    }
    state.index ??= readNames().then(
      // An index of no packages at all is a broken one, which would call every package missing.
      index => (index.size === 0 ? forget() : index),
      forget
    );
    return state.index;
  };
  return async names => {
    const index = await readIndex();
    if (index === undefined) {
      return UNCHECKED;
    }
    return {outcome: 'checked', missing: names.filter(name => !index.has(name))};
  };
}

/**
 * The index's names, read by a Worker started for this one read and ended once it answers.
 * @sideEffect Starts a Worker, which downloads the index.
 * @throws When the Worker can't read it.
 */
export async function readPackageNamesInWorker(): Promise<ReadonlySet<string>> {
  const worker = new Worker(new URL('./rPackageIndexWorker.ts', import.meta.url), {type: 'module'});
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
        resolve(parsed.output.names);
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
