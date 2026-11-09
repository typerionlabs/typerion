import katex from 'katex';

/*
 * Constants.
 */

const MAX_EXPANSIONS = 1_000;
const MAX_SIZE_EM = 20;

/*
 * Helpers.
 */

/** HTML and MathML from KaTeX, with no authored links, HTML attributes or external resources. */
export function renderMath(tex: string, mode: 'inline' | 'display'): string {
  return katex.renderToString(tex, {
    displayMode: mode === 'display',
    output: 'htmlAndMathml',
    throwOnError: true,
    trust: context => context.command === '\\htmlClass' && context.class === 'live-value',
    strict: 'ignore',
    maxExpand: MAX_EXPANSIONS,
    maxSize: MAX_SIZE_EM
  });
}
