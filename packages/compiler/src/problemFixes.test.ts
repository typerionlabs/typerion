import {readNotebookFile} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {buildNotebook} from '#/buildNotebook.ts';
import {loadCompileTools} from '#/node.ts';
import {checkStopsPublish} from '#/runProblems.ts';
import type {CompileProblem} from '#/types/compile.ts';
import type {CellEdit} from '#/types/language.ts';

/*
 * Types.
 */

type IgnoreCase = {readonly name: string; readonly source: string};

/*
 * Constants.
 */

const SOURCE = `---
typerion: 1
---

\`\`\`ts {#config}
export const PLACES = 3;
const secret = 4;
\`\`\`

\`\`\`ts {#use}
import {secret} from 'cell:config';
export const total = PLACES + secret;
\`\`\`

\`\`\`py {#shared}
names = ['Mars']
hidden = 1
__all__ = ['names']
\`\`\`

\`\`\`py {#reader}
from cell.shared import hidden
count = len(names)
\`\`\`
`;

/**
 * Problems whose checkers suggest more than the approved kinds: TypeScript's fix-all of every missing
 * import and its interface implementation, and ty's import of a whole module.
 */
const OTHER_FIXES_SOURCE = `---
typerion: 1
---

\`\`\`ts {#config}
export const PLACES = 3;
export const LIMIT = 4;
\`\`\`

\`\`\`ts {#cases}
interface Named {
  readonly name: string;
}
class Plain implements Named {}
export const total = PLACES + LIMIT + new Plain().toString().length;
\`\`\`

\`\`\`py {#pycases}
stem = pathlib.Path('x').stem
items = defaultdict(list)
\`\`\`
`;

/** The kinds of fix the editor offers: an import, a share, or ty's qualified name. */
const APPROVED_TITLE =
  /^(?:Import \S+(?: from \S+)?|Export \S+ from \S+|Add \S+ to __all__ in \S+|Write \S+|Ignore this error on this line)$/;

const BUILD_MS = 60_000;

const IGNORE_TITLE = 'Ignore this error on this line';

/** Type errors a comment on the line above silences: each publishes once the fix is applied. */
const IGNORED_CASES: readonly IgnoreCase[] = [
  {name: 'an indented line', source: 'export function total() {\n  const n = 1;\n  return n.foo;\n}'},
  {name: 'two errors on one line', source: 'const n = 1;\nexport const both = n.foo + n.bar;'},
  {name: 'a multi-line call', source: 'export const sum = Math.max(\n  1,\n  (1).foo\n);'},
  {name: 'a template interpolation', source: 'export const text = `a ${\n  (1).foo\n}`;'},
  {name: 'a JSX expression', source: 'export const view = (\n  <p>{\n    (1).foo\n  }</p>\n);'},
  {name: 'a JSX attribute', source: 'export const view = (\n  <p\n    id={(1).foo}\n  />\n);'}
];

/** Type errors on a line that starts inside text, where a comment above would be text too. */
const TEXT_CASES: readonly IgnoreCase[] = [
  {name: 'a template literal', source: 'const n = 1;\nexport const text = `a\n${n.foo}`;'},
  {name: "a JSX element's children", source: 'export const view = (\n  <p>\n    {(1).foo}\n  </p>\n);'}
];

/*
 * Tests.
 */

