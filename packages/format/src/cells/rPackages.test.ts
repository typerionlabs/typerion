import {describe, expect, test} from 'vite-plus/test';

import {listRPackages, listRPackageUses} from '#/cells/rPackages.ts';

/*
 * Tests.
 */

describe('listRPackages', () => {
  test('reads no package from a notebook a cell imports, and still reads a package with dots in its name', () => {
    expect(
      listRPackages(
        [
          'x <- typerion.lab.fits::peak',
          'y <- typerion.handle.milo.my_data:::readings',
          'z <- data.table::fread'
        ].join('\n')
      )
    ).toEqual(['data.table']);
  });

  test("lists each CRAN package a cell uses, and none of R's own or a cell's", () => {
    expect(
      listRPackages(
        [
          'library(glue)',
          'require("cli")',
          "requireNamespace('rlang')",
          'x <- dplyr::filter(df, n > 1) |> stats::na.omit()',
          'y <- cell.source::value',
          '# library(commented)',
          'suppressPackageStartupMessages(library(tidyr))',
          '`%>%` <- magrittr::`%>%`',
          'library(glue)'
        ].join('\n')
      )
    ).toEqual(['glue', 'cli', 'tidyr', 'rlang', 'dplyr', 'magrittr']);
  });

  test('reads no package from text, a list, or a name held in a variable', () => {
    expect(
      listRPackages(
        [
          'x <- sprintf("ns::%s", 1)',
          'message("see std::vector")',
          'library(pkg, character.only = TRUE)',
          'requireNamespace(name)',
          'z <- x$y::z'
        ].join('\n')
      )
    ).toEqual([]);
  });
});

describe('listRPackageUses', () => {
  test("places each use at its package's name, in a string or before `::`", () => {
    const source = 'library(glue)\nrequire("cli")\nx <- dplyr::filter(df)\nlibrary(stats)';

    expect(listRPackageUses(source).map(use => ({...use, text: source.slice(use.from, use.to)}))).toEqual([
      {name: 'glue', from: 8, to: 12, text: 'glue'},
      {name: 'cli', from: 23, to: 26, text: 'cli'},
      {name: 'dplyr', from: 34, to: 39, text: 'dplyr'}
    ]);
  });
});
