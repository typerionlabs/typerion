import {describe, expect, it} from 'vite-plus/test';

import {listRExports} from '#/cells/rCells.ts';

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/** Far above a linear scan of a megabyte, and far below a quadratic one. */
const BUDGET_MS = 100;

/*
 * Tests.
 */

describe('listRExports', () => {
  it('reads each definition whose roxygen block has `@export`, in order', () => {
    const source = [
      "#' The fitted model.",
      "#' @export",
      'model <- lm(y ~ x)',
      'scratch <- 1',
      "#' @export",
      '`odd name` = 2',
      "#' @export",
      'count <<- 3'
    ].join('\n');
    expect(listRExports(source)).toEqual(['model', 'odd name', 'count']);
  });

  it('shares nothing for an `@export` tag that a blank line cuts off from its definition', () => {
    expect(listRExports("#' @export\n\ncount <- 3")).toEqual([]);
  });

  it('reads a comparison as no definition', () => {
    expect(listRExports("#' @export\ncount == 3")).toEqual([]);
  });

  it('scans a megabyte of roxygen and definitions in linear time', () => {
    const source = "#' @export\nx <- 1\n".repeat(MEGABYTE / 18);
    expect(computeMilliseconds(() => listRExports(source))).toBeLessThan(BUDGET_MS);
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
