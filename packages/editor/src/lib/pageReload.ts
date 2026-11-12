/*
 * Constants.
 */

const KEY_PREFIX = 'typerion:page-reload';

/*
 * Helpers.
 */

/**
 * Whether the one reload for `version` at `address` is already spent, or can't be recorded in
 * `storage`, so the page shows why it can't be shown instead of waiting on a reload.
 */
export function checkIsPageReloadSpent(
  storage: Storage | undefined,
  address: string,
  version: number
): boolean {
  if (storage === undefined) {
    return true;
  }
  try {
    return storage.getItem(readKey(address, version)) !== null;
  } catch {
    return true;
  }
}

/**
 * Whether a page may reload once to pick up newer scripts for `version` at `address`: `reload` the first
 * time, recorded in `storage`, and `refuse` after that. A guard that can't be recorded, with no storage
 * or one that throws, refuses, so a page never reloads in a loop.
 * @sideEffect Writes `storage`.
 */
export function claimPageReload(
  storage: Storage | undefined,
  address: string,
  version: number
): 'reload' | 'refuse' {
  if (storage === undefined) {
    return 'refuse';
  }
  const key = readKey(address, version);
  try {
    if (storage.getItem(key) !== null) {
      return 'refuse';
    }
    storage.setItem(key, '1');
    return 'reload';
  } catch {
    return 'refuse';
  }
}

/** @sideEffect Reloads the page, which opens it afresh from its store. */
export function reloadPage(): void {
  window.location.reload();
}

function readKey(address: string, version: number): string {
  return `${KEY_PREFIX}:${version}:${address}`;
}
