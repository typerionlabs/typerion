/*
 * Helpers.
 */

/** None where storage is refused. */
export function readLocalKeys(): readonly string[] {
  try {
    return Array.from({length: localStorage.length}, (_, index) => localStorage.key(index) ?? '');
  } catch {
    return [];
  }
}

/** `undefined` where storage is refused, as a sandboxed or locked-down page refuses it. */
export function readLocal(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * A browser may refuse a write, as a private window or a full store does, so the caller says what that
 * means for it.
 * @sideEffect Writes `localStorage`.
 */
export function writeLocal(
  key: string,
  value: string
): {readonly outcome: 'kept'} | {readonly outcome: 'refused'; readonly error: unknown} {
  try {
    localStorage.setItem(key, value);
    return {outcome: 'kept'};
  } catch (error) {
    return {outcome: 'refused', error};
  }
}

/** @sideEffect Removes from `localStorage`, unless the browser refuses. */
export function removeLocal(
  key: string
): {readonly outcome: 'kept'} | {readonly outcome: 'refused'; readonly error: unknown} {
  try {
    localStorage.removeItem(key);
    return {outcome: 'kept'};
  } catch (error) {
    return {outcome: 'refused', error};
  }
}
