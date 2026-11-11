import {useApp} from '#/AppProvider.tsx';
import type {OpenDraftAccess} from '#/types/draftActions.ts';

/**
 * Reads the open editor's access for a notebook in a store, from the editors this `AppProvider` has
 * open. Read it when the action runs, never while rendering. An editor
 * has access to give only for a host that acts on its drafts, through a draft action, a draft panel or
 * notebook menu actions. A reader kept past its provider answers `undefined`, since its editors have
 * closed.
 */
export function useOpenDraftAccess(): OpenDraftAccess {
  const {drafts} = useApp();
  return (store, notebookId) => drafts.readAccess(store, notebookId);
}
