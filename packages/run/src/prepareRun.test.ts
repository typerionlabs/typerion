import {readFile} from 'node:fs/promises';

import type {ImportResolver} from '@typerionlabs/compiler/check';
import {loadCompileTools} from '@typerionlabs/compiler/node';
import {computePublishedNotebookHash} from '@typerionlabs/format';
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

const BAD_LOCK_SPECIFIER = 'typerion:lab/bad-lock';

/** A published R notebook whose lock pins a CRAN version the run refuses, which its importer can't fix. */
const BAD_LOCK_IMPORT = [
  '---',
  'typerion: 1',
  "title: 'Imported bad lock'",
  '---',
  '',
  '```r {#value}',
  "#' @export",
  'value <- 1',
  '```',
  '',
  '```toml {.lock}',
  '[cran]',
  'glue = "not a version"',
  '```',
  ''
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

  it('keeps every runnable cell when a fragment link only warns', async () => {
    const source = `${await readFixture('clean')}\n<!-- cell links -->\n\n[Link](#absent)\n`;
    const prepared = await prepareRun(await loadCompileTools(), source, resolveNothing);
    expect(prepared).toMatchObject({
      kind: 'run',
      problems: [{cell: 'links', severity: 'warning', language: 'md'}]
    });
    if (prepared.kind === 'run') {
      expect(prepared.cells.map(cell => cell.name)).toEqual(['orbit', 'label']);
    }
  });

  it("carries the lock's data table as the run's files, and none when the lock has none", async () => {
    const tools = await loadCompileTools();
    const withFiles = await prepareRun(tools, await readFixture('stars'), resolveNothing);
    const without = await prepareRun(tools, await readFixture('clean'), resolveNothing);

    expect(withFiles).toMatchObject({
      kind: 'run',
      files: {'data/stars.csv': '6b8dfd9f303605098883717d8c5f2fb0dc1e9cd8e64b91527cf45d763bd08b61'}
    });
    expect(without).toMatchObject({kind: 'run', files: {}});
  });

  it('runs a notebook whose Python cell has a type error, and keeps the error as a problem', async () => {
    const source = "---\ntyperion: 1\n---\n\n```python {#shout}\ntotal: int = 'four'\n```\n";
    const prepared = await prepareRun(await loadCompileTools(), source, resolveNothing);
    expect(prepared).toMatchObject({
      kind: 'run',
      problems: [{cell: 'shout', severity: 'error', language: 'py'}]
    });
  });

  it('runs a notebook whose TypeScript cell has a type error, and keeps the error as a problem', async () => {
    const source = "---\ntyperion: 1\n---\n\n```ts {#count}\nexport const count: number = 'three';\n```\n";
    const prepared = await prepareRun(await loadCompileTools(), source, resolveNothing);
    expect(prepared).toMatchObject({
      kind: 'run',
      problems: [{cell: 'count', severity: 'error', language: 'ts'}]
    });
  });

  it('runs nothing for a notebook with a syntax error, and keeps its problems', async () => {
    const prepared = await prepareRun(
      await loadCompileTools(),
      await readFixture('syntax-error'),
      resolveNothing
    );
    expect(prepared).toMatchObject({
      kind: 'problems',
      problems: [{cell: 'count', severity: 'error', language: 'ts'}]
    });
  });

  it('refuses an invalid CRAN lock before starting R or checking its syntax', async () => {
    const prepared = await prepareRun(await loadCompileTools(), BAD_CRAN_LOCK, resolveNothing);
    expect(prepared).toMatchObject({
      kind: 'problems',
      problems: [
        {
          cell: null,
          severity: 'error'
        }
      ],
      // A run meets R's syntax errors as its cells run, so it notes nothing about them here.
      notices: []
    });
  });

  it("names an imported notebook whose CRAN lock can't run, at check time, in the importer's form", async () => {
    const snapshot = {
      source: BAD_LOCK_IMPORT,
      sha256: await computePublishedNotebookHash(BAD_LOCK_IMPORT, []),
      manifest: []
    };
    const source = `---\ntyperion: 1\n---\n\n\`\`\`ts {#shown}\nimport {value} from '${BAD_LOCK_SPECIFIER}';\nexport const shown = value;\n\`\`\`\n`;
    const prepared = await prepareRun(await loadCompileTools(), source, async () => ({
      kind: 'notebook',
      snapshot
    }));
    expect(prepared).toMatchObject({
      kind: 'problems',
      problems: expect.arrayContaining([
        expect.objectContaining({
          message: `\`${BAD_LOCK_SPECIFIER}\`: The lock's CRAN version for \`glue\`, \`not a version\`, isn't a version, so its R cells can't run here. Its author needs to fix its lock. Import it again once they have.`
        })
      ])
    });
  });
});

/*
 * Helpers.
 */

async function readFixture(name: string): Promise<string> {
  return readFile(new URL(`${name}.typerion.md`, FIXTURES), 'utf8');
}
