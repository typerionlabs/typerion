/*
 * Keeps an open draft's edits in its store: one save at a time, once typing rests, and a journal when
 * the page goes away before a save could land.
 */

import {NotebookWriteError} from '@typerionlabs/format';

import type {DraftHolds} from '#/lib/draftText.ts';
import type {DraftSavedSnapshot} from '#/types/draftActions.ts';
import type {NotebookOpening, NotebookStore, SaveAnswer} from '#/types/host.ts';

export type SaveState =
  | {readonly kind: 'saved'}
  | {readonly kind: 'saving'}
  | {readonly kind: 'conflict'; readonly current: string; readonly problem: string | undefined}
  | {readonly kind: 'failed'; readonly message: string; readonly retry: 'later' | 'next-edit'};

/**
 * Whether the saver still keeps the editor's edits. A discarded saver's draft was replaced, and a stopped
 * one's editor holds a notebook that mustn't be kept. Neither comes back.
 */
export type SaverLife = 'live' | 'stopped' | 'discarded';

export type DraftSaver = {
  readonly start: () => (() => void) | undefined;
  readonly edit: (readText: () => string) => void;
  /**
   * Saves a run's recording once the person has edited here, or a journal of their edits reopened, so the
   * file never keeps an older run's. A draft only opened, followed and run stays as it was saved. A
   * recording is no edit by the person, so it leaves the revision alone.
   */
  readonly record: (readText: () => string) => void;
  readonly leave: () => void;
  readonly keepMine: () => Promise<void>;
  readonly readText: () => string | undefined;
  readonly discard: () => void;
  /**
   * Stops the saver for good after an install that failed partway, so the notebook it left is never
   * saved or journaled. Its last save stays the version a reload opens on.
   */
  readonly stop: () => void;
  readonly readLife: () => SaverLife;
  readonly save: () => Promise<DraftSavedSnapshot>;
  readonly suspend: () => Promise<void>;
  readonly resume: () => void;
  readonly readSavedSnapshot: () => DraftSavedSnapshot;
  readonly readRevision: () => number;
  /**
   * Whether the editor is at rest with nothing unsaved: no edit waiting, no save going, no conflict open,
   * and no field holding a draft it hasn't committed yet.
   */
  readonly checkIsSettled: () => boolean;
  /** Whether the editor holds unsaved text or a conflict, which a newer version mustn't replace. */
  readonly checkHasUnsavedText: () => boolean;
  /** The version the next save goes over: the opened one, or the last one this editor saved. */
  readonly readVersion: () => string;
  /**
   * Settles the editor at a newer saved version installed in place, whose canonical `text` it now holds,
   * with no save sent. The journals it held belonged to the replaced text, so they go, and none is written.
   */
  readonly markInstalled: (version: string, text: string) => void;
};

export const SAVE_DELAY_MS = 800;

/** What a draft's saver and its page refuse with once they no longer act for it. */
export const INACTIVE_DRAFT = 'This draft is no longer active.';
export const RESEND_AFTER_FAILURE_MS = 10_000;

/**
 * Saves `opening`'s edits to `store`. A page's `holds` are the drafts its fields hold, which keep the
 * editor from settling until each is committed or cancelled.
 * @sideEffect The returned saver writes `store` and sets timers.
 */
