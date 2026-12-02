import {describe, expect, it} from 'vite-plus/test';

import {
  computeRCompletions,
  computeRHover,
  computeRSignatureHelp,
  findRCall,
  readRCompletionQuestion
} from '#/rSessionLanguage.ts';

/*
 * Constants.
 */

const RNORM = [{name: 'n'}, {name: 'mean', default: '0'}, {name: 'sd', default: '1'}];

/*
 * Tests.
 */

describe('findRCall', () => {
  it('finds the call around the cursor, its argument by position and by name, past nested calls', () => {
    const source = 'rnorm(10, sd = abs(-1), mea';

    expect(findRCall(source, source.length)).toEqual({
      name: 'rnorm',
      argumentIndex: 2,
      argumentName: undefined
    });
    expect(findRCall('rnorm(10, sd = ', 'rnorm(10, sd = '.length)).toMatchObject({argumentName: 'sd'});
    expect(findRCall('x[1', 3)).toBeUndefined();
  });
});

describe('readRCompletionQuestion', () => {
  it("asks for what's typed so far, with the call it's in", () => {
    const source = 'summary(df$ag';

    expect(readRCompletionQuestion(source, source.length)).toEqual({
      kind: 'complete',
      token: 'df$ag',
      call: 'summary'
    });
    expect(readRCompletionQuestion('x <- ', 5)).toBeUndefined();
  });
});

describe('computeRSignatureHelp', () => {
  it('shows the signature with each default, at the argument named or reached by position', () => {
    const help = computeRSignatureHelp({name: 'rnorm', argumentIndex: 0, argumentName: 'sd'}, RNORM);

    expect(help.signatures[0]).toMatchObject({label: 'rnorm(n, mean = 0, sd = 1)', activeParameter: 2});
  });
});

describe('computeRHover', () => {
  const span = {name: 'x', from: 0, to: 1};

  it('shows what R says as plain text, so markup in it never formats', () => {
    const hover = computeRHover(span, {kind: 'hover', summary: ' chr "<b>bold</b> **not** `code`"'});

    expect(hover?.markdown).toBe('```\n chr "<b>bold</b> **not** `code`"\n```');
  });

  it("keeps a printed line that reads as a fence inside the summary's block", () => {
    expect(computeRHover(span, {kind: 'hover', summary: '```\nafter'})?.markdown).toBe(
      '```\n ```\nafter\n```'
    );
  });

  it("shows a function's signature with its help page's title as a comment under it", () => {
    const hover = computeRHover(
      {name: 'rnorm', from: 0, to: 5},
      {kind: 'hover', parameters: RNORM, title: 'The *Normal* Distribution'}
    );

    expect(hover?.markdown).toBe('```r\nrnorm(n, mean = 0, sd = 1)\n# The *Normal* Distribution\n```');
  });

  it("titles the typerion package's own functions, which have no help pages, and no other name", () => {
    const parameters = [{name: 'value', default: undefined}];
    const titleOf = (name: string): string | undefined =>
      computeRHover({name, from: 0, to: name.length}, {kind: 'hover', parameters})?.markdown.split('\n# ')[1];

    expect(titleOf('typerion::date')).toContain('picks from a calendar');
    expect(titleOf('typerion::datetime')).toContain(
      'returned as a POSIXct. Uses tz when supplied, otherwise the reader’s time zone.'
    );
    expect(titleOf('date')).toBeUndefined();
    expect(titleOf('glue::glue')).toBeUndefined();
  });
});

describe('computeRCompletions', () => {
  it("replaces only what's typed after `$` or `::`", () => {
    const source = 'df$ag';

    expect(
      computeRCompletions(source, source.length, {kind: 'complete', token: 'df$ag', items: ['df$age']})
    ).toMatchObject({
      from: 3,
      items: [{label: 'age', edit: {from: 3, to: 5, insert: 'age'}}]
    });
  });
});
