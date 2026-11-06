import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {beforeAll, describe, expect, it} from 'vite-plus/test';

import {buildNotebook} from '#/buildNotebook.ts';
import type {CompileTools} from '#/compileTools.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import {answerLanguageQuestion} from '#/languageService.ts';
import {loadCompileTools} from '#/node.ts';
import type {LanguageAnswers, LanguageFeature, LanguageQuestion} from '#/types/checker.ts';
import type {DependencyResolver} from '#/types/compile.ts';
import type {RenameOutcome} from '#/types/language.ts';

/*
 * Constants.
 */

const NOTEBOOK = readNotebook(`---
typerion: 1
title: 'Asked about'
summary: ''
---

\`\`\`ts {#config}
/** How far light goes in a second, in metres. */
export const speed = 299_792_458;

export const unit = 'm/s';

export function scale(value: number, factor: number): number {
  return value * factor;
}
\`\`\`

\`\`\`py {#rows}
__all__ = ['users']
users = [1, 2]
\`\`\`

\`\`\`ts {#use}
import {speed, scale} from 'cell:config';
import {users} from 'cell:rows';
import {speedOfLight} from 'typerion:physics/constants';

export const doubled = scale(speed, 2);
console.log('🛰', users, speedOfLight, doubled.toFixed(1));
\`\`\`
`);

/** A notebook whose TypeScript is read by a text cell, a data cell and a SQL cell. */
const MIXED = readNotebook(`---
typerion: 1
title: 'Read by other cells'
summary: ''
---

\`\`\`csv {#missions}
target,launched
Mars,1965-07-14
\`\`\`

\`\`\`ts {#orbit}
import {rows} from 'cell:missions';

export const period = 365.25;
export const since = new Date('1960-01-01');
export const count = rows.length;
\`\`\`

<!-- cell caption -->
A year lasts \${cell.orbit.period.toFixed(1)} days, or \${cell.orbit.period} exactly.

\`\`\`sql {#launches columns="target:text"}
select target from cell.missions where launched > $cell.orbit.since
\`\`\`
`);

/** A cell imported every way a rename at the cursor must keep to the name written there. */
const IMPORTED = readNotebook(`---
typerion: 1
title: 'Imported every way'
summary: ''
---

\`\`\`ts {#a}
setup();
function setup() {}
export const foo = 1;
export default function g() {
  return 2;
}
\`\`\`

\`\`\`ts {#b}
import * as A from 'cell:a';
import f from 'cell:a';
import {foo as bar} from 'cell:a';

const o = {bar};
console.log(A.foo, f(), bar, o.bar);
\`\`\`
`);

const resolveConstants: DependencyResolver = () =>
  Promise.resolve({kind: 'found', source: 'export const speedOfLight = 299_792_458;\n'});

/*
 * Tests.
 */