describe('the fixes a problem offers', () => {
  it.each(['', '"""Coffee sales."""\nfrom __future__ import annotations\n'])(
    'replaces unrelated Python alias suggestions with the notebook import and repairs the error',
    async prefix => {
      const notebook = readNotebookFile(`---
typerion: 1
---
\`\`\`py {#cell-3}
import pandas as pd
\`\`\`
\`\`\`py {#cell-4}
${prefix}
df = pd.DataFrame({'sales': [1, 2]})
\`\`\`
`).notebook!;
      const tools = await loadCompileTools();
      const resolve = async () => ({kind: 'missing'}) as const;
      const before = await buildNotebook(tools, notebook, resolve);
      const problem = before.problems.find(each => each.code === 'ty-unresolved-reference');
      expect(problem?.message).toContain(
        'Each cell imports what it uses, so add `import pandas as pd` in this cell.'
      );
      const fix = problem?.fixes?.[0];
      expect(fix).toMatchObject({kind: 'edit', title: 'Import pd'});
      if (fix?.kind !== 'edit') {
        throw new Error('Expected an import edit.');
      }
      const after = await buildNotebook(
        tools,
        {
          ...notebook,
          cells: notebook.cells.map(cell => {
            if (cell.name !== 'cell-4') {
              return cell;
            }
            const source = [...fix.edits]
              .toSorted((left, right) => right.from - left.from)
              .reduce(
                (text, edit) => `${text.slice(0, edit.from)}${edit.insert}${text.slice(edit.to)}`,
                cell.source
              );
            if (prefix !== '') {
              expect(source.indexOf('from __future__ import annotations')).toBeLessThan(
                source.indexOf('import pandas as pd')
              );
            }
            return {...cell, source};
          })
        },
        resolve
      );
      expect(after.problems.filter(each => each.code === 'ty-unresolved-reference')).toEqual([]);
    },
    BUILD_MS
  );
  it('does not invent an export instruction for a name the cell never defines', async () => {
    const notebook = readNotebookFile(`---
typerion: 1
---
\`\`\`ts {#settings}
export const shown = 1;
\`\`\`
\`\`\`ts {#reader}
import {unknownName} from 'cell:settings';
export const value = unknownName;
\`\`\`
`).notebook!;
    const tools = await loadCompileTools();
    const result = await buildNotebook(tools, notebook, async () => ({kind: 'missing'}));
    const missing = result.problems.find(problem => problem.code === 'ts2305');

    expect(missing).toMatchObject({cell: 'reader', severity: 'error'});
    expect(missing?.message).not.toContain('Export it from that cell');
  });

  it('keeps the DOM view failure actionable until the notebook supplies its HTML', async () => {
    const notebook = readNotebookFile(`---
typerion: 1
---
\`\`\`ts {#element}
import {view} from 'typerion:view';
export const element = document.createElement('p');
view.append(element);
\`\`\`
`).notebook!;
    const tools = await loadCompileTools();
    const resolve = async () => ({kind: 'missing'}) as const;
    const before = await buildNotebook(tools, notebook, resolve);
    expect(readFixes(before.problems, 'element', 'missing-html-view')).toEqual([
      {kind: 'view', title: 'Add HTML view'}
    ]);
    const after = await buildNotebook(
      tools,
      {
        ...notebook,
        cells: notebook.cells.map(cell => ({...cell, shell: {html: '<div data-view></div>', css: ''}}))
      },
      resolve
    );
    expect(after.problems.filter(problem => problem.severity === 'error')).toEqual([]);
  });

  it(
    'imports a name another cell shares, and shares a name a cell keeps to itself, in both languages',
    async () => {
      const notebook = readNotebookFile(SOURCE).notebook;
      if (notebook === undefined) {
        throw new Error('Expected the notebook to read.');
      }
      const {problems} = await buildNotebook(await loadCompileTools(), notebook, async () => ({
        kind: 'missing'
      }));

      expect(readFixes(problems, 'use', 'ts2304')).toContainEqual({
        kind: 'edit',
        title: 'Import PLACES from cell:config',
        edits: [{from: 8, to: 8, insert: 'PLACES, '}]
      });
      expect(readFixes(problems, 'use', 'ts2304').at(-1)?.title).toBe(IGNORE_TITLE);
      expect(readFixes(problems, 'use', 'ts2459')).toEqual([
        {kind: 'share', title: 'Export secret from config', cell: 'config', name: 'secret'}
      ]);
      expect(readFixes(problems, 'reader', 'py-unshared')).toEqual([
        {kind: 'share', title: 'Add hidden to __all__ in shared', cell: 'shared', name: 'hidden'}
      ]);
      expect(readFixes(problems, 'reader', 'ty-unresolved-reference')[0]).toEqual({
        kind: 'edit',
        title: 'Import names from cell.shared',
        edits: [{from: 30, to: 30, insert: ', names'}]
      });
      expect(
        problems
          .flatMap(problem => problem.fixes ?? [])
          .every(fix => !/ty: ignore|_cell\./.test(JSON.stringify(fix)))
      ).toBe(true);
    },
    BUILD_MS
  );

  it(
    'never offers to export a Python name that TypeScript cannot represent',
    async () => {
      const notebook = readNotebookFile(`---
typerion: 1
---
\`\`\`py {#producer}
delete = 2; __all__ = ['delete']
\`\`\`
\`\`\`ts {#use}
import {delete as value} from 'cell:producer';
export const x = value;
\`\`\`
`).notebook;
      if (notebook === undefined) {
        throw new Error('Expected the notebook to read.');
      }
      const {problems} = await buildNotebook(await loadCompileTools(), notebook, async () => ({
        kind: 'missing'
      }));
      expect(readFixes(problems, 'use', 'ts2305')).toEqual([]);
    },
    BUILD_MS
  );

  it(
    'offers only the approved kinds, in plain words, whatever else the checkers suggest',
    async () => {
      const notebook = readNotebookFile(OTHER_FIXES_SOURCE).notebook;
      if (notebook === undefined) {
        throw new Error('Expected the notebook to read.');
      }
      const {problems} = await buildNotebook(await loadCompileTools(), notebook, async () => ({
        kind: 'missing'
      }));
      const titles = problems.flatMap(problem => (problem.fixes ?? []).map(fix => fix.title));

      expect(titles).toContain('Import pathlib');
      expect(titles).toContain('Import defaultdict from collections');
      expect(titles.filter(title => !APPROVED_TITLE.test(title))).toEqual([]);
      expect(readFixes(problems, 'cases', 'ts2420').map(fix => fix.title)).toEqual([IGNORE_TITLE]);
    },
    BUILD_MS
  );
  it.each(IGNORED_CASES)(
    'ignores a TypeScript type error in $name with one comment above its line, and the cell publishes',
    async ({source}) => {
      const tools = await loadCompileTools();
      const before = await buildTypeScriptCell(tools, source);
      const ignores = before.map(problem => problem.fixes?.at(-1));
      expect(before.length).toBeGreaterThan(0);
      expect(new Set(ignores.map(fix => JSON.stringify(fix))).size).toBe(1);
      const ignore = ignores[0];
      if (ignore?.kind !== 'edit' || ignore.title !== IGNORE_TITLE) {
        throw new Error(`Expected the ignore fix, not ${JSON.stringify(ignore)}.`);
      }
      const [edit] = ignore.edits;
      const line = source.slice(edit.from, source.indexOf('\n', edit.from));
      expect(edit.insert).toBe(`${/^\s*/.exec(line)?.[0]}// @ts-expect-error\n`);

      const after = await buildTypeScriptCell(tools, applyEdits(source, ignore.edits));
      expect(after.filter(problem => checkStopsPublish(problem))).toEqual([]);
    },
    BUILD_MS
  );

  it.each(TEXT_CASES)(
    "doesn't offer to ignore a type error on a line inside $name, where TypeScript reads no comment",
    async ({source}) => {
      const tools = await loadCompileTools();
      const [problem] = await buildTypeScriptCell(tools, source);
      expect(problem?.code).toBe('ts2339');
      expect(problem?.fixes ?? []).toEqual([]);

      const lineStart = source.lastIndexOf('\n', source.indexOf('.foo')) + 1;
      const commented = applyEdits(source, [
        {from: lineStart, to: lineStart, insert: '// @ts-expect-error\n'}
      ]);
      expect((await buildTypeScriptCell(tools, commented)).map(each => each.code)).toContain('ts2339');
    },
    BUILD_MS
  );

  it(
    'offers no ignore for an unused ignore comment, a syntax error, an import, or a Python type error',
    async () => {
      const tools = await loadCompileTools();
      const notebook = readNotebookFile(`---
typerion: 1
---
\`\`\`ts {#unused}
// @ts-expect-error
export const fine = 1;
\`\`\`
\`\`\`ts {#syntax}
export const = 1;
\`\`\`
\`\`\`ts {#missing}
import {nothing} from 'cell:nowhere';
export const read = nothing;
\`\`\`
\`\`\`py {#python}
count: int = 'many'
\`\`\`
`).notebook!;
      const {problems} = await buildNotebook(tools, notebook, async () => ({kind: 'missing'}));

      expect(problems.map(problem => problem.kind === 'cell' && problem.cell)).toEqual(
        expect.arrayContaining(['unused', 'syntax', 'missing', 'python'])
      );
      expect(problems.find(problem => problem.code === 'ts2578')).toBeDefined();
      expect(problems.flatMap(problem => problem.fixes ?? []).map(fix => fix.title)).not.toContain(
        IGNORE_TITLE
      );
    },
    BUILD_MS
  );
});

/*
 * Helpers.
 */

function readFixes(problems: readonly CompileProblem[], cell: string, code: string) {
  const problem = problems.find(
    candidate => candidate.kind === 'cell' && candidate.cell === cell && candidate.code === code
  );
  if (problem === undefined) {
    throw new Error(`Expected ${code} in ${cell}, among ${JSON.stringify(problems.map(each => each.code))}.`);
  }
  return problem.fixes ?? [];
}

async function buildTypeScriptCell(
  tools: Awaited<ReturnType<typeof loadCompileTools>>,
  source: string
): Promise<readonly CompileProblem[]> {
  const notebook = readNotebookFile(
    `---\ntyperion: 1\n---\n\n\`\`\`ts {#cell}\n${source}\n\`\`\`\n`
  ).notebook;
  if (notebook === undefined) {
    throw new Error('Expected the notebook to read.');
  }
  return (await buildNotebook(tools, notebook, async () => ({kind: 'missing'}))).problems;
}

function applyEdits(source: string, edits: readonly CellEdit[]): string {
  return [...edits]
    .toSorted((left, right) => right.from - left.from)
    .reduce((text, edit) => `${text.slice(0, edit.from)}${edit.insert}${text.slice(edit.to)}`, source);
}
