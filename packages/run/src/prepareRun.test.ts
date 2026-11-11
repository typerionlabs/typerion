import {readFile} from 'node:fs/promises';

import type {ImportResolver} from '@typerionlabs/compiler/check';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {describe, expect, it} from 'vite-plus/test';

import {prepareRun} from '#/prepareRun.ts';

/*
 * Constants.
 */

const FIXTURES = new URL('../fixtures/', import.meta.url);

const resolveNothing: ImportResolver = async () => ({kind: 'missing'});

/** An R cell whose lock pins a CRAN package to `latest`, which the run protocol refuses. */
const BAD_CRAN_LOCK = [
  '---',
  'typerion: 1',
  "title: 'Bad lock'",
  '---',
  '',
  '```r {#table}',
  'library(cli)',
  '```',
  '',
  '```toml {.lock}',
  '[cran]',
  'cli = {version = "latest"}',
  '```'
].join('\n');

/*
 * Tests.
 */

describe('prepareRun', () => {
  it('plans every code cell in order, and reports none of the prose', async () => {
    const prepared = await prepareRun(await loadCompileTools(), await readFixture('clean'), resolveNothing);
    expect(prepared.kind).toBe('run');
    if (prepared.kind !== 'run') {
      return;
    }
    expect(prepared.cells.map(cell => cell.name)).toEqual(['orbit', 'label']);
    expect(prepared.reported).toEqual([
      {name: 'orbit', language: 'ts'},
      {name: 'label', language: 'ts'}
    ]);
  });

  it('runs a notebook whose Python cell has a type error, and keeps the error as a problem', async () => {
    const source = "---\ntyperion: 1\n---\n\n```python {#shout}\ntotal: int = 'four'\n```\n";
    const prepared = await prepareRun(await loadCompileTools(), source, resolveNothing);
    expect(prepared).toMatchObject({
      kind: 'run',
      problems: [{cell: 'shout', severity: 'error', language: 'py'}]
    });
  });

  it('runs nothing for a notebook with a type error, and keeps its problems', async () => {
    const prepared = await prepareRun(
      await loadCompileTools(),
      await readFixture('type-error'),
      resolveNothing
    );
    expect(prepared).toMatchObject({
      kind: 'problems',
      problems: [{cell: 'count', severity: 'error', language: 'ts'}]
    });
  });

  it('runs nothing whose plan is blocked, saying why in the editor’s words and nothing of R syntax', async () => {
    const prepared = await prepareRun(await loadCompileTools(), BAD_CRAN_LOCK, resolveNothing);
    expect(prepared).toMatchObject({
      kind: 'problems',
      problems: [{cell: null, severity: 'error', message: expect.stringContaining('cli.version')}],
      // A run meets R's syntax errors as its cells run, so it notes nothing about them here.
      notices: []
    });
  });
});

/*
 * Helpers.
 */

async function readFixture(name: string): Promise<string> {
  return readFile(new URL(`${name}.typerion.md`, FIXTURES), 'utf8');
}
