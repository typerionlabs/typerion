import {useSyncExternalStore} from 'react';

/*
 * Components.
 */

/**
 * False during the server render and hydration, true once React has taken over the page. Controls whose
 * only behavior is a React handler stay disabled until then, so nothing looks ready before it is.
 */
export function useIsHydrated(): boolean {
  return useSyncExternalStore(subscribeToNothing, readClientSnapshot, readServerSnapshot);
}

/*
 * Helpers.
 */

/** Hydration happens once, so there is nothing to subscribe to. */
function subscribeToNothing(): () => void {
  return () => {};
}

function readClientSnapshot(): boolean {
  return true;
}

function readServerSnapshot(): boolean {
  return false;
}
