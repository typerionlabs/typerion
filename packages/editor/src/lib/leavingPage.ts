/*
 * A page being left, and the route modules it was still loading. A browser leaving a page stops its loads,
 * and WebKit and Firefox fail each import still on its way. The router reloads a page whose route module
 * failed to load, which is right after a deploy replaced the module, but over a navigation the reload pulls
 * the reader back to the page they were leaving. A route's error page shown as the page goes would flash the
 * same failure. This module imports nothing, so any host's router can follow it on every first load.
 */

/*
 * Constants.
 */

/** Whether this page is being left: from the browser asking to unload it, until the reader is back. */
const state: {isLeaving: boolean; stop: (() => void) | undefined} = {isLeaving: false, stop: undefined};

const listeners = new Set<() => void>();

/*
 * Helpers.
 */

/** True from a navigation's start until the page unloads, or the reader acts on it again. */
export function checkIsLeaving(): boolean {
  return state.isLeaving;
}

/**
 * Calls `onChange` each time the page starts or stops being left, so a page that hid an error as it was
 * left shows it again once the reader is back.
 * @sideEffect Listens until the returned function stops it.
 */
export function subscribeLeaving(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

/**
 * Lets a route module whose import failed as the page was being left go, so the router doesn't reload over
 * the navigation, and leaves a failure any other time to the router's reload, which recovers a module a
 * deploy removed. A reader who presses or types again is still here, as one whose navigation turned into a
 * download or a cancelled prompt is. Calling it again while following returns the same stop.
 * @sideEffect Registers window listeners until the returned function stops them.
 */
export function followLeavingPage(): () => void {
  if (state.stop !== undefined) {
    return state.stop;
  }
  const leave = (): void => {
    setLeaving(true);
  };
  const stay = (): void => {
    setLeaving(false);
  };
  // Vite's preload helper says so of every dynamic import that fails, and a cancelled event settles the
  // import without throwing.
  const letGo = (event: Event): void => {
    if (state.isLeaving) {
      event.preventDefault();
    }
  };
  window.addEventListener('beforeunload', leave);
  window.addEventListener('pageshow', stay);
  window.addEventListener('pointerdown', stay, {capture: true});
  window.addEventListener('keydown', stay, {capture: true});
  window.addEventListener('vite:preloadError', letGo);
  state.stop = () => {
    window.removeEventListener('beforeunload', leave);
    window.removeEventListener('pageshow', stay);
    window.removeEventListener('pointerdown', stay, {capture: true});
    window.removeEventListener('keydown', stay, {capture: true});
    window.removeEventListener('vite:preloadError', letGo);
    state.stop = undefined;
    setLeaving(false);
  };
  return state.stop;
}

/** @sideEffect Sets the leaving state and tells each subscriber when it changes. */
function setLeaving(isLeaving: boolean): void {
  if (state.isLeaving === isLeaving) {
    return;
  }
  state.isLeaving = isLeaving;
  for (const onChange of listeners) {
    onChange();
  }
}
