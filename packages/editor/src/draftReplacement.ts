import {readNotebookFile} from '@typerionlabs/format';

import {INACTIVE_DRAFT, reportVersionCaptureError} from '#/draftSaver.ts';
import type {DraftSaver} from '#/draftSaver.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import type {NotebookOpening, NotebookStore, NotebookVersionReason} from '#/types/host.ts';

/**
 * Retires a draft only after the replacement's canonical source can reopen.
 * @sideEffect The returned operation invokes the host replacement and clears resolved journals.
 */
export function createDraftReplacement({
  saver,
  store,
  opening,
  checkIsCurrent,
  install
}: {
  readonly saver: DraftSaver;
  readonly store: NotebookStore;
  readonly opening: NotebookOpening;
  readonly checkIsCurrent: () => boolean;
  readonly install: (opening: NotebookOpening) => void;
}): DraftActionApi['replaceSaved'] {
  const state = {isReplacing: false};
  return async replace => {
    if (state.isReplacing) {
      throw new Error('A replacement is already in progress.');
    }
    if (!checkIsCurrent()) {
      throw new Error(INACTIVE_DRAFT);
    }
    state.isReplacing = true;
    const revision = saver.readRevision();
    const checkUnchanged = (): void => {
      if (!checkIsCurrent()) {
        throw new Error(INACTIVE_DRAFT);
      }
      if (saver.readRevision() !== revision) {
        throw new Error('The draft changed during replacement.');
      }
    };
    try {
      await saver.suspend();
      checkUnchanged();
      const snapshot = saver.readSavedSnapshot();
      await preserveReplacementSource(store, opening.id, saver, checkUnchanged);
      checkUnchanged();
      const receipt = await replace(snapshot);
      checkUnchanged();
      const reopened = await store.readSaved(opening.id);
      checkUnchanged();
      if (reopened === undefined || reopened.id !== opening.id || reopened.version !== receipt.version) {
        throw new Error('The replaced notebook could not be reopened at the committed version.');
      }
      const read = readNotebookFile(reopened.savedText);
      if (read.notebook === undefined) {
        throw new Error(`The replaced notebook cannot be opened: ${read.problems[0].message}`);
      }
      const savedOpening: NotebookOpening = {
        id: reopened.id,
        text: reopened.savedText,
        savedText: reopened.savedText,
        version: reopened.version,
        conflict: undefined,
        journals: []
      };
      saver.discard();
      store.dropJournal(opening.id);
      for (const journal of opening.journals) {
        store.dropJournal(opening.id, journal);
      }
      install(savedOpening);
    } finally {
      state.isReplacing = false;
      if (checkIsCurrent()) {
        saver.resume();
      }
    }
  };
}

/*
 * Helpers.
 */

/** @sideEffect Preserves replaced source before the editor or its recovery journals are discarded. */
export async function captureReplacedDraft(
  store: NotebookStore,
  id: string,
  text: string,
  over: string,
  reason: NotebookVersionReason
): Promise<string | undefined> {
  try {
    const answer = await store.versions?.capture(id, text, over, {reason});
    if (answer === undefined || answer.kind === 'captured') {
      return undefined;
    }
    return answer.kind === 'conflict' ? 'The notebook was changed elsewhere.' : answer.message;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** @sideEffect Captures the page's exact source under the current saved version's concurrency fence. */
async function preserveReplacementSource(
  store: NotebookStore,
  id: string,
  saver: DraftSaver,
  checkUnchanged: () => void
): Promise<void> {
  if (store.versions === undefined) {
    return;
  }
  const text = saver.readText();
  if (text === undefined) {
    throw new Error('The notebook could not be serialized.');
  }
  const current = await store.readSaved(id);
  checkUnchanged();
  if (current === undefined) {
    throw new Error('The saved notebook is no longer available.');
  }
  const reason = saver.checkHasUnsavedText() ? 'conflict' : 'other-writer';
  const warning = await captureReplacedDraft(store, id, text, current.version, reason);
  if (warning !== undefined && reason === 'conflict') {
    throw new Error(warning);
  }
  reportVersionCaptureError(warning);
  checkUnchanged();
}
