/*
 * A part of the page loaded apart from it, such as a picker or a tree, that a resting stand-in holds the
 * place of until it arrives. A failed load, as a page left open across a deploy meets when its chunks
 * are gone, leaves the stand-in in place and is tried again the next time the part is wanted, so it
 * never reaches an error boundary and never sticks until a reload.
 */

import {createElement, lazy, startTransition, useEffect, useEffectEvent, useState} from 'react';
import type {ComponentType, LazyExoticComponent} from 'react';

import {reportLateCodeFailure} from '#/lateCode.ts';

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
 * A part the page needs while `isWanted`, such as a menu, a panel or a drawer. A failed load leaves it
 * out and the rest of the page as it is, tells the app with `reportLateCodeFailure`, and calls
 * `onFailed`, which closes whatever asked for it. It loads again once `attempt` changes, as a new press
 * changes it, or once it is wanted again after a time unwanted.
 * @sideEffect Loads the part, and reports a failure with `reportLateCodeFailure`.
 */
export function useNeededPart<Part>(
  part: LazyPart<Part>,
  isWanted: boolean,
  options: {readonly attempt?: unknown; readonly onFailed?: () => void} = {}
): {readonly loaded: Part | undefined} {
  const {attempt, onFailed} = options;
  // Each try is counted, so a failure and the ask that follows it, batched into one render, still load.
  const [tries, setTries] = useState<{
    readonly count: number;
    readonly failedAt?: {readonly attempt: unknown};
  }>({
    count: 0
  });
  const {failedAt} = tries;
  if (failedAt !== undefined && (!isWanted || failedAt.attempt !== attempt)) {
    setTries({count: tries.count + 1});
  }
  const {loaded} = useLazyPart(
    part,
    isWanted && failedAt === undefined,
    () => {
      reportLateCodeFailure();
      setTries(current => ({count: current.count, failedAt: {attempt}}));
      onFailed?.();
    },
    tries.count
  );
  return {loaded};
}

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

/**
 * A part the server draws with the page, such as a cell's values, loaded apart on the client. It
 * suspends until its code is there, so hydration keeps the server's markup, and draws at once once
 * loaded. A failed load draws nothing in its place, tells the app with `reportLateCodeFailure`, and is
 * tried again by the next one to mount.
 */
export function createDrawnPart<Props extends object>(
  load: () => Promise<ComponentType<Props>>
): ComponentType<Props> {
  const part = createLazyPart(load);
  // `missing` once an attempt's failure is on screen, which the next mount takes as its cue to load again.
  // Any sooner, a mount that suspends and retries would start a new load each time.
  const holder: {Lazy: LazyExoticComponent<ComponentType<Props>>; state: 'loading' | 'missing'} = {
    Lazy: createAttempt(),
    state: 'loading'
  };
  function createAttempt(): LazyExoticComponent<ComponentType<Props>> {
    const attempt = lazy(() =>
      part.load().then(
        component => ({default: component}),
        () => {
          reportLateCodeFailure();
          return {default: Missing};
        }
      )
    );
    function Missing() {
      useEffect(() => {
        if (holder.Lazy === attempt) {
          holder.state = 'missing';
        }
      }, []);
      return undefined;
    }
    return attempt;
  }
  function chooseDrawn(): ComponentType<Props> {
    const loaded = part.read();
    if (loaded !== undefined) {
      return loaded;
    }
    if (holder.state === 'missing') {
      holder.Lazy = createAttempt();
      holder.state = 'loading';
    }
    return holder.Lazy;
  }
  // Chosen once per mount, so a load finishing later never swaps the component and remounts what's drawn.
  function DrawnPart(props: Props) {
    const [Drawn] = useState(chooseDrawn);
    return createElement(Drawn, props);
  }
  return DrawnPart;
}

function wrapPart<Part>(part: Part | undefined): {readonly part: Part} | undefined {
  return part === undefined ? undefined : {part};
}
