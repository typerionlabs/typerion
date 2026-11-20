import {describe, expect, it} from 'vite-plus/test';

import {computeFormulaProblems} from '#/formulaProblems.ts';

/*
 * Tests.
 */

describe('computeFormulaProblems', () => {
  it('underlines the command a formula will not draw, past a live value before it', async () => {
    const source = 'So $a = ${cell.x.y} + \\nope{b}$ and $c^2$.';
    const [problem, ...rest] = await computeFormulaProblems([textCell('text', source)]);
    expect(rest).toEqual([]);
    expect(problem && source.slice(problem.span?.from, problem.span?.to)).toBe('\\nope');
    expect(problem?.message).toBe('This formula will not draw: Undefined control sequence: \\nope');
  });

  it('places a note formula in the cell, where its live value is not filled', async () => {
    const source = 'See [^a].\n\n[^a]: Where $x = \\frac{1}$.\n';
    const [problem] = await computeFormulaProblems([textCell('text', source)]);
    expect(problem?.span?.from).toBeGreaterThan(source.indexOf('[^a]:'));
    expect(problem?.span?.to).toBeLessThanOrEqual(source.lastIndexOf('$') + 1);
  });

  it('refuses what the page refuses to draw, such as unbounded macro expansion', async () => {
    const source = '$$\\def\\loop{\\loop}\\loop$$';
    expect(await computeFormulaProblems([textCell('text', source)])).toHaveLength(1);
  });

  it('has nothing to say about cells whose formulas draw, or that are not text', async () => {
    const cells = [
      textCell('good', 'So $a = ${cell.x.y}$ and $$\\sum_i i$$.'),
      {name: 'code', language: 'ts', source: 'export const x = "$\\\\nope$";'} as const
    ];
    expect(await computeFormulaProblems(cells)).toEqual([]);
  });
});

/*
 * Helpers.
 */

function textCell(name: string, source: string) {
  return {name, language: 'md', source} as const;
}
