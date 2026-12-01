import mainFont from 'katex/dist/fonts/KaTeX_Main-Regular.woff2?url';
import mathFont from 'katex/dist/fonts/KaTeX_Math-Italic.woff2?url';
import {preload} from 'react-dom';

import stylesheet from 'katex/dist/katex.min.css?url';

/*
 * Constants.
 */

/**
 * The faces almost every formula draws with: upright text and digits, and italic variables. Until they
 * load, a formula is laid out in a system serif whose widths differ by platform, so a late swap can wrap
 * the prose around it onto another line and move the page below.
 */
const FORMULA_FONTS = [mainFont, mathFont] as const;

/*
 * Components.
 */

/**
 * A same-origin file, not inline text, so 30 KB of styles never push the head's script preloads past a
 * server's first chunk. React hoists it once however many prepared cells contain math, and holds their
 * reveal until it applies. Its formula fonts load beside it, so the page paints with them in place.
 * @sideEffect Preloads the formula fonts.
 */
export function MathStyles() {
  for (const font of FORMULA_FONTS) {
    preload(font, {as: 'font', type: 'font/woff2', crossOrigin: 'anonymous'});
  }
  return <link rel="stylesheet" href={stylesheet} precedence="default" />;
}
