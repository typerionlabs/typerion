import type {FrameTheme} from '@typerionlabs/runtime';

import {readMediaQuery} from '#/lib/mediaQuery.ts';

/*
 * Constants.
 */

const DARK_SCHEME = '(prefers-color-scheme: dark)';

/*
 * Helpers.
 */

/**
 * The scheme the page paints in, which a cell's frames paint in too: the one the design system's `light`
 * or `dark` class pins on the page, or else the one the reader's system asks for.
 */
export function readFrameTheme(): FrameTheme {
  const pinned = readPinnedTheme(document.documentElement);
  if (pinned !== undefined) {
    return pinned;
  }
  return readMediaQuery(DARK_SCHEME)?.matches ? 'dark' : 'light';
}

/**
 * Calls `onChange` with each scheme the page moves to, as the reader's system or the page's pinned class
 * changes. Returns how to stop.
 * @sideEffect Listens to a media query and to the page's classes.
 */
export function subscribeToFrameTheme(onChange: (theme: FrameTheme) => void): () => void {
  const scheme = readMediaQuery(DARK_SCHEME);
  const listener = (): void => onChange(readFrameTheme());
  scheme?.addEventListener('change', listener);
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, {attributes: true, attributeFilter: ['class']});
  return () => {
    scheme?.removeEventListener('change', listener);
    observer.disconnect();
  };
}

function readPinnedTheme(root: HTMLElement): FrameTheme | undefined {
  if (root.classList.contains('dark')) {
    return 'dark';
  }
  return root.classList.contains('light') ? 'light' : undefined;
}
