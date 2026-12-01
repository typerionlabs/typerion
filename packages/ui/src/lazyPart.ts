/*
 * A part of the page loaded apart from it, such as a picker or a tree, that a resting stand-in holds the
 * place of until it arrives. A failed load, as a page left open across a deploy meets when its chunks
 * are gone, leaves the stand-in in place and is tried again the next time the part is wanted, so it
 * never reaches an error boundary and never sticks until a reload.
 */

import {startTransition, useEffect, useEffectEvent, useState} from 'react';

/*
 * Types.
 */

export type LazyPart<Part> = {
  /** The part, once a load of it has succeeded. */
  readonly read: () => Part | undefined;
  /** Loads the part, or answers with it at once once loaded. A failure is not kept. */
  readonly load: () => Promise<Part>;
  /** Whether a load is under way, which a caller asking now would join rather than start. */
  readonly readIsLoading: () => boolean;
};

/*
 * Hooks.
 */

/**
 * `loaded`: the part once it is wanted and has loaded, or `undefined` while its stand-in shows. It loads
 * while `isWanted`, in a transition, so the stand-in stays as it is until the part takes its place once.
 * A failed load calls `onFailed`, which stops wanting it, so the next want, or a new `attempt`, tries
 * again.
 * @sideEffect Loads the part.
 */
export function useLazyPart<Part>(
  part: LazyPart<Part>,
  isWanted: boolean,
  onFailed: () => void,
  attempt = 0
): {readonly loaded: Part | undefined} {
  const [loaded, setLoaded] = useState<{readonly part: Part} | undefined>(() => wrapPart(part.read()));
  const fail = useEffectEvent(onFailed);
  // A new `attempt` loads again even while wanted, as a press on a part that failed to load asks to.
  useEffect(() => {
    if (!isWanted || loaded !== undefined) {
      return undefined;
    }
    const watch = {isCurrent: true};
    const arrive = (arrived: Part): void => {
      if (watch.isCurrent) {
        startTransition(() => setLoaded({part: arrived}));
      }
    };
    const giveUp = (): void => {
      if (watch.isCurrent) {
        fail();
      }
    };
    // Joining a load begun before this ask, which then fails, tries once more of its own, so a press
    // made while an earlier load was failing still loads the part.
    const hasJoined = part.readIsLoading();
    part.load().then(arrive, () => {
      if (hasJoined && watch.isCurrent) {
        part.load().then(arrive, giveUp);
        return;
      }
      giveUp();
    });
    return () => {
      watch.isCurrent = false;
    };
  }, [part, isWanted, loaded, attempt]);
  // Only once wanted, even when an earlier caller loaded it, so the first render, and hydration, always
  // draws the stand-in the server sent. A part prepared since this mounted draws on the press's own
  // render, rather than a render later.
  return {loaded: isWanted ? (loaded?.part ?? part.read()) : undefined};
}

/*
 * Helpers.
 */

/** A part to load apart, which every caller shares once one load succeeds. */
export function createLazyPart<Part>(load: () => Promise<Part>): LazyPart<Part> {
  const state: {part: Part | undefined; loading: Promise<Part> | undefined} = {
    part: undefined,
    loading: undefined
  };
  return {
    read: () => state.part,
    readIsLoading: () => state.loading !== undefined && state.part === undefined,
    load: () => {
      if (state.part !== undefined) {
        return Promise.resolve(state.part);
      }
      state.loading ??= load().then(
        part => {
          state.part = part;
          return part;
        },
        (error: unknown) => {
          state.loading = undefined;
          throw error;
        }
      );
      return state.loading;
    }
  };
}

function wrapPart<Part>(part: Part | undefined): {readonly part: Part} | undefined {
  return part === undefined ? undefined : {part};
}
