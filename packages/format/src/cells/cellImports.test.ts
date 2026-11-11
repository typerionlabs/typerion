import {describe, expect, test} from 'vite-plus/test';

import {listPythonCellImports, listRCellImports} from '#/cells/cellImports.ts';

/*
 * Tests.
 */

describe('listPythonCellImports', () => {
  test('reads sibling import forms while leaving unrelated modules and quoted text alone', () => {
    expect(
      listPythonCellImports(
        [
          'from cell.fetch_users import rows',
          '  import cell.totals',
          'from cell.fetch_users import (count,)',
          'from cellar import wine',
          "text = 'from cell.quoted import nothing'",
          'import cell.first_pass, cell.second as second, numpy',
          'from cell import third, fourth_step as fourth',
          'from cell import (',
          '    fifth,',
          ')'
        ].join('\n')
      )
    ).toEqual(['fetch-users', 'third', 'fourth-step', 'fifth', 'totals', 'first-pass', 'second']);
  });
});

describe('listRCellImports', () => {
  test('reads sibling namespaces without treating quoted or commented examples as dependencies', () => {
    expect(
      listRCellImports(
        [
          'rows <- cell.fetch_users::rows',
          'n <- cell.totals:::count + cell.fetch_users::count',
          'text <- "cell.quoted::nothing"',
          "other <- 'cell.single::nothing'",
          '# cell.commented::nothing',
          'mycell.x::y',
          'f(cell.first_pass::value)'
        ].join('\n')
      )
    ).toEqual(['fetch-users', 'totals', 'first-pass']);
  });
});
