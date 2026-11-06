/*
 * Constants.
 */

/**
 * On the server render's `<html>` until React has taken over the page. Whatever changes the page's DOM
 * from outside, as the preview camera does, waits for it to go: a change made before hydration fails
 * it, and React then renders the whole tree again, dropping the change and every element found before.
 */
export const HYDRATING_ATTRIBUTE = 'data-hydrating';
