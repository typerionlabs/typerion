import {useSyncExternalStore} from 'react';

/*
 * Constants.
 */

const queries = new Map<
  string,
  {readonly matchMedia: typeof window.matchMedia; readonly media: MediaQueryList}
>();

/*
 * Hooks.
 */

/** @sideEffect Subscribes to the reader's preference, with a false server snapshot. */
export function useMediaQuery(query: string): boolean {
  const media = readMediaQuery(query);
  return useSyncExternalStore(
    onChange => {
      media?.addEventListener('change', onChange);
      return () => media?.removeEventListener('change', onChange);
    },
    () => media?.matches ?? false,
    readServerMatches
  );
}

/*
 * Helpers.
 */

/** @sideEffect Reuses a browser media query, or returns nothing during server rendering. */
export function readMediaQuery(query: string): MediaQueryList | undefined {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return undefined;
  }
  const known = queries.get(query);
  if (known?.matchMedia === window.matchMedia) {
    return known.media;
  }
  const media = window.matchMedia(query);
  queries.set(query, {matchMedia: window.matchMedia, media});
  return media;
}

function readServerMatches(): boolean {
  return false;
}
