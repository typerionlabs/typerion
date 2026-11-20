/*
 * What an R cell's run installed joins the open notebook's lock. The merge itself is pure, in
 * `cranPins.ts`, so it reads without the editor's store.
 */

import type {Notebook} from '@typerionlabs/format';

import {computeCranPinUpdates} from '#/lib/cranPins.ts';
import type {CranPackageNeeds, InstalledCranPackages} from '#/lib/cranPins.ts';
import {packageLockUpdated} from '#/state/notebook.ts';
import type {EditorDispatch} from '#/state/store.ts';

/*
 * Types.
 */

/** The page that keeps the notebook's lock, with the pinner that writes to it. */
export type PinningPage = {
  readonly pin: typeof pinInstalledPackages;
  readonly dispatch: EditorDispatch;
  readonly readNotebook: () => Notebook;
  readonly onEdit: (readNotebook: () => Notebook) => void;
  readonly checkIsOpen: () => boolean;
  /**
   * Keeps what each package a run installed needs, for the Dependencies panel. The page passes it, so a
   * reader's runtime never loads the editor's state to report it.
   */
  readonly hearNeeds: (needs: CranPackageNeeds) => void;
};

/*
 * Helpers.
 */

/**
 * Pins what an R cell's run installed that the lock doesn't pin yet, and saves the notebook as the
 * checker's pins do. A run that installs nothing new, or reports after its page closed, changes nothing.
 * @sideEffect Updates the lock and saves the notebook.
 */
export function pinInstalledPackages(
  page: PinningPage,
  cellName: string,
  installed: InstalledCranPackages
): void {
  if (!page.checkIsOpen()) {
    return;
  }
  const updates = computeCranPinUpdates(page.readNotebook(), cellName, installed);
  if (updates !== undefined) {
    page.dispatch(packageLockUpdated(updates));
    page.onEdit(page.readNotebook);
  }
}
