import {afterAll, expect, test} from 'vite-plus/test';

import {disposers, runAndWait, startRuntime} from '#/runtimeHost.fixture.ts';

/*
 * Constants.
 */

const LOAD_MS = 120_000;
const SOURCE = `#' @export
planets <- data.frame(name = c('Mars', 'Venus'), mass = c(0.107, 0.815))
#' @export
empty <- data.frame(name = character(), mass = numeric())
#' @export
missing <- data.frame(name = NA_character_, mass = NA_real_)
#' @export
sizes <- factor(c('small', 'big'), levels = c('small', 'big'))
#' @export
count <- nrow(planets)
#' @export
fit <- function(x) x * 2`;

/*
 * Tests.
 */

afterAll(() => {
  for (const dispose of disposers) {
    dispose();
  }
});

test(
  'a real R run reports retained column types even with no rows or only missing values',
  async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [{name: 'shared', language: 'r', source: SOURCE}]);
    const result = runtime.messages.find(
      message => message.type === 'cell-finished' && message.name === 'shared'
    );
    if (result?.type !== 'cell-finished') {
      throw new Error(JSON.stringify(runtime.messages));
    }
    expect(result.rShares?.shares).toEqual([
      {name: 'planets', type: '{"name":string;"mass":number}[]'},
      {name: 'empty', type: '{"name":string;"mass":number}[]'},
      {name: 'missing', type: '{"name":string|null;"mass":number|null}[]'},
      {name: 'sizes', type: '("small"|"big")[]'},
      {name: 'count', type: 'number'},
      {name: 'fit', type: 'R'}
    ]);
  },
  LOAD_MS
);
