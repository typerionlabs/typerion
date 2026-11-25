import {describe, expect, it} from 'vite-plus/test';

import {listRExportPositions, listRExports, readRNameAt} from '#/cells/rCells.ts';

/*
 * Constants.
 */

const MEGABYTE = 1_000_000;

/**
 * A megabyte parses in milliseconds when linear. A quadratic or backtracking
 * regression takes minutes, so this catches blowups without failing under
 * shared CPU load.
 */
const CATASTROPHIC_MS = 3000;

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

  it('exports the tagged definition when several R statements share a line', () => {
    expect(listRExports("#' @export\nvalue <- c('a', \"b\"); private <- 2")).toEqual(['value']);
    expect(listRExports("#' @export\nvalue <- c(\n'a',\n\"b\"\n)\nprivate <- 2")).toEqual(['value']);
  });

  it('shares nothing for an `@export` tag that a blank line cuts off from its definition', () => {
    expect(listRExports("#' @export\n\ncount <- 3")).toEqual([]);
  });

  it('reads a comparison as no definition', () => {
    expect(listRExports("#' @export\ncount == 3")).toEqual([]);
  });

  it('scans a megabyte of roxygen and definitions in linear time', {tags: ['@timing']}, () => {
    const source = "#' @export\nx <- 1\n".repeat(MEGABYTE / 18);
    expect(computeMilliseconds(() => listRExports(source))).toBeLessThan(CATASTROPHIC_MS);
  });
});

describe('readRNameAt', () => {
  it('reads a bare or namespaced name, a `$` chain only as a chain, and nothing in a string or a comment', () => {
    const source = 'x <- stats::rnorm(df$age) # mean\nlabel <- "rnorm"';

    expect(readRNameAt(source, source.indexOf('rnorm') + 1, 'name')?.name).toBe('stats::rnorm');
    expect(readRNameAt(source, source.indexOf('age'), 'chain')).toEqual({name: 'df$age', from: 18, to: 24});
    expect(readRNameAt(source, source.indexOf('df') + 1, 'name')?.name).toBe('df');
    expect(readRNameAt(source, source.indexOf('mean') + 1, 'name')).toBeUndefined();
    expect(readRNameAt(source, source.lastIndexOf('rnorm') + 1, 'name')).toBeUndefined();
  });
});

describe('listRExportPositions', () => {
  it('keeps UTF-16 coordinates through astral text and CRLF, inside raw backtick names', () => {
    const source = [
      '# 🪐',
      "#' @export",
      'model <- 1',
      "#' @export",
      '`raw 🪐 name` = 2',
      "#' @export",
      '`a\\u0062` <<- 3'
    ].join('\r\n');
    const positions = listRExportPositions(source);
    expect(positions.get('model')).toEqual({from: 18, to: 23});
    expect([...positions.keys()]).toEqual(['model', 'raw 🪐 name', 'a\\u0062']);
    for (const name of positions.keys()) {
      const span = positions.get(name);
      const from = source.indexOf(name);
      expect(span).toEqual({from, to: from + name.length});
      expect(source.slice(span?.from, span?.to)).toBe(name);
    }
    expect([...positions.keys()]).toEqual(listRExports(source));
  });

  it('preserves canonical roxygen, ASCII, assignment and deduplication boundaries', () => {
    const source = [
      '# @export',
      'unmarked <- 0',
      "#' @export",
      "#' Documentation after the tag.",
      'first <- 1',
      "#' @export",
      '`first` = 2',
      "#' @export",
      '`odd name` <<- 3',
      "#' @export",
      '',
      'blank <- 4',
      "#' @export",
      '# Ordinary comments interrupt roxygen.',
      'comment <- 5',
      "#' @export",
      ' indented <- 6',
      "#' @export",
      'éclair <- 7',
      "#' @export",
      'compared == 8',
      "#' @export extra",
      'extra <- 9',
      "#' @export",
      '.2 <- 10',
      "#' @export",
      'dot.name_2 = 11',
      "#' @export",
      '"fake <- 12"',
      'note <- "#\' @export\\nfake <- 13"'
    ].join('\n');
    const positions = listRExportPositions(source);
    expect([...positions.keys()]).toEqual(['first', 'odd name', '.2', 'dot.name_2']);
    expect([...positions.keys()]).toEqual(listRExports(source));
    for (const name of positions.keys()) {
      const from = source.indexOf(name);
      const span = positions.get(name);
      expect(span).toEqual({from, to: from + name.length});
      expect(source.slice(span?.from, span?.to)).toBe(name);
    }
    expect(listRExportPositions("#' @export\ncount == 3")).toEqual(new Map());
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
