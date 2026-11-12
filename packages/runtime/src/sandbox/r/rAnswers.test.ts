import {describe, expect, it} from 'vite-plus/test';

import {readRAnswer} from '#/sandbox/r/rAnswers.ts';
import {MAX_R_COMPLETIONS} from '#/schemas/messages.ts';

/*
 * Tests.
 */

describe('readRAnswer', () => {
  it("reads R's completions as names, an argument's `name = ` as its name, past none of the cap", () => {
    const items = [
      'df$age',
      'na.rm = ',
      'f()',
      ...Array.from({length: MAX_R_COMPLETIONS}, (_, index) => `x${index}`)
    ];

    const answer = readRAnswer('complete', list({token: ['df$a'], items}));

    expect(answer?.kind === 'complete' ? answer.items.slice(0, 3) : []).toEqual(['df$age', 'na.rm', 'x0']);
    expect(answer?.kind === 'complete' ? answer.items.length : 0).toBe(MAX_R_COMPLETIONS);
  });

  it("reads a function's parameters, a default only where R gave one, and its title", () => {
    expect(
      readRAnswer(
        'hover',
        list({names: ['n', 'mean'], defaults: [null, '0'], title: ['The Normal Distribution']})
      )
    ).toEqual({
      kind: 'hover',
      parameters: [{name: 'n'}, {name: 'mean', default: '0'}],
      title: 'The Normal Distribution'
    });
  });

  it("reads a value's summary, and nothing for R's NULL", () => {
    expect(readRAnswer('hover', list({summary: [' num 42']}))).toEqual({kind: 'hover', summary: ' num 42'});
    expect(readRAnswer('signature', {type: 'null'})).toBeUndefined();
  });
});

/*
 * Helpers.
 */

/** An R named list as webR's `toJs()` gives it, each entry a character vector. */
function list(entries: Readonly<Record<string, readonly unknown[]>>) {
  return {
    type: 'list',
    names: Object.keys(entries),
    values: Object.values(entries).map(values => ({type: 'character', values}))
  };
}