describe('answerLanguageQuestion', () => {
  // `let` because the compiler loads once for the suite.
  let tools: CompileTools;

  beforeAll(async () => {
    tools = await loadCompileTools({fetch: createFakeFetch({})});
    await buildNotebook(tools, NOTEBOOK, resolveConstants);
  });

  it("hovers a name imported from another cell with its type and its documentation, at the cell's offsets", () => {
    const offset = offsetAfter('use', 'doubled = scale(') + 1;

    const hover = ask(tools, {feature: 'hover', notebook: NOTEBOOK, cell: 'use', offset});

    expect(hover?.markdown).toContain('const speed: 299792458');
    expect(hover?.markdown).toContain('How far light goes in a second');
    expect(readSource('use').slice(hover?.from, hover?.to)).toBe('speed');
  });

  it("completes a value's members after a dot, as an edit at the cursor", () => {
    const offset = offsetAfter('use', 'doubled.');

    const completions = ask(tools, {
      feature: 'complete',
      notebook: NOTEBOOK,
      cell: 'use',
      offset,
      triggerCharacter: '.'
    });

    const toFixed = completions?.items.find(item => item.label === 'toFixed');
    expect(completions?.from).toBe(offset);
    expect(toFixed?.edit.from).toBe(offset);
  });

  it("offers another cell's export with the import it adds, in the notebook's brace style", () => {
    const edited = editCell(NOTEBOOK, 'use', source => `${source}\nconsole.log(uni`);
    const source = readSource('use', edited);

    const completions = ask(tools, {
      feature: 'complete',
      notebook: edited,
      cell: 'use',
      offset: source.length,
      triggerCharacter: undefined
    });
    const unit = completions?.items.find(item => item.label === 'unit');
    const resolved =
      unit === undefined
        ? undefined
        : ask(tools, {feature: 'resolveCompletion', notebook: edited, cell: 'use', item: unit.item});
    const accepted = applyEdits(edited, [
      ...(resolved?.additionalEdits ?? []).map(edit => ({cell: 'use', ...edit})),
      ...(unit === undefined ? [] : [{cell: 'use', ...unit.edit}])
    ]);

    expect(completions?.cellSource).toBe(source);
    expect(resolved?.cellSource).toBe(source);
    expect(unit?.source).toBe('cell:config');
    expect(readSource('use', accepted)).toContain("import {speed, scale, unit} from 'cell:config';");
    expect(readSource('use', accepted)).toMatch(/console\.log\(unit$/);
  });

  it('names the parameter the cursor is on in signature help', () => {
    const offset = offsetAfter('use', 'scale(speed, ');

    const help = ask(tools, {
      feature: 'signatureHelp',
      notebook: NOTEBOOK,
      cell: 'use',
      offset,
      triggerCharacter: ','
    });

    const signature = help?.signatures[help.activeSignature];
    const active = signature?.parameters[signature.activeParameter ?? -1];
    expect(signature?.label.slice(active?.from, active?.to)).toBe('factor: number');
  });

  it("goes to another cell's definition, a Python cell's shared name, and an imported node's", () => {
    const at = (text: string): readonly unknown[] =>
      ask(tools, {
        feature: 'definition',
        notebook: NOTEBOOK,
        cell: 'use',
        offset: offsetAfter('use', text) + 1
      });

    const [config] = at('doubled = scale(');

    expect(config).toMatchObject({kind: 'cell', cell: 'config'});
    expect(readSpan('config', config)).toBe('speed');
    expect(at("console.log('🛰', ")).toEqual([{kind: 'export', cell: 'rows', name: 'users'}]);
    expect(at("console.log('🛰', users, ")).toEqual([
      {kind: 'node', specifier: 'typerion:physics/constants', name: 'speedOfLight'}
    ]);
  });

  it("finds a name's definition and uses across cells, in the source each was found in", async () => {
    await buildNotebook(tools, MIXED, resolveConstants);

    const references = ask(tools, {
      feature: 'references',
      notebook: MIXED,
      cell: 'orbit',
      offset: offsetAfter('orbit', 'export const per', MIXED)
    });

    expect(
      references.map(({cell, source, spans}) => ({
        cell,
        isCurrent: source === readSource(cell, MIXED),
        words: spans.map(span => source.slice(span.from, span.to))
      }))
    ).toEqual([
      {cell: 'orbit', isCurrent: true, words: ['period']},
      {cell: 'caption', isCurrent: true, words: ['period', 'period']}
    ]);
  });

  it('answers from the cells as the question has them, not as the last check had them', () => {
    const edited = editCell(NOTEBOOK, 'config', source =>
      source.replace('export const speed = 299_792_458;', "export const speed = 'fast';")
    );

    const hover = ask(tools, {
      feature: 'hover',
      notebook: edited,
      cell: 'use',
      offset: offsetAfter('use', 'doubled = scale(') + 1
    });

    expect(hover?.markdown).toContain('"fast"');
  });

  it('renames a name in every TypeScript cell that uses it', () => {
    const rename = ask(tools, {
      feature: 'rename',
      notebook: NOTEBOOK,
      cell: 'use',
      offset: offsetAfter('use', 'doubled = scale(') + 1,
      newName: 'velocity'
    });

    const edited = rename.kind === 'renamed' ? applyRename(NOTEBOOK, rename) : undefined;
    expect(readSource('config', edited)).toContain('export const velocity = 299_792_458;');
    expect(readSource('use', edited)).toContain("import {velocity, scale} from 'cell:config';");
    expect(readSource('use', edited)).toContain('scale(velocity, 2)');
  });

  it("refuses a rename to a name a cell can't take, and one a Python cell shares", () => {
    const at = {notebook: NOTEBOOK, cell: 'use'} as const;

    const reserved = ask(tools, {
      feature: 'rename',
      ...at,
      offset: offsetAfter('use', 'doubled = scale(') + 1,
      newName: '__typerionSpeed'
    });
    const shared = ask(tools, {
      feature: 'rename',
      ...at,
      offset: offsetAfter('use', "console.log('🛰', ") + 1,
      newName: 'people'
    });

    expect(reserved.kind).toBe('refused');
    expect(shared).toEqual({
      kind: 'refused',
      reason: 'The Python cell `rows` shares this name, so rename it there.'
    });
  });

  it("renames a name a text cell's live values read, at their places in the text", async () => {
    await buildNotebook(tools, MIXED, resolveConstants);

    const rename = ask(tools, {
      feature: 'rename',
      notebook: MIXED,
      cell: 'orbit',
      offset: offsetAfter('orbit', 'export const ', MIXED) + 1,
      newName: 'year'
    });

    const edited = rename.kind === 'renamed' ? applyRename(MIXED, rename) : undefined;
    expect(readSource('caption', edited)).toBe(
      'A year lasts ${cell.orbit.year.toFixed(1)} days, or ${cell.orbit.year} exactly.'
    );
    expect(readSource('orbit', edited)).toContain('export const year = 365.25;');
  });

  it('refuses a rename a SQL cell or a data cell would have to follow, and one of the language', async () => {
    await buildNotebook(tools, MIXED, resolveConstants);
    const at = (text: string) => ({
      notebook: MIXED,
      cell: 'orbit',
      offset: offsetAfter('orbit', text, MIXED) + 1
    });

    const since = ask(tools, {feature: 'rename', ...at('export const si'), newName: 'start'});
    const column = ask(tools, {feature: 'rename', ...at('import {'), newName: 'records'});
    const language = ask(tools, {feature: 'rename', ...at('rows.'), newName: 'size'});

    expect(since).toEqual({
      kind: 'refused',
      reason: "The SQL cell `launches` uses this name, so it can't be renamed from code."
    });
    expect(column).toEqual({
      kind: 'refused',
      reason: 'The data cell `missions` names this as a column, so rename the column there.'
    });
    expect(language).toEqual({
      kind: 'refused',
      reason: "That name comes from a package or the language itself, so it can't be renamed here."
    });
  });

  it('renames only the name the cursor is on, however the cell imports it', async () => {
    await buildNotebook(tools, IMPORTED, resolveConstants);
    const rename = (text: string, delta: number, newName: string) => {
      const offset = offsetAfter('b', text, IMPORTED) + delta;
      const outcome = ask(tools, {feature: 'rename', notebook: IMPORTED, cell: 'b', offset, newName});
      return applyRename(IMPORTED, outcome);
    };

    const namespace = rename('console.log(', 1, 'B');
    const specifier = rename("import * as A from 'cell:", 0, 'B');
    const defaultImport = rename('A.foo, ', 1, 'h');
    const alias = rename('A.foo, f(), ', 1, 'baz');
    const property = rename('o.', 1, 'value');

    expect(readSource('b', namespace)).toContain("import * as B from 'cell:a';");
    expect(readSource('b', namespace)).toContain('console.log(B.foo');
    expect(readSource('b', defaultImport)).toContain("import h from 'cell:a';");
    expect(readSource('b', defaultImport)).toContain('h(), bar');
    expect(readSource('b', alias)).toContain("import {foo as baz} from 'cell:a';");
    expect(readSource('b', alias)).toContain('const o = {bar: baz};');
    expect(readSource('b', property)).toContain('const o = {value: bar};');
    expect(readSource('b', property)).toContain('o.value);');
    for (const renamed of [namespace, specifier, defaultImport, alias, property]) {
      expect(readSource('a', renamed)).toBe(readSource('a', IMPORTED));
    }
  });

  it('refuses a completion another cell offered, before it reaches the session', () => {
    const completions = ask(tools, {
      feature: 'complete',
      notebook: NOTEBOOK,
      cell: 'config',
      offset: offsetAfter('config', 'return val'),
      triggerCharacter: undefined
    });
    const item = completions?.items.find(candidate => candidate.label === 'value')?.item;

    expect(() =>
      ask(tools, {feature: 'resolveCompletion', notebook: NOTEBOOK, cell: 'use', item: item ?? {label: ''}})
    ).toThrow("That completion wasn't one `use` offered, so it can't be resolved there.");
    expect(() =>
      ask(tools, {
        feature: 'resolveCompletion',
        notebook: NOTEBOOK,
        cell: 'use',
        item: {label: 'x', data: {}}
      })
    ).toThrow();
  });

  it("keeps the session through a request it can't serve, such as a cell holding a NUL", async () => {
    await buildNotebook(tools, NOTEBOOK, resolveConstants);
    const withNul = editCell(NOTEBOOK, 'config', source => `${source}\n// \u0000`);
    const at = {cell: 'use', offset: offsetAfter('use', "console.log('🛰', users, ") + 1} as const;

    expect(() => ask(tools, {feature: 'definition', notebook: withNul, ...at})).toThrow('NUL');
    // A new session would lack the imported node, which only a check opens.
    expect(ask(tools, {feature: 'definition', notebook: NOTEBOOK, ...at})).toEqual([
      {kind: 'node', specifier: 'typerion:physics/constants', name: 'speedOfLight'}
    ]);
  });

  it('answers before any check, from a session it starts', async () => {
    const fresh = await loadCompileTools({fetch: createFakeFetch({})});

    const hover = ask(fresh, {
      feature: 'hover',
      notebook: NOTEBOOK,
      cell: 'config',
      offset: offsetAfter('config', 'export function ') + 1
    });

    expect(hover?.markdown).toContain('function scale(value: number, factor: number): number');
  });
});

/*
 * Helpers.
 */

function ask<Feature extends LanguageFeature>(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {readonly feature: Feature}>
): LanguageAnswers[Feature] {
  const answer = answerLanguageQuestion(tools, question);
  if (answer.feature !== question.feature) {
    throw new Error(`Expected a ${question.feature} answer, not ${answer.feature}.`);
  }
  return answer.value as LanguageAnswers[Feature];
}

function readNotebook(text: string): Notebook {
  const read = readNotebookFile(text);
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0].code}.`);
  }
  return read.notebook;
}

function readSource(cellName: string, notebook: Notebook | undefined = NOTEBOOK): string {
  const source = notebook?.cells.find(cell => cell.name === cellName)?.source;
  if (source === undefined) {
    throw new Error(`Expected a cell named ${cellName}.`);
  }
  return source;
}

function readSpan(cellName: string, target: unknown): string {
  const {from, to} = target as {readonly from: number; readonly to: number};
  return readSource(cellName).slice(from, to);
}

/** The offset just after `text` in the cell's source. */
function offsetAfter(cellName: string, text: string, notebook: Notebook = NOTEBOOK): number {
  const source = readSource(cellName, notebook);
  const at = source.indexOf(text);
  if (at === -1) {
    throw new Error(`Expected ${JSON.stringify(text)} in ${cellName}.`);
  }
  return at + text.length;
}

function editCell(notebook: Notebook, cellName: string, edit: (source: string) => string): Notebook {
  return {
    ...notebook,
    cells: notebook.cells.map(cell => (cell.name === cellName ? {...cell, source: edit(cell.source)} : cell))
  };
}

/** Applies a rename, after checking each change was made for the text it's applied to. */
function applyRename(notebook: Notebook, outcome: RenameOutcome): Notebook {
  if (outcome.kind === 'refused') {
    return notebook;
  }
  for (const change of outcome.changes) {
    expect(change.source).toBe(readSource(change.cell, notebook));
  }
  return applyEdits(
    notebook,
    outcome.changes.flatMap(change => change.edits.map(edit => ({cell: change.cell, ...edit})))
  );
}

function applyEdits(
  notebook: Notebook,
  edits: readonly {
    readonly cell: string;
    readonly from: number;
    readonly to: number;
    readonly insert: string;
  }[]
): Notebook {
  return {
    ...notebook,
    cells: notebook.cells.map(cell =>
      edits
        .filter(edit => edit.cell === cell.name)
        .toSorted((left, right) => right.from - left.from)
        .reduce(
          (edited, edit) => ({
            ...edited,
            source: `${edited.source.slice(0, edit.from)}${edit.insert}${edited.source.slice(edit.to)}`
          }),
          cell
        )
    )
  };
}
