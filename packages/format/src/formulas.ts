/*
 * A text cell's formulas, drawn and checked by KaTeX with one set of options, so a check's verdict is
 * the drawing's. This module holds KaTeX, so a caller loads it only once there is a formula.
 */

import katex, {ParseError} from 'katex';
import type {KatexOptions} from 'katex';

/*
 * Types.
 */

/** Why a formula won't draw, in KaTeX's words, and where in its TeX when KaTeX can say. */
export type FormulaProblem = {
  readonly message: string;
  readonly offset: number | undefined;
};

/*
 * Constants.
 */

const MAX_EXPANSIONS = 1_000;
const MAX_SIZE_EM = 20;

const UNDRAWABLE = 'It is too large or too deeply nested.';

/*
 * Helpers.
 */

/** HTML and MathML from KaTeX, with no authored links, HTML attributes or external resources. */
export function renderMath(tex: string, mode: 'inline' | 'display'): string {
  return katex.renderToString(tex, computeOptions(mode));
}

/** A formula's HTML, or why it won't draw, from one pass of KaTeX. */
export function drawMath(
  tex: string,
  mode: 'inline' | 'display'
): {readonly html: string} | {readonly problem: FormulaProblem} {
  try {
    return {html: renderMath(tex, mode)};
  } catch (error) {
    return {problem: describeFailure(error)};
  }
}

/** Why `tex` won't draw, or `undefined` when it draws. */
export function checkMath(tex: string, mode: 'inline' | 'display'): FormulaProblem | undefined {
  const drawn = drawMath(tex, mode);
  return 'problem' in drawn ? drawn.problem : undefined;
}

/**
 * KaTeX's own reason and place for TeX it can't read. Anything else it throws, such as running out of
 * stack on deep nesting, fails the drawing as surely, and the engine's words mean nothing to an author.
 */
function describeFailure(error: unknown): FormulaProblem {
  if (!(error instanceof ParseError)) {
    return {message: UNDRAWABLE, offset: undefined};
  }
  return {message: error.rawMessage, offset: Number.isFinite(error.position) ? error.position : undefined};
}

function computeOptions(mode: 'inline' | 'display'): KatexOptions {
  return {
    displayMode: mode === 'display',
    output: 'htmlAndMathml',
    throwOnError: true,
    trust: context => context.command === '\\htmlClass' && context.class === 'live-value',
    strict: 'ignore',
    maxExpand: MAX_EXPANSIONS,
    maxSize: MAX_SIZE_EM
  };
}