export function createDraftSaver(
  store: NotebookStore,
  opening: NotebookOpening,
  onState: (state: SaveState) => void,
  checkIsCurrent: () => boolean,
  options: {readonly holds?: DraftHolds} = {}
): DraftSaver {
  const initialState = computeOpeningState(opening);
  const state: {
    version: string;
    savedVersion: string;
    savedText: string;
    text: string;
    readText: (() => string) | undefined;
    lane: Promise<void> | undefined;
    isAgain: boolean;
    conflict: string | undefined;
    journaledText: string | undefined;
    journalCount: number;
    journals: readonly string[];
    life: SaverLife;
    isSuspended: boolean;
    revision: number;
    /** Whether the person has edited here, which a follow's install never counts as. */
    hasOwnEdit: boolean;
    error: string | undefined;
    failureRevision: number | undefined;
    restTimer: ReturnType<typeof setTimeout> | undefined;
    retryTimer: ReturnType<typeof setTimeout> | undefined;
    shown: SaveState;
    reported: SaveState;
  } = {
    version: opening.version,
    savedText: opening.savedText,
    text: opening.text,
    savedVersion: opening.conflict ?? opening.version,
    readText: undefined,
    lane: undefined,
    isAgain: false,
    conflict: opening.conflict,
    journaledText: undefined,
    journalCount: 0,
    journals: opening.journals,
    life: 'live',
    isSuspended: false,
    revision: 0,
    hasOwnEdit: false,
    error: undefined,
    failureRevision: undefined,
    restTimer: undefined,
    retryTimer: undefined,
    shown: initialState,
    reported: initialState
  };
  const readIsLive = (): boolean => state.life === 'live' && checkIsCurrent();
  const show = (next: SaveState, delivery: 'changed' | 'fresh' = 'changed'): void => {
    if (!readIsLive()) {
      return;
    }
    state.shown = next;
    const reported: SaveState = store.readIsCreationPending?.(opening.id) ? {kind: 'saving'} : next;
    if (delivery === 'fresh' || JSON.stringify(reported) !== JSON.stringify(state.reported)) {
      state.reported = reported;
      onState(reported);
    }
  };
  const serialize = (): string | undefined => {
    if (state.readText === undefined) {
      return state.text;
    }
    try {
      state.text = state.readText();
      state.readText = undefined;
      return state.text;
    } catch (error) {
      if (!(error instanceof NotebookWriteError)) {
        throw error;
      }
      state.error = error.message;
      state.failureRevision = state.revision;
      if (state.conflict !== undefined) {
        show({kind: 'conflict', current: state.conflict, problem: error.message});
      } else {
        show({kind: 'failed', message: error.message, retry: 'next-edit'});
      }
      return undefined;
    }
  };
  const markSaved = (version: string, text: string, journalCountAtStart: number): void => {
    state.savedVersion = version;
    state.version = version;
    state.savedText = text;
    const isSuperseded = state.journaledText === text || state.journalCount === journalCountAtStart;
    if (state.journaledText === undefined || isSuperseded) {
      for (const journal of state.journals) {
        store.dropJournal(opening.id, journal);
      }
      state.journals = [];
    }
    if (state.journaledText !== undefined && isSuperseded) {
      state.journaledText = undefined;
      store.dropJournal(opening.id);
    } else if (state.journaledText !== undefined) {
      store.journal(opening.id, state.journaledText, version);
    }
  };
  const applyAnswer = (
    answer: SaveAnswer,
    text: string,
    journalCountAtStart: number,
    revisionAtStart: number
  ): void => {
    if (answer.kind === 'saved') {
      state.conflict = undefined;
      state.error = undefined;
      state.failureRevision = undefined;
      markSaved(answer.version, text, journalCountAtStart);
      reportVersionCaptureError(answer.versionCaptureError);
      show({kind: 'saved'});
    } else if (answer.kind === 'conflict') {
      state.conflict = answer.current;
      state.error = 'The notebook was changed elsewhere.';
      show({kind: 'conflict', current: answer.current, problem: undefined});
    } else {
      state.error = answer.message;
      state.failureRevision = revisionAtStart;
      if (state.conflict !== undefined) {
        show({kind: 'conflict', current: state.conflict, problem: answer.message});
      } else {
        show({kind: 'failed', message: answer.message, retry: 'next-edit'});
      }
    }
  };
  const flush = (): Promise<void> => {
    clearTimeout(state.restTimer);
    if (!readIsLive() || state.isSuspended || state.conflict !== undefined) {
      return Promise.resolve();
    }
    if (state.lane !== undefined) {
      state.isAgain = true;
      return state.lane;
    }
    const text = serialize();
    if (text === undefined || text === state.savedText) {
      return Promise.resolve();
    }
    clearTimeout(state.retryTimer);
    if (state.shown.kind !== 'failed') {
      show({kind: 'saving'});
    }
    return write(text, state.version, 'normal');
  };
  const write = (text: string, over: string, mode: 'normal' | 'keep-mine'): Promise<void> => {
    const journalCountAtStart = state.journalCount;
    const revisionAtStart = state.revision;
    const saveText = (): Promise<SaveAnswer> => {
      if (mode === 'keep-mine') {
        return store.save(opening.id, text, over, {reason: 'conflict'});
      }
      return store.save(opening.id, text, over);
    };
    const pending = (async () => {
      try {
        const answer = await saveText();
        if (readIsLive()) {
          applyAnswer(answer, text, journalCountAtStart, revisionAtStart);
        }
      } catch (error) {
        if (readIsLive()) {
          state.error = describeError(error);
          state.failureRevision = revisionAtStart;
          if (mode === 'keep-mine') {
            show({kind: 'conflict', current: over, problem: state.error});
          } else {
            show({kind: 'failed', message: state.error, retry: 'later'});
            if (!state.isSuspended) {
              state.retryTimer = setTimeout(() => void flush(), RESEND_AFTER_FAILURE_MS);
            }
          }
        }
      }
    })();
    const tracked = pending.then(() => {
      state.lane = undefined;
      if (state.isAgain) {
        state.isAgain = false;
        if (readIsLive() && !state.isSuspended) {
          void flush();
        }
      }
    });
    state.lane = tracked;
    return tracked;
  };
  const requireConfirmedCreation = (): void => {
    if (store.readIsCreationPending?.(opening.id)) {
      throw new Error("This notebook's creation isn't confirmed yet.");
    }
  };
  const readSavedSnapshot = (): DraftSavedSnapshot => {
    requireConfirmedCreation();
    return {notebookId: opening.id, text: state.savedText, version: state.savedVersion};
  };
  const requireSaveAccess = (): void => {
    if (!readIsLive()) {
      throw new Error(INACTIVE_DRAFT);
    }
    if (state.isSuspended) {
      throw new Error('This draft is temporarily unavailable for saving.');
    }
    requireConfirmedCreation();
  };
  /** Holds `readText` as the text to save once typing rests. */
  const queue = (readText: () => string): void => {
    state.readText = readText;
    clearTimeout(state.restTimer);
    if (!state.isSuspended) {
      state.restTimer = setTimeout(() => void flush(), SAVE_DELAY_MS);
    }
  };
  const edit = (readText: () => string): void => {
    if (!readIsLive()) {
      return;
    }
    state.revision += 1;
    state.hasOwnEdit = true;
    queue(readText);
  };
  const throwIfSaveFailed = (): void => {
    if (state.error !== undefined) {
      throw new Error(state.error);
    }
  };
  return {
    start: () => {
      const unsubscribe =
        store.readIsCreationPending === undefined ? undefined : store.subscribe(() => show(state.shown));
      if (store.readIsCreationPending !== undefined) {
        show(state.shown, 'fresh');
      }
      // A journal reopened holds the person's edits.
      if (opening.text !== opening.savedText) {
        state.hasOwnEdit = true;
      }
      if (opening.conflict === undefined && opening.text !== opening.savedText) {
        void flush();
      }
      return unsubscribe;
    },
    edit,
    record: readText => {
      if (readIsLive() && state.hasOwnEdit) {
        queue(readText);
      }
    },
    leave: () => {
      if (!readIsLive()) {
        return;
      }
      const text = serialize();
      if (text !== undefined && (text !== state.savedText || state.lane !== undefined)) {
        store.journal(opening.id, text, state.version);
        state.journaledText = text;
        state.journalCount += 1;
      }
      void flush();
    },
    keepMine: async () => {
      if (!readIsLive() || state.isSuspended || state.lane !== undefined || state.conflict === undefined) {
        return;
      }
      const text = serialize();
      if (text === undefined) {
        return;
      }
      await write(text, state.conflict, 'keep-mine');
      if (readIsLive() && !state.isSuspended) {
        void flush();
      }
    },
    readText: serialize,
    discard: () => {
      state.life = 'discarded';
      clearTimeout(state.restTimer);
      clearTimeout(state.retryTimer);
    },
    readLife: () => state.life,
    stop: () => {
      if (state.life !== 'live') {
        return;
      }
      state.life = 'stopped';
      clearTimeout(state.restTimer);
      clearTimeout(state.retryTimer);
    },
    save: async () => {
      while (true) {
        requireSaveAccess();
        if (state.lane !== undefined) {
          await state.lane;
          throwIfSaveFailed();
          continue;
        }
        if (state.conflict !== undefined) {
          throw new Error(state.error ?? 'The notebook was changed elsewhere.');
        }
        const text = serialize();
        if (text === undefined) {
          throw new Error(state.error ?? 'This notebook couldn’t be saved as a file.');
        }
        if (text === state.savedText) {
          return readSavedSnapshot();
        }
        state.error = undefined;
        await flush();
        throwIfSaveFailed();
      }
    },
    suspend: async () => {
      state.isSuspended = true;
      clearTimeout(state.restTimer);
      clearTimeout(state.retryTimer);
      if (state.lane !== undefined) {
        await state.lane;
      }
    },
    resume: () => {
      if (!readIsLive() || !state.isSuspended) {
        return;
      }
      state.isSuspended = false;
      if (state.shown.kind === 'failed' && state.failureRevision === state.revision) {
        if (state.shown.retry === 'later') {
          state.retryTimer = setTimeout(() => void flush(), RESEND_AFTER_FAILURE_MS);
        }
        return;
      }
      void flush();
    },
    readSavedSnapshot,
    readRevision: () => state.revision,
    checkIsSettled: () =>
      readIsLive() &&
      !state.isSuspended &&
      state.lane === undefined &&
      store.readIsCreationPending?.(opening.id) !== true &&
      !checkHasUnsavedText() &&
      (options.holds === undefined || options.holds.count() === 0),
    checkHasUnsavedText,
    readVersion: () => state.version,
    markInstalled: (version, text) => {
      if (!readIsLive()) {
        return;
      }
      clearTimeout(state.restTimer);
      clearTimeout(state.retryTimer);
      state.version = version;
      state.savedVersion = version;
      state.savedText = text;
      state.text = text;
      state.readText = undefined;
      state.conflict = undefined;
      state.error = undefined;
      state.failureRevision = undefined;
      for (const journal of state.journals) {
        store.dropJournal(opening.id, journal);
      }
      state.journals = [];
      if (state.journaledText !== undefined) {
        state.journaledText = undefined;
        store.dropJournal(opening.id);
      }
      show({kind: 'saved'});
    }
  };

  function checkHasUnsavedText(): boolean {
    return state.readText !== undefined || state.text !== state.savedText || state.conflict !== undefined;
  }
}

export function computeOpeningState(opening: NotebookOpening): SaveState {
  if (opening.conflict !== undefined) {
    return {kind: 'conflict', current: opening.conflict, problem: undefined};
  }
  return opening.text === opening.savedText ? {kind: 'saved'} : {kind: 'saving'};
}

/** @sideEffect Reports a missing history capture without changing the confirmed draft's save state. */
export function reportVersionCaptureError(error: string | undefined): void {
  if (error !== undefined) {
    console.warn('The draft was saved without a notebook version.', error);
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
