import {loadCompileTools} from '@typerionlabs/compiler/node';
import {computePublishedNotebookHash} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {checkNotebook} from '#/checkNotebook.ts';
import type {ImportResolver} from '#/checkNotebook.ts';

/*
 * Constants.
 */

const SOURCE = [
  '---',
  'typerion: 1',
  "title: 'Imports'",
  '---',
  '',
  '```ts {#light}',
  "import {speedOfLight} from 'typerion:physics/constants';",
  "import {typo} from 'typerion:physics/typo';",
  "import {stars} from 'typerion:examples/stars';",
  '',
  'export const label: string = speedOfLight;',
  'export const count: number = stars.length;',
  '```'
].join('\n');

/** The library's answer for a constants set, a set it doesn't have, and a notebook outside it. */
const resolveImports: ImportResolver = async specifier => {
  if (specifier === 'typerion:physics/constants') {
    return {kind: 'found', source: 'export const speedOfLight = 299_792_458;\n'};
  }
  if (specifier === 'typerion:physics/typo') {
    return {kind: 'missing'};
  }
  return {kind: 'unchecked'};
};

const PACKAGE_SOURCE = [
  '---',
  'typerion: 1',
  "title: 'Packages'",
  '---',
  '',
  '```ts {#dates}',
  "import {format} from 'date-fns';",
  '',
  'export const today: string = format(new Date(), "yyyy");',
  '```'
].join('\n');

/** A machine offline: every request fails before it reaches a server. */
const fetchOffline: typeof fetch = () => Promise.reject(new TypeError('fetch failed'));

/** A registry that has no such package. */
const fetchNotFound: typeof fetch = () => Promise.resolve(new Response(undefined, {status: 404}));

/*
 * Tests.
 */

describe('checkNotebook', () => {
  it("types what the resolver finds, reports what it lacks, and notes what it can't check", async () => {
    const {problems, notices} = await checkNotebook(await loadCompileTools(), SOURCE, resolveImports);

    expect(problems).toEqual([
      {
        cell: 'light',
        line: 2,
        column: 20,
        severity: 'error',
        message: "Cannot find module 'typerion:physics/typo' or its corresponding type declarations.",
        language: 'ts'
      },
      {
        cell: 'light',
        line: 5,
        column: 14,
        severity: 'error',
        message: "Type 'number' is not assignable to type 'string'.",
        language: 'ts'
      }
    ]);
    expect(notices).toEqual(['Not checked: imports typerion:examples/stars.']);
  });

  it('checks the pinned publication and rejects a tampered snapshot', async () => {
    const specifier = 'typerion:@milo/analysis';
    const snapshot = async (expression: string) => {
      const source = `---\ntyperion: 1\n---\n\n\`\`\`ts {#result}\nexport const answer = ${expression};\n\`\`\`\n`;
      return {source, manifest: [], sha256: await computePublishedNotebookHash(source, [])};
    };
    const old = await snapshot('42');
    const latest = await snapshot("'later'");
    const source = `---
typerion: 1
---

\`\`\`ts {#use}
import {answer} from '${specifier}';
export const exact: 42 = answer;
\`\`\`

\`\`\`toml {.lock}
[imports]
"${specifier}" = "${old.sha256}"
\`\`\`
`;
    const resolve: ImportResolver = async (name, hash) => {
      if (name !== specifier) {
        return {kind: 'missing'};
      }
      return {kind: 'notebook', snapshot: hash === old.sha256 ? old : latest};
    };
    const tools = await loadCompileTools();
    const pinned = await checkNotebook(tools, source, resolve);
    expect(pinned.problems).toEqual([]);
    expect(pinned.notices).toEqual([]);

    const tampered = await checkNotebook(tools, source, async () => ({
      kind: 'notebook',
      snapshot: {...old, source: latest.source}
    }));
    expect(tampered.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: 'error',
          message: `Published notebook hash mismatch for ${specifier}.`
        })
      ])
    );
  });

  it("warns, rather than fails, for a package whose types it couldn't fetch, and fails for one npm lacks", async () => {
    const offline = await checkNotebook(
      await loadCompileTools({fetch: fetchOffline}),
      PACKAGE_SOURCE,
      resolveImports
    );
    const notFound = await checkNotebook(
      await loadCompileTools({fetch: fetchNotFound}),
      PACKAGE_SOURCE,
      resolveImports
    );

    expect(offline.problems).toEqual([
      {
        cell: 'dates',
        line: 1,
        column: 22,
        severity: 'warning',
        message:
          "Couldn't fetch the types of 'date-fns', so its imports aren't type-checked. Run again online to check them.",
        language: 'ts'
      }
    ]);
    expect(notFound.problems.map(({severity, message}) => ({severity, message}))).toEqual([
      {severity: 'error', message: "npm has no package for 'date-fns'."}
    ]);
  });
});
