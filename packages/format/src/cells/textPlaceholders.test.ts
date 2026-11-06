import {describe, expect, it} from 'vite-plus/test';

import {listTextPlaceholders} from '#/cells/textPlaceholders.ts';

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/** Far above a linear scan of a megabyte, and far below a quadratic one. */
const BUDGET_MS = 300;

/*
 * Tests.
 */

describe('listTextPlaceholders', () => {
  it('reads each live value in prose, a formula and a diagram, with a nested brace kept whole', () => {
    const markdown = [
      'The orbit takes ${period.toFixed({digits: 1}.digits)} days.',
      '',
      'So $T = ${period}$ and $$a^3 = ${axis}$$.',
      '',
      '```mermaid',
      'graph LR; A-->|${label}|B',
      '```'
    ].join('\n');
    expect(listTextPlaceholders(markdown).map(placeholder => placeholder.expression)).toEqual([
      'period.toFixed({digits: 1}.digits)',
      'period',
      'axis',
      'label'
    ]);
  });

  it('reads none in code, an escape, a note, a citation, or a `${` never closed', () => {
    const markdown = [
      '```ts',
      'const a = `${b}`;',
      '```',
      'Code `${c}`, an escape \\${d}, a citation [@key, ${e}], and ${f.',
      '',
      '[^note]: A note holds ${g} as text.'
    ].join('\n');
    expect(listTextPlaceholders(markdown)).toEqual([]);
  });

  it('reads a value in a link whose text looks like a citation', () => {
    expect(listTextPlaceholders('[@key, ${a}](https://example.com)').map(entry => entry.expression)).toEqual([
      'a'
    ]);
  });

  it.each([
    ['unclosed `${`', '${'.repeat(MEGABYTE / 2)],
    ['backtick runs of every length', '`a``b'.repeat(MEGABYTE / 5)],
    ['dollars that never close', '$a '.repeat(MEGABYTE / 3)],
    [
      'citations whose locators hold citations',
      `${'[@a, '.repeat(MEGABYTE / 12)}${';@b'.repeat(MEGABYTE / 6)}`
    ],
    ['citations that never close', '[@a, b '.repeat(MEGABYTE / 7)]
  ])('scans a megabyte of %s in linear time', (_, markdown) => {
    expect(computeMilliseconds(() => listTextPlaceholders(markdown))).toBeLessThan(BUDGET_MS);
  });
});

/*
 * Helpers.
 */

function computeMilliseconds(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}
