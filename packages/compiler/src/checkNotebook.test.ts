import {readFile} from 'node:fs/promises';

import {computePublishedNotebookHash} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {checkNotebook} from '#/checkNotebook.ts';
import type {ImportResolver, RParserOutcome} from '#/checkNotebook.ts';
import {loadCompileTools} from '#/node.ts';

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
  "import {speedOfLight} from 'typerion:constants/physics';",
  "import {typo} from 'typerion:physics/typo';",
  "import {stars} from 'typerion:examples/stars';",
  '',
  'export const label: string = speedOfLight;',
  'export const count: number = stars.length;',
  '```'
].join('\n');

/** The library's answer for a constants set, a set it doesn't have, and a notebook outside it. */
const resolveImports: ImportResolver = async specifier => {
  if (specifier === 'typerion:constants/physics') {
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

const R_SOURCE = [
  '---',
  'typerion: 1',
  "title: 'R'",
  '---',
  '',
  '```ts {#count}',
  "export const count: number = 'three';",
  '```',
  '',
  '```r {#fit}',
  'x <- c(1, 2',
  '```',
  '',
  '```ts {#total}',
  'export const total: string = 4;',
  '```'
].join('\n');

/** A Lua cell that requires a pinned rock. */
const LUA_PACKAGE_SOURCE = [
  '---',
  'typerion: 1',
  '---',
  '',
  '```lua {#parsed}',
  "local lunajson = require('lunajson')",
  "return {value = lunajson.decode('[1]')}",
  '```',
  '',
  '```toml {.lock}',
  '[luarocks]',
  'lunajson = {version = "1.2.4-1", sha256 = "f19f1de80f6ea34a2dbbb3deccf88f02fb348ccfca204bc0d7c219fe4f57e325", lua = {modules = {"lunajson" = "lunajson/src/lunajson.lua", "lunajson.decoder" = "lunajson/src/lunajson/decoder.lua", "lunajson.encoder" = "lunajson/src/lunajson/encoder.lua", "lunajson.sax" = "lunajson/src/lunajson/sax.lua"}, files = {"lunajson/src/lunajson.lua" = "86dad283b5d0e038244ec28e4329f9a9e8d9a3ead2c80d2bc72d2b089a6da309", "lunajson/src/lunajson/decoder.lua" = "713406e5bf8d4824200ff5b1d0004e756e2db7ec71edd910ad548f7eec01145b", "lunajson/src/lunajson/encoder.lua" = "acc7dd060e98f875784abde5520ddd562a8f4c5325cb581b87e11bd031bd0480", "lunajson/src/lunajson/sax.lua" = "3706e7f8f7abb3b24e43e96d967334696bdd4bb61f0e9071056acd5ee17c24a8"}}}',
  '```'
].join('\n');

/** A Python cell that imports a pinned PyPI package. */
const PYTHON_PACKAGE_SOURCE = [
  '---',
  'typerion: 1',
  '---',
  '',
  '```python {#spell}',
  'import humanize',
  '',
  'words = humanize.intword(1_200_000)',
  '```',
  '',
  '```toml {.lock}',
  '[pypi]',
  'humanize = {version = "4.15.0", sha256 = "b1186eb9f5a9749cd9cb8565aee77919dd7c8d076161cf44d70e59e3301e1769"}',
  '',
  '[resolved.pypi]',
  'humanize = {version = "4.15.0", sha256 = "b1186eb9f5a9749cd9cb8565aee77919dd7c8d076161cf44d70e59e3301e1769", root = true, closure_sha256 = "36d4bd9160c344973200450e60c2907bfed8bc8d4f8d3290019eb129b7b228d1"}',
  '```'
].join('\n');

/** No notebook here has R cells, so R's parser must never load. */
const loadNoRParser = async (): Promise<RParserOutcome> => {
  throw new Error("R's parser loaded for a notebook with no R cells.");
};

/** A machine offline: every request fails before it reaches a server. */
const fetchOffline: typeof fetch = () => Promise.reject(new TypeError('fetch failed'));

/** A package whose entry declarations a cache answers, while a file they import can't be reached. */
const fetchDeclarationsOffline: typeof fetch = input => {
  const url = input instanceof Request ? input.url : input.toString();
  if (
    url === 'https://esm.sh/date-fns?target=es2022' ||
    url === 'https://esm.sh/date-fns@4.1.0?target=es2022'
  ) {
    const headers = {
      'x-esm-path': '/date-fns@4.1.0/es2022/date-fns.mjs',
      'x-typescript-types': 'https://esm.sh/date-fns@4.1.0/index.d.ts'
    };
    return Promise.resolve(new Response(undefined, {headers}));
  }
  if (url === 'https://esm.sh/date-fns@4.1.0/index.d.ts') {
    return Promise.resolve(new Response("export * from './format.d.ts';"));
  }
  return fetchOffline(input);
};

/** A registry that has no such package. */
const fetchNotFound: typeof fetch = () => Promise.resolve(new Response(undefined, {status: 404}));

/*
 * Tests.
 */

describe('checkNotebook', () => {
  it('checks SQL binary columns as bytes rather than text or an unknown value', async () => {
    const source = `---
typerion: 1
---
\`\`\`sql {#binary columns="value:bytes?"}
select null::blob as value
\`\`\`
\`\`\`ts {#read}
import {rows} from 'cell:binary';
export const count = rows[0]?.value?.byteLength;
export const copied = rows[0]?.value?.slice();
\`\`\`
\`\`\`ts {#wrong}
import {rows} from 'cell:binary';
export const text = rows[0]?.value?.toUpperCase();
\`\`\``;
    const {problems} = await checkNotebook(await loadCompileTools(), source, resolveImports, loadNoRParser);
    expect(problems.map(problem => problem.cell)).toEqual(['wrong']);
  });

  it('checks key notation alongside live values without interpreting keys as code or HTML', async () => {
    const source = [
      '---',
      'typerion: 1',
      '---',
      '',
      '```ts {#answer}',
      'export const value = 42;',
      '```',
      '',
      '<!-- cell keys -->',
      'Press <kbd>Mod</kbd>+<kbd>Enter</kbd> for ${cell.answer.value}.'
    ].join('\n');
    const result = await checkNotebook(await loadCompileTools(), source, resolveImports, loadNoRParser);
    expect(result.problems).toEqual([]);
    expect(result.built?.notebook.cells.map(cell => cell.name)).toEqual(['answer', 'keys']);
  });
  it('says in a text cell which cell or value its live value names that it cannot read', async () => {
    const source = [
      '---',
      'typerion: 1',
      '---',
      '',
      '```py {#keeling}',
      'first_ppm = 316',
      "__all__ = ['first_ppm']",
      '```',
      '',
      '<!-- cell lifetime -->',
      'From ${cell.keeling.first_ppm} by ${cell.keeling.rise} to ${cell.rise.value} and ${cell.nowhere.value}.',
      '',
      '```ts {#rise}',
      'export const value = 75;',
      '```'
    ].join('\n');
    const result = await checkNotebook(await loadCompileTools(), source, resolveImports, loadNoRParser);
    expect(result.problems.map(({cell, message}) => ({cell, message}))).toEqual([
      {
        cell: 'lifetime',
        message: 'Cell `keeling` does not share `rise`. Add it to that cell’s `__all__` to share it.'
      },
      {cell: 'lifetime', message: 'Cell `rise` is below this one. A cell imports only the cells above it.'},
      {cell: 'lifetime', message: 'No cell above this one is named `nowhere`.'}
    ]);
  });
  it('guides an Observable notebook to package-name imports', async () => {
    const source = `---
typerion: 1
---
\`\`\`ts {#chart}
import * as Plot from "npm:@observablehq/plot";
import * as Inputs from "npm:@observablehq/inputs";
export const table = [{name: "A", amount: 3}, {name: "B", amount: 7}];
export const chart = Plot.plot({marks: [Plot.barY(table, {x: "name", y: "amount"})]});
export const multiplier = Inputs.range([1, 10], {value: 2, label: "Multiplier"});
\`\`\`
`;
    const {problems, built} = await checkNotebook(
      await loadCompileTools(),
      source,
      async () => ({kind: 'missing'}),
      loadNoRParser
    );
    expect(problems.map(({cell, severity}) => ({cell, severity}))).toEqual([
      {cell: 'chart', severity: 'error'},
      {cell: 'chart', severity: 'error'}
    ]);
    const edits = built!.build.problems
      .flatMap(problem => problem.fixes ?? [])
      .flatMap(fix => (fix.kind === 'edit' ? fix.edits : []))
      .toSorted((left, right) => right.from - left.from);
    const original = built!.notebook.cells[0]!.source;
    const corrected = edits.reduce(
      (text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to),
      original
    );
    expect(corrected).toBe(original.replaceAll('npm:', ''));
  });

  it('reports a lock fence written without braces as a warning at its line, which the check and run commands print', async () => {
    const source =
      '---\ntyperion: 1\n---\n\n```ts {#a}\nexport const a = 1;\n```\n\n```toml .lock\n[npm]\naxios = "1.20.0"\n```\n';

    const {problems} = await checkNotebook(
      await loadCompileTools(),
      source,
      async () => ({kind: 'missing'}),
      loadNoRParser
    );

    expect(problems).toEqual([
      expect.objectContaining({
        line: 9,
        severity: 'warning',
        message: "This fence isn't read as the lock. Write its first line as ```` ```toml {.lock} ````."
      })
    ]);
  });

  it('reports a formula that will not draw at its command, and still builds the notebook', async () => {
    const source = '---\ntyperion: 1\n---\n\n<!-- cell prose -->\nSo $a + b$ and\n$c = \\nope{d}$.\n';

    const {problems, built} = await checkNotebook(
      await loadCompileTools(),
      source,
      async () => ({kind: 'missing'}),
      loadNoRParser
    );

    expect(problems).toEqual([
      {
        cell: 'prose',
        line: 2,
        column: 6,
        severity: 'error',
        message: 'This formula will not draw: Undefined control sequence: \\nope',
        language: 'md',
        code: 'formula-unreadable'
      }
    ]);
    expect(built?.build.built).toBeDefined();
  });

  it('reports a formula too deeply nested to draw, and still checks the rest of the notebook', async () => {
    const nested = `${'{'.repeat(20_000)}x${'}'.repeat(20_000)}`;
    const source = `---\ntyperion: 1\n---\n\n<!-- cell prose -->\nSo $x = ${nested}$.\n\n\`\`\`ts {#a}\nexport const a: string = 1;\n\`\`\`\n`;

    const {problems} = await checkNotebook(
      await loadCompileTools(),
      source,
      async () => ({kind: 'missing'}),
      loadNoRParser
    );

    expect(problems.map(({cell, severity, message}) => ({cell, severity, message}))).toEqual([
      {
        cell: 'prose',
        severity: 'error',
        message: 'This formula will not draw: It is too large or too deeply nested.'
      },
      {cell: 'a', severity: 'error', message: expect.stringContaining("Type 'number' is not assignable")}
    ]);
  });

  it('prints nothing for an import nothing reads, which the editor only fades', async () => {
    const source =
      "---\ntyperion: 1\n---\n\n```ts {#light}\nimport {speedOfLight} from 'typerion:constants/physics';\n\nexport const a = 1;\n```\n";

    const {problems, built} = await checkNotebook(
      await loadCompileTools(),
      source,
      resolveImports,
      loadNoRParser
    );

    expect(problems).toEqual([]);
    expect(built?.build.problems.map(problem => problem.severity)).toEqual(['unused']);
  });

  it('reports a removed import in the same words the editor shows, as an error', async () => {
    const source = "---\ntyperion: 1\n---\n\n```ts {#reader}\nimport {peak} from 'typerion:lab/gone';\n```\n";

    const {problems} = await checkNotebook(
      await loadCompileTools(),
      source,
      async () => ({kind: 'removed'}),
      loadNoRParser
    );

    expect(problems).toEqual([
      {
        cell: 'reader',
        line: 1,
        column: 20,
        severity: 'error',
        message: 'typerion:lab/gone is no longer available. Remove this import or import another notebook.',
        language: 'ts',
        code: 'notebook-import-removed'
      }
    ]);
  });

  it("types what the resolver finds, reports what it lacks, and notes what it can't check", async () => {
    const {problems, notices} = await checkNotebook(
      await loadCompileTools(),
      SOURCE,
      resolveImports,
      loadNoRParser
    );

    expect(problems).toEqual([
      {
        cell: 'light',
        line: 2,
        column: 20,
        severity: 'error',
        message: "Cannot find module 'typerion:physics/typo' or its corresponding type declarations.",
        language: 'ts',
        code: 'ts2307'
      },
      {
        cell: 'light',
        line: 5,
        column: 14,
        severity: 'error',
        message: "Type 'number' is not assignable to type 'string'.",
        language: 'ts',
        code: 'ts2322'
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
    const pinned = await checkNotebook(tools, source, resolve, loadNoRParser);
    expect(pinned.problems).toEqual([]);
    expect(pinned.notices).toEqual([]);

    const tampered = await checkNotebook(
      tools,
      source,
      async () => ({kind: 'notebook', snapshot: {...old, source: latest.source}}),
      loadNoRParser
    );
    expect(tampered.problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: 'error',
          message: `What arrived for \`${specifier}\` isn’t the copy that was published, so Typerion didn’t use it. The site serving it is at fault, not your notebook. Try again later.`
        })
      ])
    );
  });

  it("places each R cell's syntax error in cell order among the others, then closes R", async () => {
    const parsed: string[] = [];
    const closes: string[] = [];
    const loadRParser = async (): Promise<RParserOutcome> => ({
      kind: 'parser',
      parse: async rSource => {
        parsed.push(rSource);
        return {line: 1, column: 12, message: 'unexpected end of input'};
      },
      close: () => closes.push('closed')
    });

    const {problems, notices} = await checkNotebook(
      await loadCompileTools(),
      R_SOURCE,
      resolveImports,
      loadRParser
    );

    expect(problems.map(({cell, line, column, language}) => ({cell, line, column, language}))).toEqual([
      {cell: 'count', line: 1, column: 14, language: 'ts'},
      {cell: 'fit', line: 1, column: 12, language: 'r'},
      {cell: 'total', line: 1, column: 14, language: 'ts'}
    ]);
    expect(problems[1]).toMatchObject({
      severity: 'error',
      message: 'unexpected end of input',
      code: 'r-syntax-error'
    });
    expect(parsed).toEqual(['x <- c(1, 2']);
    expect(closes).toEqual(['closed']);
    expect(notices).toEqual([]);
  });

  it("checks the rest and says why when R's parser couldn't load", async () => {
    const {problems, notices} = await checkNotebook(
      await loadCompileTools(),
      R_SOURCE,
      resolveImports,
      async () => ({kind: 'unchecked', reason: 'offline'})
    );

    expect(problems.map(({cell}) => cell)).toEqual(['count', 'total']);
    expect(notices).toEqual(['R syntax not checked: offline.']);
  });

  it('leaves failed package imports untyped across cells without hiding independent errors', async () => {
    const source = await readFile(
      new URL('../../library/src/notebooks/forecast.typerion.md', import.meta.url),
      'utf8'
    );
    const tools = await loadCompileTools({fetch: fetchOffline});
    const clean = await checkNotebook(tools, source, resolveImports, loadNoRParser);
    expect(clean.problems.map(({severity, message}) => ({severity, message}))).toEqual(
      ['axios', 'valibot'].map(name => ({
        severity: 'warning',
        message: `Couldn't fetch the types of '${name}', so its imports aren't type-checked. Run again online to check them.`
      }))
    );

    const broken =
      source.replace(
        "import axios from 'axios';",
        "import axios from 'axios';\nexport const wrong: number = 'four';"
      ) + '\n```ts {#independent}\nexport const wrong: string = 1;\n```\n';
    const invalid = await checkNotebook(tools, broken, resolveImports, loadNoRParser);
    expect(invalid.problems.filter(problem => problem.severity === 'error')).toMatchObject([
      {cell: 'earthquake-client', message: "Type 'string' is not assignable to type 'number'."},
      {cell: 'independent', message: "Type 'number' is not assignable to type 'string'."}
    ]);
  });

  it("warns, rather than fails, for a package whose types it couldn't fetch, and fails for one npm lacks", async () => {
    const offline = await checkNotebook(
      await loadCompileTools({fetch: fetchOffline}),
      PACKAGE_SOURCE,
      resolveImports,
      loadNoRParser
    );
    const declarationsOffline = await checkNotebook(
      await loadCompileTools({fetch: fetchDeclarationsOffline}),
      PACKAGE_SOURCE,
      resolveImports,
      loadNoRParser
    );
    const notFound = await checkNotebook(
      await loadCompileTools({fetch: fetchNotFound}),
      PACKAGE_SOURCE,
      resolveImports,
      loadNoRParser
    );

    expect(offline.problems).toEqual([
      {
        cell: 'dates',
        line: 1,
        column: 22,
        severity: 'warning',
        message:
          "Couldn't fetch the types of 'date-fns', so its imports aren't type-checked. Run again online to check them.",
        language: 'ts',
        code: 'package-unreachable'
      }
    ]);
    expect(declarationsOffline.problems).toEqual([
      {
        cell: 'dates',
        line: 1,
        column: 22,
        severity: 'warning',
        message:
          "Couldn't fetch the types of 'date-fns@4.1.0', so its imports aren't type-checked. Run again online to check them.",
        language: 'ts',
        code: 'package-unreachable'
      }
    ]);
    expect(notFound.problems).toMatchObject([
      {
        cell: 'dates',
        line: 1,
        column: 22,
        language: 'ts',
        severity: 'error',
        code: 'package-missing'
      }
    ]);
  });

  it("warns, rather than fails, for a PyPI package it couldn't fetch", async () => {
    const {problems} = await checkNotebook(
      await loadCompileTools({fetch: fetchOffline}),
      PYTHON_PACKAGE_SOURCE,
      resolveImports,
      loadNoRParser
    );

    expect(problems).toMatchObject([
      {cell: 'spell', line: 1, column: 8, severity: 'warning', language: 'py', code: 'pypi-network'}
    ]);
  });

  it("warns, rather than fails, for a LuaRocks package it couldn't fetch, and fails for one the mirrors lack", async () => {
    const offline = await checkNotebook(
      await loadCompileTools({fetch: fetchOffline}),
      LUA_PACKAGE_SOURCE,
      resolveImports,
      loadNoRParser
    );
    const notFound = await checkNotebook(
      await loadCompileTools({fetch: fetchNotFound}),
      LUA_PACKAGE_SOURCE,
      resolveImports,
      loadNoRParser
    );

    expect(offline.problems.map(problem => problem.severity)).not.toContain('error');
    expect(offline.problems).toContainEqual(
      expect.objectContaining({
        cell: null,
        severity: 'warning',
        code: 'luarocks-network',
        message: expect.stringContaining('LuaRocks')
      })
    );
    expect(notFound.problems).toContainEqual(
      expect.objectContaining({
        cell: null,
        severity: 'error',
        code: 'luarocks-package',
        message: expect.stringContaining('LuaRocks')
      })
    );
  });
});
