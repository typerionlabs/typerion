import {CELL_LANGUAGES} from '@typerionlabs/format/languages';
import type {CellLanguage} from '@typerionlabs/format/languages';
import {afterAll, expect, test} from 'vite-plus/test';

import {disposers, readExport, runFixture, startRuntime} from '#/runtimeHost.fixture.ts';

/*
 * Constants.
 */

const VALUE_LANGUAGES = {
  ts: 'exchange',
  py: 'exchange',
  r: 'exchange',
  sql: 'exchange',
  lua: 'exchange',
  md: undefined,
  data: undefined
} as const satisfies Readonly<Record<CellLanguage, 'exchange' | undefined>>;

const EXCHANGING_LANGUAGES = CELL_LANGUAGES.filter(language => VALUE_LANGUAGES[language] !== undefined);
const LANGUAGE_PAIRS = EXCHANGING_LANGUAGES.flatMap(from =>
  EXCHANGING_LANGUAGES.filter(to => to !== from).map(to => ({from, to}))
);
const EXPECTED_VALUES = JSON.stringify(
  JSON.stringify([
    ['Vega', 34, false, true],
    ['π', 8, true, false]
  ])
);
const NATIVE_TIMEOUT_MS = 180_000;

/*
 * Tests.
 */

afterAll(() => {
  for (const dispose of disposers) {
    dispose();
  }
});

test(
  'retains and computes with values across every directed language pair',
  async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'language-values');
    const failures = runtime.messages.filter(
      message => message.type === 'cell-failed' || message.type === 'cell-skipped'
    );
    for (const {from, to} of LANGUAGE_PAIRS) {
      const verifier = 'verify-' + from + '-' + to;
      const values = runtime.messages.flatMap(message => readExport(message, verifier, 'values') ?? []);
      expect(values, from + ' → ' + to + ': ' + JSON.stringify(failures)).toEqual([EXPECTED_VALUES]);
    }
  },
  NATIVE_TIMEOUT_MS
);
