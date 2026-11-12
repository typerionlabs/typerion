import {readNotebookFile} from '@typerionlabs/format';

import {INACTIVE_DRAFT} from '#/draftSaver.ts';
import type {DraftSaver} from '#/draftSaver.ts';
import type {DraftActionApi} from '#/types/draftActions.ts';
import type {NotebookOpening, NotebookStore} from '#/types/host.ts';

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
