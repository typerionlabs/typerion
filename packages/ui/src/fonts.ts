import michroma400 from '@typerionlabs/ui/fonts/michroma-latin-400.woff2?url';
import typerionSans400 from '@typerionlabs/ui/fonts/typerion-sans-latin-400.woff2?url';

/*
 * Constants.
 */

/**
 * The font files a page preloads, so its first paint is already in them: the body face and the
 * titles' face, since a title is on every first screen. The semibold face isn't: a preload finishes
 * before the first paint, and every extra one delays it on a slow phone. Each URL is the one the design
 * system's `@font-face` rules name, so the browser fetches the file once.
 */
export const FONT_PRELOADS: readonly string[] = [michroma400, typerionSans400];
