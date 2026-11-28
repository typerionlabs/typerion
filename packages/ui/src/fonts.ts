import michroma400 from '@typerionlabs/ui/fonts/michroma-latin-400.woff2?url';
import typerionSans400 from '@typerionlabs/ui/fonts/typerion-sans-latin-400.woff2?url';
import typerionSans600 from '@typerionlabs/ui/fonts/typerion-sans-latin-600.woff2?url';

/*
 * Constants.
 */

/**
 * The first screen's body, headings and semibold controls. Preloading the semibold face keeps a
 * restored title and its chevron from laying out in fallback metrics before the face is ready.
 * Each URL is the one the design system's `@font-face` rules name, so the browser fetches it once.
 */
export const FONT_PRELOADS: readonly string[] = [michroma400, typerionSans400, typerionSans600];
