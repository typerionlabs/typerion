/*
 * Keeps an open draft's edits in its store: one save at a time, once typing rests, and a journal when
 * the page goes away before a save could land. A save over a version someone else replaced stops saving
 * and waits for the author to choose, while the journal keeps this page's text through a reload.
 */

import {NotebookWriteError} from '@typerionlabs/format';

import type {NotebookOpening, NotebookStore, SaveAnswer} from '#/types/host.ts';

/*
 * Types.
 */

export type SaveState =
  | {readonly kind: 'saved'}
  | {readonly kind: 'saving'}
  /** Someone else saved `current` since this page last did. `problem` is why Keep mine didn't land. */
  | {readonly kind: 'conflict'; readonly current: string; readonly problem: string | undefined}
  /** `retry` says whether it's tried again on its own, or with the next edit. */
  | {readonly kind: 'failed'; readonly message: string; readonly retry: 'later' | 'next-edit'};

/*
 * Constants.
 */

/** A pause in typing this long saves, so a burst of keys costs one write. */
export const SAVE_DELAY_MS = 800;

/** How long a save that failed waits before it's sent again, so a broken store isn't hammered. */
export const RESEND_AFTER_FAILURE_MS = 10_000;

/**
 * @sideEffect The returned saver writes `store` and sets timers.
 */
export function createDraftSaver(
  store: NotebookStore,
  opening: NotebookOpening,
  onState: (state: SaveState) => void
): {
  /** Saves a journaled text the opening started from. Its own call, so making a saver writes nothing. */
  readonly start: () => void;
  /** An edit, whose text is read once typing rests, so a keystroke never writes the whole file. */
  readonly edit: (readText: () => string) => void;
  /** The page is going away, or out of sight: journal what hasn't landed, and save it. */
  readonly leave: () => void;
  /** Saves this page's text over the version that conflicted. */
  readonly keepMine: () => Promise<void>;
  /** This page's text as it stands, or `undefined` when it can't be written. */
  readonly readText: () => string | undefined;
  /** Stops saving and journaling for good, as when the author takes the other version. */
  readonly discard: () => void;
} {
  const state: {
    version: string;
    savedText: string;
    text: string;
    readText: (() => string) | undefined;
    isInFlight: boolean;
    isAgain: boolean;
    conflict: string | undefined;
    /** The text of this page's own journal, while it has one, and how many it has written. */
    journaledText: string | undefined;
    journalCount: number;
    /** The journals the opening listed, until its text is saved or discarded. */
    journals: readonly string[];
    isKeeping: boolean;
    isDiscarded: boolean;
    restTimer: ReturnType<typeof setTimeout> | undefined;
    retryTimer: ReturnType<typeof setTimeout> | undefined;
    shown: SaveState;
  } = {
    version: opening.version,
    savedText: opening.savedText,
    text: opening.text,
    readText: undefined,
    isInFlight: false,
    isAgain: false,
    conflict: opening.conflict,
    journaledText: undefined,
    journalCount: 0,
    journals: opening.journals,
    isKeeping: false,
    isDiscarded: false,
    restTimer: undefined,
    retryTimer: undefined,
    shown: computeOpeningState(opening)
  };
  const show = (next: SaveState): void => {
    if (JSON.stringify(next) !== JSON.stringify(state.shown)) {
      state.shown = next;
      onState(next);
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
      show({kind: 'failed', message: error.message, retry: 'next-edit'});
      return undefined;
    }
  };
  /**
   * A save that landed resolves every journal the opening listed, so they go. So does
   * this page's own journal when it holds the very text saved, or was written before the save started,
   * which then holds older text. One written while the save was on its way holds newer text, so it stays,
   * and the store moves it over the new version.
   */
  const markSaved = (version: string, text: string, journalCountAtStart: number): void => {
    state.version = version;
    state.savedText = text;
    for (const journal of state.journals) {
      store.dropJournal(opening.id, journal);
    }
    state.journals = [];
    const isSuperseded = state.journaledText === text || state.journalCount === journalCountAtStart;
    if (state.journaledText !== undefined && isSuperseded) {
      state.journaledText = undefined;
      store.dropJournal(opening.id);
    }
  };
  const applyAnswer = (answer: SaveAnswer, text: string, journalCountAtStart: number): void => {
    if (answer.kind === 'saved') {
      markSaved(answer.version, text, journalCountAtStart);
      show({kind: 'saved'});
      return;
    }
    if (answer.kind === 'conflict') {
      state.conflict = answer.current;
      show({kind: 'conflict', current: answer.current, problem: undefined});
      return;
    }
    show({kind: 'failed', message: answer.message, retry: 'next-edit'});
  };
  const flush = async (): Promise<void> => {
    clearTimeout(state.restTimer);
    if (state.isDiscarded || state.conflict !== undefined) {
      return;
    }
    const text = serialize();
    if (text === undefined || text === state.savedText) {
      return;
    }
    if (state.isInFlight) {
      state.isAgain = true;
      return;
    }
    clearTimeout(state.retryTimer);
    state.isInFlight = true;
    // A failure stays said until a save lands, so a retry doesn't flicker it away and back.
    if (state.shown.kind !== 'failed') {
      show({kind: 'saving'});
    }
    const journalCountAtStart = state.journalCount;
    try {
      applyAnswer(await store.save(opening.id, text, state.version), text, journalCountAtStart);
    } catch (error) {
      show({kind: 'failed', message: describeError(error), retry: 'later'});
      state.retryTimer = setTimeout(() => void flush(), RESEND_AFTER_FAILURE_MS);
    } finally {
      state.isInFlight = false;
    }
    if (state.isAgain) {
      state.isAgain = false;
      void flush();
    }
  };
  return {
    start: () => {
      if (opening.conflict === undefined && opening.text !== opening.savedText) {
        void flush();
      }
    },
    edit: readText => {
      state.readText = readText;
      clearTimeout(state.restTimer);
      state.restTimer = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    leave: () => {
      if (state.isDiscarded) {
        return;
      }
      const text = serialize();
      if (text !== undefined && text !== state.savedText) {
        store.journal(opening.id, text, state.version);
        state.journaledText = text;
        state.journalCount += 1;
        // This page's text was built from the journal it adopted, so its own journal holds that too.
        const [adopted, ...waiting] = state.journals;
        if (adopted !== undefined) {
          store.dropJournal(opening.id, adopted);
          state.journals = waiting;
        }
      }
      void flush();
    },
    keepMine: async () => {
      const text = serialize();
      const over = state.conflict;
      // A second press while the first is on its way would save over a version it just replaced.
      if (text === undefined || over === undefined || state.isKeeping) {
        return;
      }
      state.isKeeping = true;
      const journalCountAtStart = state.journalCount;
      try {
        const answer = await store.save(opening.id, text, over);
        if (answer.kind === 'saved') {
          state.conflict = undefined;
        }
        applyAnswer(answer, text, journalCountAtStart);
      } catch (error) {
        show({kind: 'conflict', current: over, problem: describeError(error)});
      } finally {
        state.isKeeping = false;
      }
      // Edits typed while it was on its way are saved in turn.
      void flush();
    },
    readText: serialize,
    discard: () => {
      state.isDiscarded = true;
      clearTimeout(state.restTimer);
      clearTimeout(state.retryTimer);
    }
  };
}

/*
 * Helpers.
 */

export function computeOpeningState(opening: NotebookOpening): SaveState {
  if (opening.conflict !== undefined) {
    return {kind: 'conflict', current: opening.conflict, problem: undefined};
  }
  return opening.text === opening.savedText ? {kind: 'saved'} : {kind: 'saving'};
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
