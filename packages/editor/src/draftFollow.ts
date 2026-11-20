/*
 * When an open draft follows a version someone else saved, such as an agent's. It follows once the
 * notices have gone quiet, one follow at a time, to the newest version it has heard of, and only while
 * the tab is visible and the editor holds nothing unsaved. An editor with unsaved text never follows: its
 * next save meets the version conflict, which says so.
 */

import {SAVE_DELAY_MS} from '#/draftSaver.ts';
import type {ChangeAuthor, NotebookChange} from '#/types/host.ts';

/*
 * Types.
 */

export type DraftFollow = {
  /**
   * Takes a store's notice. Only a change to this notebook counts: one at a newer version by someone
   * else, or one the store may have missed.
   */
  readonly hear: (change: NotebookChange | undefined) => void;
  /** Called on an edit. A follow waiting to happen is dropped, so typing always wins. */
  readonly cancel: () => void;
  /** Called when an editor opens, so a follow waiting for one runs now. */
  readonly resume: () => void;
  /** Stops following, for an editor that's closing. */
  readonly stop: () => void;
};

/**
 * How a follow ended: it installed the newer version or left the editor as it was, or it gave way to a
 * field the person opened meanwhile, and follows again once that field is closed.
 */
export type FollowOutcome = 'followed' | 'gave-way';

/*
 * Constants.
 */

/**
 * How long the notices must be quiet before the editor follows, so a burst of saves is one re-read. It's
 * the saver's own rest, the wait that tells a person's typing has paused.
 */
export const FOLLOW_QUIET_MS = SAVE_DELAY_MS;

/**
 * Follows `notebookId` to the newest version heard of, through `follow`, which re-reads and installs it.
 * @sideEffect The returned follow sets timers and listens for the tab becoming visible.
 */
export function createDraftFollow(options: {
  readonly notebookId: string;
  /** The version the editor shows now. */
  readonly readVersion: () => string;
  /** Whether an editor is open at all. One that isn't yet, or never opens, is followed when it does. */
  readonly checkIsOpen: () => boolean;
  /** Whether the editor is at rest with nothing unsaved, and so may follow now. */
  readonly checkIsSettled: () => boolean;
  /** Whether it holds unsaved text, which a follow never replaces. Short of that, a busy editor waits. */
  readonly checkHasUnsavedText: () => boolean;
  readonly checkIsVisible: () => boolean;
  /** Calls `listener` when the tab becomes visible. Returns how to stop. */
  readonly listenForVisible: (listener: () => void) => () => void;
  /** Re-reads and installs the newest version, given the notice of the newest one heard. */
  readonly follow: (heard: NotebookChange) => Promise<FollowOutcome>;
}): DraftFollow {
  const state: {
    heard: NotebookChange | undefined;
    timer: ReturnType<typeof setTimeout> | undefined;
    following: Promise<void> | undefined;
    isWaitingToBeSeen: boolean;
    isWaitingToOpen: boolean;
    isStopped: boolean;
  } = {
    heard: undefined,
    timer: undefined,
    following: undefined,
    isWaitingToBeSeen: false,
    isWaitingToOpen: false,
    isStopped: false
  };
  const stopListening = options.listenForVisible(() => {
    if (state.isWaitingToBeSeen) {
      state.isWaitingToBeSeen = false;
      run();
    }
  });
  return {hear, cancel, resume, stop};

  function hear(change: NotebookChange | undefined): void {
    if (state.isStopped || change === undefined || change.notebookId !== options.notebookId) {
      return;
    }
    if (!('isMissed' in change) && (change.by === undefined || change.version === options.readVersion())) {
      return;
    }
    state.heard = change;
    // A follow under way re-reads once more when it ends, which its own end schedules.
    if (state.following === undefined) {
      wait();
    }
  }

  function cancel(): void {
    clearTimeout(state.timer);
    state.timer = undefined;
    state.isWaitingToBeSeen = false;
    state.isWaitingToOpen = false;
    state.heard = undefined;
  }

  function resume(): void {
    if (state.isWaitingToOpen) {
      state.isWaitingToOpen = false;
      run();
    }
  }

  function stop(): void {
    cancel();
    state.isStopped = true;
    stopListening();
  }

  function wait(): void {
    clearTimeout(state.timer);
    state.timer = setTimeout(run, FOLLOW_QUIET_MS);
  }

  function run(): void {
    state.timer = undefined;
    // One follow at a time. A notice heard during it re-reads once it ends.
    if (state.following !== undefined) {
      return;
    }
    if (state.isStopped || state.heard === undefined || checkIsVersion(state.heard, options.readVersion())) {
      return;
    }
    if (!options.checkIsOpen()) {
      state.isWaitingToOpen = true;
      return;
    }
    if (!options.checkIsVisible()) {
      state.isWaitingToBeSeen = true;
      return;
    }
    // Unsaved text stays as typed. Its next save meets the conflict, which says the notebook changed.
    if (options.checkHasUnsavedText()) {
      state.heard = undefined;
      return;
    }
    // An editor saving, replacing or reopening holds nothing unsaved, so it follows once it's at rest.
    if (!options.checkIsSettled()) {
      wait();
      return;
    }
    const heard = state.heard;
    state.following = options
      .follow(heard)
      // A follow that fails leaves the editor as it was, and its next save meets the conflict.
      .catch((): FollowOutcome => 'followed')
      .then(outcome => {
        state.following = undefined;
        if (state.isStopped) {
          return;
        }
        // A version that gave way waits again, as an editor not yet settled does, so it installs once the
        // field is closed.
        if (outcome === 'gave-way' || (state.heard !== undefined && !checkIsSameNotice(state.heard, heard))) {
          wait();
        }
      });
  }
}

/*
 * Helpers.
 */

/**
 * Who to credit for the version a follow read: the author of the notice heard, only when the read found
 * that very version. A later one says nothing of who saved it.
 */
export function computeFollowAuthor(heard: NotebookChange, readVersion: string): ChangeAuthor | undefined {
  return 'isMissed' in heard || heard.version !== readVersion ? undefined : heard.by;
}

/** Whether two notices name one version. A missed change names none, so it's the same only as itself. */
function checkIsSameNotice(change: NotebookChange, other: NotebookChange): boolean {
  return change === other || ('isMissed' in other ? false : checkIsVersion(change, other.version));
}

/** Whether `change` names `version`, which a missed change never does, since it names none. */
function checkIsVersion(change: NotebookChange, version: string): boolean {
  return !('isMissed' in change) && change.version === version;
}
