import {describe, expect, test} from 'vite-plus/test';

import {listArchiveNames, listRPackages, readDescription, readPackageIndex} from '#/sandbox/r/rPackages.ts';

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

describe('readPackageIndex and readDescription', () => {
  test("leaves out an entry whose name or version isn't R's own shape, since both go into archive URLs", () => {
    const index = [
      'Package: glue\nVersion: 1.8.1',
      'Package: evil\nVersion: 1.0/../../x',
      'Package: ../evil\nVersion: 1.0',
      'Package: cli\nVersion: 3.6-5'
    ].join('\n\n');

    expect([...readPackageIndex(index).keys()]).toEqual(['glue', 'cli']);
  });

  test("read the index's versions, and what a package's own description says it needs", () => {
    expect(readPackageIndex('Package: glue\nVersion: 1.8.1\n\nPackage: cli\nVersion: 3.6.5')).toEqual(
      new Map([
        ['glue', '1.8.1'],
        ['cli', '3.6.5']
      ])
    );
    expect(
      readDescription(
        [
          'Package: lifecycle',
          'Version: 1.0.4',
          'Authors@R: c(',
          '    person("Lionel", "Henry"))',
          'Depends: R (>= 3.6)',
          'Imports: cli (>= 3.4.0), glue, rlang (>= 1.1.0),',
          '        utils',
          'LinkingTo: cpp11'
        ].join('\n')
      )
    ).toEqual({name: 'lifecycle', version: '1.0.4', needs: ['cli', 'glue', 'rlang']});
  });
});

describe('listArchiveNames', () => {
  test('names an archive by the version as written and with its last dot a dash', () => {
    expect(listArchiveNames('zoo', '1.8.14')).toEqual(['zoo_1.8.14.tgz', 'zoo_1.8-14.tgz']);
    expect(listArchiveNames('glue', '1')).toEqual(['glue_1.tgz']);
  });
});
