/*
 * A part of a running page whose code didn't arrive, as on a page left open across a deploy, tells the
 * app, which says the page couldn't finish loading and offers a reload. Apart from the lazy parts, so a
 * page's head script and its config can name the event without loading React.
 */

/*
 * Constants.
 */

/** What a part of a running page whose code didn't arrive dispatches on `window`. */
export const LATE_CODE_FAILED_EVENT = 'typerion:late-code-failed';

/*
 * Helpers.
 */

/**
 * Tells the app that a part of the running page couldn't load its code.
 * @sideEffect Dispatches `LATE_CODE_FAILED_EVENT` on `window`.
 */
export function reportLateCodeFailure(): void {
  window.dispatchEvent(new Event(LATE_CODE_FAILED_EVENT));
}
