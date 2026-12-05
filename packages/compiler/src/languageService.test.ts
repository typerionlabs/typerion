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
import {speedOfLight} from 'typerion:constants/physics';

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

const MARKDOWN_SOURCE = [
  '🧭 period is plain prose.',
  'First ${cell.calc.period}.',
  'Second ${(() => {',
  '  const marker = "🛰"; return marker + cell.calc.period;',
  '})()}.',
  'Scaled ${cell.calc.scale(cell.calc.period, 2)}.',
  '`Literal ${cell.calc.period}`.',
  '\\${cell.calc.period}',
  '```ts',
  '${cell.calc.period}',
  '```',
  '',
  '[^fixed]: ${cell.calc.period}'
].join('\n');

const MARKDOWN = readNotebook(`---
typerion: 1
title: 'Language questions in Markdown'
summary: ''
---

\`\`\`ts {#calc}
/** Length of the authored orbit, in days. */
export const period = 365.25;

export function scale(value: number, factor: number): number {
  return value * factor;
}
\`\`\`

<!-- cell text -->
${MARKDOWN_SOURCE}
`);

const UNFINISHED_IMPORT = editCell(
  readNotebook(`---
typerion: 1
title: 'An unfinished region is not a module'
summary: ''
---

\`\`\`ts {#calc}
export const period = 365.25;
\`\`\`

<!-- cell text -->
Draft.

\`\`\`ts {#use}
import {period} from 'cell:calc';
import {phantom} from 'cell:text/unfinished-0';
import * as draft from 'cell:text/unfinished-0';
console.log(period, phantom, draft.ph);
\`\`\`
`),
  'text',
  () => '${1} then ${0); export const phantom = 7;//'
);

const AMBIENT_NOTEBOOK = readNotebook(`---
typerion: 1
title: 'Query ambient isolation'
summary: ''
---

\`\`\`ts {#calc}
/** Authored period for query isolation. */
export const period = 365.25;
\`\`\`

<!-- cell text -->
Draft.

\`\`\`ts {#probe}
import {period} from 'cell:calc';
export const label = 'orbit';
label.phan;
label.phantom();
label.toUpperCase();
console.log(period);
\`\`\`
`);

const AMBIENT_QUERY = editCell(
  AMBIENT_NOTEBOOK,
  'text',
  () => '${0); declare global { interface String { phantom(): number; } } //'
);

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

  it("hovers a name imported from another cell with its type and its documentation, at the cell's offsets", async () => {
    const offset = offsetAfter('use', 'doubled = scale(') + 1;

    const hover = await ask(tools, {feature: 'hover', notebook: NOTEBOOK, cell: 'use', offset});

    expect(hover?.markdown).toContain('const speed: 299792458');
    expect(hover?.markdown).toContain('How far light goes in a second');
    expect(readSource('use').slice(hover?.from, hover?.to)).toBe('speed');
  });

  it("completes a value's members after a dot, as an edit at the cursor", async () => {
    const offset = offsetAfter('use', 'doubled.');

    const completions = await ask(tools, {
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

  it("offers another cell's export with the import it adds, in the notebook's brace style", async () => {
    const edited = editCell(NOTEBOOK, 'use', source => `${source}\nconsole.log(uni`);
    const source = readSource('use', edited);

    const completions = await ask(tools, {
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
        : await ask(tools, {feature: 'resolveCompletion', notebook: edited, cell: 'use', item: unit.item});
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

  it('names the parameter the cursor is on in signature help', async () => {
    const offset = offsetAfter('use', 'scale(speed, ');

    const help = await ask(tools, {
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

  it("goes to another cell's definition, a Python cell's shared name, and an imported node's", async () => {
    const at = async (text: string): Promise<readonly unknown[]> =>
      await ask(tools, {
        feature: 'definition',
        notebook: NOTEBOOK,
        cell: 'use',
        offset: offsetAfter('use', text) + 1
      });

    const [config] = await at('doubled = scale(');

    expect(config).toMatchObject({kind: 'cell', cell: 'config'});
    expect(readSpan('config', config)).toBe('speed');
    expect(await at("console.log('🛰', ")).toEqual([{kind: 'export', cell: 'rows', name: 'users'}]);
    expect(await at("console.log('🛰', users, ")).toEqual([
      {kind: 'node', specifier: 'typerion:constants/physics', name: 'speedOfLight'}
    ]);
  });

  it('finds an imported data cell column and key in the CSV, and refuses to rename the column', async () => {
    const notebook = readNotebook(`---
typerion: 1
title: 'Two stars'
summary: ''
---

\`\`\`csv {#unread key=name}
name,kelvin
Rigel,9999
\`\`\`

\`\`\`csv {#measured key=name}
name,kelvin
Betelgeuse,3600
Rigel,12100
\`\`\`

\`\`\`ts {#hot}
import {byName} from 'cell:measured';
export const hot = byName.Rigel.kelvin;
\`\`\`
`);
    await buildNotebook(tools, notebook, resolveConstants);

    const at = (text: string) => ({
      notebook,
      cell: 'hot',
      offset: offsetAfter('hot', text, notebook) + 1
    });
    const column = offsetAfter('measured', 'name,', notebook);
    const key = offsetAfter('measured', '\n', notebook) + 'Betelgeuse,3600\n'.length;

    expect(await ask(tools, {feature: 'definition', ...at('byName.Rigel.')})).toEqual([
      {kind: 'cell', cell: 'measured', from: column, to: column + 'kelvin'.length}
    ]);
    expect(await ask(tools, {feature: 'definition', ...at('byName.')})).toEqual([
      {kind: 'cell', cell: 'measured', from: key, to: key + 'Rigel'.length}
    ]);

    const rename = await ask(tools, {feature: 'rename', ...at('byName.Rigel.'), newName: 'temperature'});
    expect(rename.kind).toBe('refused');
  });

  it('reveals the whole CSV field when a generated property escapes its header', async () => {
    const header = '"temp ""K"""';
    const notebook = readNotebook(`---
typerion: 1
title: 'Quoted field'
summary: ''
---

\`\`\`csv {#measured key=name}
name,${header}
Rigel,12100
\`\`\`

\`\`\`ts {#hot}
import {byName} from 'cell:measured';
export const hot = byName.Rigel['temp "K"'];
\`\`\`
`);
    await buildNotebook(tools, notebook, resolveConstants);
    const from = offsetAfter('measured', 'name,', notebook);
    expect(
      await ask(tools, {
        feature: 'definition',
        notebook,
        cell: 'hot',
        offset: offsetAfter('hot', "byName.Rigel['", notebook) + 1
      })
    ).toEqual([{kind: 'cell', cell: 'measured', from, to: from + header.length}]);
  });

  it("finds a name's definition and uses across cells, in the source each was found in", async () => {
    await buildNotebook(tools, MIXED, resolveConstants);

    const references = await ask(tools, {
      feature: 'references',
      notebook: MIXED,
      cell: 'orbit',
      offset: offsetAfter('orbit', 'export const per', MIXED)
    });

    expect(
      references.places.map(({cell, source, spans}) => ({
        cell,
        isCurrent: source === readSource(cell, MIXED),
        words: spans.map(span => source.slice(span.from, span.to))
      }))
    ).toEqual([
      {cell: 'orbit', isCurrent: true, words: ['period']},
      {cell: 'caption', isCurrent: true, words: ['period', 'period']}
    ]);
  });

  it('answers from the cells as the question has them, not as the last check had them', async () => {
    const edited = editCell(NOTEBOOK, 'config', source =>
      source.replace('export const speed = 299_792_458;', "export const speed = 'fast';")
    );

    const hover = await ask(tools, {
      feature: 'hover',
      notebook: edited,
      cell: 'use',
      offset: offsetAfter('use', 'doubled = scale(') + 1
    });

    expect(hover?.markdown).toContain('"fast"');
  });

  it('renames a name in every TypeScript cell that uses it', async () => {
    const rename = await ask(tools, {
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

  it("refuses a rename to a name a cell can't take, and one a Python cell shares", async () => {
    const at = {notebook: NOTEBOOK, cell: 'use'} as const;

    const reserved = await ask(tools, {
      feature: 'rename',
      ...at,
      offset: offsetAfter('use', 'doubled = scale(') + 1,
      newName: '__typerionSpeed'
    });
    const shared = await ask(tools, {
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

    const rename = await ask(tools, {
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

  it('finds an export where a query reads it, at each place the query names it, never in a string', async () => {
    const notebook = readNotebook(`---
typerion: 1
title: 'Found in queries'
summary: ''
---

\`\`\`ts {#orbit}
export const planets = [{name: 'Mars', moons: 2}];
\`\`\`

\`\`\`sql {#moons columns="name:text"}
select p.name from cell.orbit.planets p
join cell.orbit.planets q on p.name = q.name
where 'cell.orbit.planets' <> ''
\`\`\`
`);
    await buildNotebook(tools, notebook, resolveConstants);

    const found = await ask(tools, {
      feature: 'references',
      notebook,
      cell: 'orbit',
      offset: offsetAfter('orbit', 'export const pl', notebook) + 1
    });

    const query = found.places.find(each => each.cell === 'moons');
    expect(query?.spans.map(span => query.source.slice(span.from - 'cell.orbit.'.length, span.to))).toEqual([
      'cell.orbit.planets',
      'cell.orbit.planets'
    ]);
    expect(query?.spans[0]?.from).toBe(query?.source.indexOf('planets'));
  });

  it('renames an export where queries read it, as a table and as a parameter', async () => {
    const notebook = readNotebook(`---
typerion: 1
title: 'Read by queries'
summary: ''
---

\`\`\`ts {#orbit}
export const planets = [{name: 'Mars', moons: 2}];
export const since = 1;
\`\`\`

\`\`\`sql {#moons columns="name:text"}
select p.name from cell.orbit.planets p
join cell.orbit.planets q on p.name = q.name
where p.moons > $cell.orbit.since and 'cell.orbit.planets' <> ''
\`\`\`
`);
    await buildNotebook(tools, notebook, resolveConstants);
    const at = (text: string) => ({
      notebook,
      cell: 'orbit',
      offset: offsetAfter('orbit', text, notebook) + 1
    });

    const tables = await ask(tools, {feature: 'rename', ...at('export const pl'), newName: 'worlds'});
    const parameter = await ask(tools, {feature: 'rename', ...at('export const si'), newName: 'start'});

    expect(tables.kind === 'renamed' ? readSource('moons', applyRename(notebook, tables)) : tables).toBe(
      "select p.name from cell.orbit.worlds p\njoin cell.orbit.worlds q on p.name = q.name\nwhere p.moons > $cell.orbit.since and 'cell.orbit.planets' <> ''"
    );
    expect(
      parameter.kind === 'renamed' ? readSource('moons', applyRename(notebook, parameter)) : parameter
    ).toContain('where p.moons > $cell.orbit.start and');
  });

  it("refuses an export rename a query can't follow: a name SQL can't read, or rows read by the cell's name", async () => {
    const notebook = readNotebook(`---
typerion: 1
title: 'Read every way'
summary: ''
---

\`\`\`ts {#orbit}
export const rows = [{name: 'Mars'}];
export const planets = rows;
\`\`\`

\`\`\`sql {#moons columns="name:text"}
select * from cell.orbit join cell.orbit.rows r on true join cell.orbit.planets p on true
\`\`\`
`);
    await buildNotebook(tools, notebook, resolveConstants);
    const at = (text: string) => ({
      notebook,
      cell: 'orbit',
      offset: offsetAfter('orbit', text, notebook) + 1
    });

    expect(await ask(tools, {feature: 'rename', ...at('export const ro'), newName: 'records'})).toEqual({
      kind: 'refused',
      reason:
        "The SQL cell moons reads this name in a way a rename can't follow. Change it in that cell by hand first, then rename it here.",
      unfollowed: [{cell: 'moons', kind: 'sql'}]
    });
    expect(await ask(tools, {feature: 'rename', ...at('export const pl'), newName: 'planets$'})).toEqual({
      kind: 'refused',
      reason: 'Use letters, digits and underscores, not starting with a digit.'
    });
  });

  it('refuses a rename a data cell would have to follow, and one of the language', async () => {
    await buildNotebook(tools, MIXED, resolveConstants);
    const at = (text: string) => ({
      notebook: MIXED,
      cell: 'orbit',
      offset: offsetAfter('orbit', text, MIXED) + 1
    });

    const column = await ask(tools, {feature: 'rename', ...at('import {'), newName: 'records'});
    const language = await ask(tools, {feature: 'rename', ...at('rows.'), newName: 'size'});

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
    const rename = async (text: string, delta: number, newName: string) => {
      const offset = offsetAfter('b', text, IMPORTED) + delta;
      const outcome = await ask(tools, {feature: 'rename', notebook: IMPORTED, cell: 'b', offset, newName});
      return applyRename(IMPORTED, outcome);
    };

    const namespace = await rename('console.log(', 1, 'B');
    const specifier = await rename("import * as A from 'cell:", 0, 'B');
    const defaultImport = await rename('A.foo, ', 1, 'h');
    const alias = await rename('A.foo, f(), ', 1, 'baz');
    const property = await rename('o.', 1, 'value');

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

  it('refuses a completion another cell offered, before it reaches the session', async () => {
    const completions = await ask(tools, {
      feature: 'complete',
      notebook: NOTEBOOK,
      cell: 'config',
      offset: offsetAfter('config', 'return val'),
      triggerCharacter: undefined
    });
    const item = completions?.items.find(candidate => candidate.label === 'value')?.item;

    await expect(
      ask(tools, {feature: 'resolveCompletion', notebook: NOTEBOOK, cell: 'use', item: item ?? {label: ''}})
    ).rejects.toThrow();
    await expect(
      ask(tools, {
        feature: 'resolveCompletion',
        notebook: NOTEBOOK,
        cell: 'use',
        item: {label: 'x', data: {}}
      })
    ).rejects.toThrow();
  });

  it("keeps the session through a request it can't serve, such as a cell holding a NUL", async () => {
    await buildNotebook(tools, NOTEBOOK, resolveConstants);
    const withNul = editCell(NOTEBOOK, 'config', source => `${source}\n// \u0000`);
    const at = {cell: 'use', offset: offsetAfter('use', "console.log('🛰', users, ") + 1} as const;

    await expect(ask(tools, {feature: 'definition', notebook: withNul, ...at})).rejects.toThrow('NUL');
    // A new session would lack the imported node, which only a check opens.
    expect(await ask(tools, {feature: 'definition', notebook: NOTEBOOK, ...at})).toEqual([
      {kind: 'node', specifier: 'typerion:constants/physics', name: 'speedOfLight'}
    ]);
  });

  describe('Markdown live expressions', () => {
    it('returns hover documentation and the original UTF16 span after multiline and astral text', async () => {
      const from = offsetAfter('text', 'return marker + cell.calc.', MARKDOWN);
      const hover = await ask(tools, {
        feature: 'hover',
        notebook: MARKDOWN,
        cell: 'text',
        offset: from + 1
      });

      expect(hover).toMatchObject({from, to: from + 'period'.length});
      expect(hover?.markdown).toContain('Length of the authored orbit, in days.');
    });

    it('maps definitions to authored TypeScript and to a local declaration in the Markdown', async () => {
      const external = await ask(tools, {
        feature: 'definition',
        notebook: MARKDOWN,
        cell: 'text',
        offset: offsetAfter('text', 'return marker + cell.calc.', MARKDOWN) + 1
      });
      const local = await ask(tools, {
        feature: 'definition',
        notebook: MARKDOWN,
        cell: 'text',
        offset: offsetAfter('text', 'return ', MARKDOWN) + 1
      });
      const period = offsetAfter('calc', 'export const ', MARKDOWN);
      const marker = offsetAfter('text', 'const ', MARKDOWN);

      expect(external).toEqual([{kind: 'cell', cell: 'calc', from: period, to: period + 'period'.length}]);
      expect(local).toEqual([{kind: 'cell', cell: 'text', from: marker, to: marker + 'marker'.length}]);
    });

    it('finds only authored live references, excluding prose, escapes, code and static notes', async () => {
      const declaration = offsetAfter('calc', 'export const ', MARKDOWN);
      const uses = [
        offsetAfter('text', 'First ${cell.calc.', MARKDOWN),
        offsetAfter('text', 'return marker + cell.calc.', MARKDOWN),
        offsetAfter('text', 'scale(cell.calc.', MARKDOWN)
      ] as const;
      const references = await ask(tools, {
        feature: 'references',
        notebook: MARKDOWN,
        cell: 'text',
        offset: uses[0] + 1
      });

      expect(references.places).toEqual([
        {
          cell: 'calc',
          source: readSource('calc', MARKDOWN),
          spans: [{from: declaration, to: declaration + 'period'.length}]
        },
        {
          cell: 'text',
          source: readSource('text', MARKDOWN),
          spans: uses.map(from => ({from, to: from + 'period'.length}))
        }
      ]);
    });

    it('renames from Markdown without changing literal text or adding generated module edits', async () => {
      const outcome = await ask(tools, {
        feature: 'rename',
        notebook: MARKDOWN,
        cell: 'text',
        offset: offsetAfter('text', 'return marker + cell.calc.', MARKDOWN) + 1,
        newName: 'year'
      });
      const renamed = applyRename(MARKDOWN, outcome);

      expect(outcome.kind).toBe('renamed');
      expect(readSource('calc', renamed)).toBe(
        readSource('calc', MARKDOWN).replace('export const period', 'export const year')
      );
      expect(readSource('text', renamed)).toBe(
        readSource('text', MARKDOWN)
          .replace('First ${cell.calc.period}', 'First ${cell.calc.year}')
          .replace('return marker + cell.calc.period;', 'return marker + cell.calc.year;')
          .replace('scale(cell.calc.period,', 'scale(cell.calc.year,')
      );
    });

    it.each([
      {name: 'an unfinished expression', unfinished: 'Open ${bad then '},
      {name: 'an unterminated string', unfinished: 'Open ${"unfinished then '},
      {name: 'an unfinished block comment', unfinished: 'Open ${/* unfinished then '},
      {name: 'an unfinished template', unfinished: 'Open ${`unfinished then '}
    ])('canonical ownership renames executing values after $name', async ({unfinished}) => {
      const leading = '🧭 Before ${`template ${cell.calc.period}`}.\n';
      const source = leading + unfinished + '${cell.calc.period}';
      const notebook = editCell(MARKDOWN, 'text', () => source);
      const before = await buildNotebook(tools, notebook, resolveConstants);
      expect(before.problems.filter(problem => problem.severity === 'error')).toEqual([]);

      const outcome = await ask(tools, {
        feature: 'rename',
        notebook,
        cell: 'calc',
        offset: offsetAfter('calc', 'export const ', notebook) + 1,
        newName: 'year'
      });
      const renamed = applyRename(notebook, outcome);

      expect(outcome.kind).toBe('renamed');
      expect(readSource('calc', renamed)).toBe(
        readSource('calc', notebook).replace('export const period', 'export const year')
      );
      expect(readSource('text', renamed)).toBe(
        '🧭 Before ${`template ${cell.calc.year}`}.\n' + unfinished + '${cell.calc.year}'
      );
      const after = await buildNotebook(tools, renamed, resolveConstants);
      expect(after.problems.filter(problem => problem.severity === 'error')).toEqual([]);
    });

    it.each([
      {name: 'inline code', region: '`literal ${cell.calc.period}`', inside: undefined},
      {
        name: 'inline math',
        region: '$0 + cell.calc.period + ${cell.calc.period}$',
        inside: 'cell.calc.period'
      }
    ])('canonical ownership excludes $name and retains its live neighbors', async ({region, inside}) => {
      const prefix = '🧭 Open ${bad +\n';
      const source = prefix + region + ' tail ${cell.calc.period}';
      const notebook = editCell(MARKDOWN, 'text', () => source);
      const opaqueFrom = prefix.length + region.indexOf('cell.calc.period') + 'cell.calc.'.length;
      const declaration = offsetAfter('calc', 'export const ', notebook);
      const liveFroms: number[] = [];
      if (inside !== undefined) {
        liveFroms.push(prefix.length + region.lastIndexOf(inside) + 'cell.calc.'.length);
      }
      liveFroms.push(source.lastIndexOf('cell.calc.period') + 'cell.calc.'.length);

      expect(
        await ask(tools, {feature: 'hover', notebook, cell: 'text', offset: opaqueFrom + 1})
      ).toBeUndefined();
      for (const from of liveFroms) {
        expect(await ask(tools, {feature: 'definition', notebook, cell: 'text', offset: from + 1})).toEqual([
          {kind: 'cell', cell: 'calc', from: declaration, to: declaration + 'period'.length}
        ]);
      }
    });

    it('review ownership renames the live tail without editing code after the canonical math close', async () => {
      const source = '$x=${bad + `literal ${cell.calc.period}`$ tail ${cell.calc.period}';
      const notebook = editCell(MARKDOWN, 'text', () => source);
      const outcome = await ask(tools, {
        feature: 'rename',
        notebook,
        cell: 'calc',
        offset: offsetAfter('calc', 'export const ', notebook) + 1,
        newName: 'year'
      });
      expect(outcome.kind).toBe('renamed');
      const renamed = applyRename(notebook, outcome);
      expect(readSource('text', renamed)).toBe(
        '$x=${bad + `literal ${cell.calc.period}`$ tail ${cell.calc.year}'
      );
    });

    it('review ownership keeps query-only exports out of imported definitions', async () => {
      const declaration = offsetAfter('calc', 'export const ', UNFINISHED_IMPORT);
      expect(
        await ask(tools, {
          feature: 'definition',
          notebook: UNFINISHED_IMPORT,
          cell: 'use',
          offset: offsetAfter('use', 'console.log(', UNFINISHED_IMPORT) + 1
        })
      ).toEqual([{kind: 'cell', cell: 'calc', from: declaration, to: declaration + 'period'.length}]);
      const targets = await ask(tools, {
        feature: 'definition',
        notebook: UNFINISHED_IMPORT,
        cell: 'use',
        offset: offsetAfter('use', 'console.log(period, ', UNFINISHED_IMPORT) + 1
      });
      expect(targets.every(target => target.kind === 'cell' && target.cell === 'use')).toBe(true);
    });

    it('review ownership excludes query-only exports from an imported namespace completion', async () => {
      const completions = await ask(tools, {
        feature: 'complete',
        notebook: UNFINISHED_IMPORT,
        cell: 'use',
        offset: offsetAfter('use', 'draft.ph', UNFINISHED_IMPORT),
        triggerCharacter: undefined
      });
      expect(completions?.items.some(item => item.label === 'phantom') ?? false).toBe(false);
    });

    it('review.query.ambient keeps query-only global members out of ordinary TypeScript completions', async () => {
      const fresh = await loadCompileTools({fetch: createFakeFetch({})});
      const complete = async (notebook: Notebook, needle: string) =>
        await ask(fresh, {
          feature: 'complete',
          notebook,
          cell: 'probe',
          offset: offsetAfter('probe', needle, notebook),
          triggerCharacter: undefined
        });
      expect(
        (await complete(AMBIENT_NOTEBOOK, 'label.phan'))?.items.some(item => item.label === 'phantom') ??
          false
      ).toBe(false);
      expect(
        (await complete(AMBIENT_NOTEBOOK, 'label.toU'))?.items.some(item => item.label === 'toUpperCase') ??
          false
      ).toBe(true);
      await ask(fresh, {
        feature: 'hover',
        notebook: AMBIENT_QUERY,
        cell: 'text',
        offset: readSource('text', AMBIENT_QUERY).indexOf('phantom') + 1
      });
      expect(
        (await complete(AMBIENT_QUERY, 'label.phan'))?.items.some(item => item.label === 'phantom') ?? false
      ).toBe(false);
      expect(
        (await complete(AMBIENT_QUERY, 'label.toU'))?.items.some(item => item.label === 'toUpperCase') ??
          false
      ).toBe(true);
    });

    it('review.query.ambient.good-markdown isolates a live completion from its unfinished neighbor', async () => {
      const fresh = await loadCompileTools({fetch: createFakeFetch({})});
      const goodSource =
        '🧭 Good ${cell.calc.period.toString().phan}; normal ${cell.calc.period.toString().toU}.';
      const before = editCell(AMBIENT_NOTEBOOK, 'text', () => goodSource);
      const source = `${goodSource}\n${readSource('text', AMBIENT_QUERY)}`;
      const notebook = editCell(AMBIENT_QUERY, 'text', () => source);
      const complete = async (draft: Notebook, needle: string) =>
        await ask(fresh, {
          feature: 'complete',
          notebook: draft,
          cell: 'text',
          offset: offsetAfter('text', needle, draft),
          triggerCharacter: undefined
        });
      expect(
        (await complete(before, 'cell.calc.period.toString().phan'))?.items.some(
          item => item.label === 'phantom'
        ) ?? false
      ).toBe(false);
      await ask(fresh, {
        feature: 'hover',
        notebook,
        cell: 'text',
        offset: source.lastIndexOf('phantom') + 1
      });
      const completions = await complete(notebook, 'cell.calc.period.toString().toU');
      const completion = completions?.items.find(item => item.label === 'toUpperCase');
      if (completion === undefined) {
        throw new Error('Expected the authored Markdown string to offer its native toUpperCase member.');
      }
      const resolved = await ask(fresh, {
        feature: 'resolveCompletion',
        notebook,
        cell: 'text',
        item: completion.item
      });
      const from = offsetAfter('text', 'normal ${cell.calc.period.toString().', notebook);
      expect(completions?.cellSource).toBe(source);
      expect(completion.edit).toEqual({from, to: from + 'toU'.length, insert: 'toUpperCase'});
      expect(resolved.cellSource).toBe(source);
      expect(resolved.additionalEdits).toEqual([]);
      expect(readSource('text', applyEdits(notebook, [{cell: 'text', ...completion.edit}]))).toBe(
        source.replace('toString().toU}', 'toString().toUpperCase}')
      );
      expect(
        (await complete(notebook, 'cell.calc.period.toString().phan'))?.items.some(
          item => item.label === 'phantom'
        ) ?? false
      ).toBe(false);
    });

    it('review.query.ambient preserves ordinary TypeScript hover after an unfinished global declaration', async () => {
      const fresh = await loadCompileTools({fetch: createFakeFetch({})});
      const hover = async (notebook: Notebook, needle: string) =>
        await ask(fresh, {
          feature: 'hover',
          notebook,
          cell: 'probe',
          offset: offsetAfter('probe', needle, notebook) - 1
        });
      const before = await hover(AMBIENT_NOTEBOOK, 'label.phantom');
      const control = await hover(AMBIENT_NOTEBOOK, 'console.log(period');
      expect(control?.markdown).toContain('Authored period for query isolation.');
      await ask(fresh, {
        feature: 'hover',
        notebook: AMBIENT_QUERY,
        cell: 'text',
        offset: readSource('text', AMBIENT_QUERY).indexOf('phantom') + 1
      });
      expect(await hover(AMBIENT_QUERY, 'label.phantom')).toEqual(before);
      expect(await hover(AMBIENT_QUERY, 'console.log(period')).toEqual(control);
    });

    it('review.query.ambient excludes query-only definitions while keeping authored TypeScript targets', async () => {
      const fresh = await loadCompileTools({fetch: createFakeFetch({})});
      const definitions = async (notebook: Notebook, needle: string) =>
        await ask(fresh, {
          feature: 'definition',
          notebook,
          cell: 'probe',
          offset: offsetAfter('probe', needle, notebook) - 1
        });
      const declaration = offsetAfter('calc', 'export const ', AMBIENT_NOTEBOOK);
      const expected = [{kind: 'cell', cell: 'calc', from: declaration, to: declaration + 'period'.length}];
      const before = await definitions(AMBIENT_NOTEBOOK, 'label.phantom');
      expect(await definitions(AMBIENT_NOTEBOOK, 'console.log(period')).toEqual(expected);
      await ask(fresh, {
        feature: 'hover',
        notebook: AMBIENT_QUERY,
        cell: 'text',
        offset: readSource('text', AMBIENT_QUERY).indexOf('phantom') + 1
      });
      expect(await definitions(AMBIENT_QUERY, 'label.phantom')).toEqual(before);
      expect(await definitions(AMBIENT_QUERY, 'console.log(period')).toEqual(expected);
    });

    it('review.query.ambient preserves unfinished Markdown references from an authored TypeScript owner', async () => {
      const fresh = await loadCompileTools({fetch: createFakeFetch({})});
      const source = 'Unfinished ${cell.calc.period';
      const notebook = editCell(MARKDOWN, 'text', () => source);
      const declaration = offsetAfter('calc', 'export const ', notebook);
      const from = source.indexOf('period');
      const references = await ask(fresh, {
        feature: 'references',
        notebook,
        cell: 'calc',
        offset: declaration + 1
      });
      expect(references.places.find(reference => reference.cell === 'text')).toEqual({
        cell: 'text',
        source,
        spans: [{from, to: from + 'period'.length}]
      });
    });

    it('review.query.ambient preserves renaming unfinished Markdown references from TypeScript', async () => {
      const fresh = await loadCompileTools({fetch: createFakeFetch({})});
      const source = 'Unfinished ${cell.calc.period';
      const notebook = editCell(MARKDOWN, 'text', () => source);
      const outcome = await ask(fresh, {
        feature: 'rename',
        notebook,
        cell: 'calc',
        offset: offsetAfter('calc', 'export const ', notebook) + 1,
        newName: 'year'
      });
      expect(outcome.kind).toBe('renamed');
      const renamed = applyRename(notebook, outcome);
      expect(readSource('text', renamed)).toBe('Unfinished ${cell.calc.year');
      expect(readSource('calc', renamed)).toBe(
        readSource('calc', notebook).replace('export const period', 'export const year')
      );
    });

    it('review.query.ambient leaves actual executable modules unchanged by an unfinished global declaration', async () => {
      const fresh = await loadCompileTools({fetch: createFakeFetch({})});
      const executable = editCell(
        AMBIENT_NOTEBOOK,
        'probe',
        () =>
          "import {period} from 'cell:calc';\nexport const label = 'orbit';\nconsole.log(period, label.toUpperCase());"
      );
      const before = await buildNotebook(fresh, executable, resolveConstants);
      expect(before.problems).toEqual([]);
      if (before.built === undefined) {
        throw new Error('Expected the authored TypeScript control to build.');
      }
      const changed = editCell(executable, 'text', () => readSource('text', AMBIENT_QUERY));
      await ask(fresh, {
        feature: 'hover',
        notebook: changed,
        cell: 'text',
        offset: readSource('text', changed).indexOf('phantom') + 1
      });
      const after = await buildNotebook(fresh, changed, resolveConstants);
      expect(after.problems).toEqual([]);
      expect([...before.built.javascriptByCell.keys()]).toEqual(['calc', 'probe']);
      expect(after.built?.javascriptByCell).toEqual(before.built.javascriptByCell);
    });

    it('review ownership never offers a private query export as a TypeScript auto-import', async () => {
      const notebook = editCell(UNFINISHED_IMPORT, 'use', () => 'export const value = pha;');
      const completions = await ask(tools, {
        feature: 'complete',
        notebook,
        cell: 'use',
        offset: offsetAfter('use', 'value = pha', notebook),
        triggerCharacter: undefined
      });
      expect(completions?.items.some(item => item.label === 'phantom') ?? false).toBe(false);
    });

    it('review ownership preserves real cell auto-imports beside private query views', async () => {
      const notebook = editCell(UNFINISHED_IMPORT, 'use', () => 'export const value = per;');
      const completions = await ask(tools, {
        feature: 'complete',
        notebook,
        cell: 'use',
        offset: offsetAfter('use', 'value = per', notebook),
        triggerCharacter: undefined
      });
      const period = completions?.items.find(item => item.label === 'period');
      if (period === undefined) {
        throw new Error('Expected a real cell auto-import beside the private query views.');
      }
      const resolved = await ask(tools, {
        feature: 'resolveCompletion',
        notebook,
        cell: 'use',
        item: structuredClone(period.item)
      });
      const applied = applyEdits(notebook, [
        {cell: 'use', ...period.edit},
        ...resolved.additionalEdits.map(edit => ({cell: 'use', ...edit}))
      ]);
      const field = readSource('use', applied).lastIndexOf('period');
      const declaration = offsetAfter('calc', 'export const ', applied);
      expect(
        await ask(tools, {feature: 'definition', notebook: applied, cell: 'use', offset: field + 1})
      ).toEqual([{kind: 'cell', cell: 'calc', from: declaration, to: declaration + 'period'.length}]);
    });

    it('canonical ownership resolves an unfinished projection after querying its completed neighbor', async () => {
      const prefix = '🧭 Open ${cell.calc.';
      const source = prefix + 'pe\n`literal ${hidden}` tail ${cell.calc.period}';
      const notebook = editCell(MARKDOWN, 'text', () => source);
      const offset = prefix.length + 'pe'.length;
      const completions = await ask(tools, {
        feature: 'complete',
        notebook,
        cell: 'text',
        offset,
        triggerCharacter: undefined
      });
      const completion = completions?.items.find(item => item.label === 'period');
      if (completion === undefined) {
        throw new Error('Expected the native period completion in the unfinished value.');
      }
      const neighborFrom = source.lastIndexOf('period');
      expect(
        await ask(tools, {feature: 'hover', notebook, cell: 'text', offset: neighborFrom + 1})
      ).toMatchObject({
        from: neighborFrom,
        to: neighborFrom + 'period'.length
      });
      const resolved = await ask(tools, {
        feature: 'resolveCompletion',
        notebook,
        cell: 'text',
        item: structuredClone(completion.item)
      });
      const applied = applyEdits(notebook, [
        {cell: 'text', ...completion.edit},
        ...resolved.additionalEdits.map(edit => ({cell: 'text', ...edit}))
      ]);
      expect(readSource('text', applied)).toBe(
        prefix + 'period\n`literal ${hidden}` tail ${cell.calc.period}'
      );
      const declaration = offsetAfter('calc', 'export const ', applied);
      expect(
        await ask(tools, {
          feature: 'definition',
          notebook: applied,
          cell: 'text',
          offset: prefix.length + 1
        })
      ).toEqual([{kind: 'cell', cell: 'calc', from: declaration, to: declaration + 'period'.length}]);
    });

    it('renames a Markdown-local binding at its original source spans', async () => {
      const outcome = await ask(tools, {
        feature: 'rename',
        notebook: MARKDOWN,
        cell: 'text',
        offset: offsetAfter('text', 'return ', MARKDOWN) + 1,
        newName: 'beacon'
      });
      const renamed = applyRename(MARKDOWN, outcome);

      expect(outcome.kind).toBe('renamed');
      expect(readSource('calc', renamed)).toBe(readSource('calc', MARKDOWN));
      expect(readSource('text', renamed)).toBe(
        readSource('text', MARKDOWN)
          .replace('const marker =', 'const beacon =')
          .replace('return marker +', 'return beacon +')
      );
    });

    it('does not present a generated namespace declaration as an authored definition or rename', async () => {
      const at = {
        notebook: MARKDOWN,
        cell: 'text',
        offset: offsetAfter('text', 'First ${', MARKDOWN) + 1
      };

      expect(await ask(tools, {feature: 'definition', ...at})).toEqual([]);
      expect((await ask(tools, {feature: 'rename', ...at, newName: 'bridge'})).kind).toBe('refused');
    });

    it('selects the authored call parameter at the original Markdown caret', async () => {
      const help = await ask(tools, {
        feature: 'signatureHelp',
        notebook: MARKDOWN,
        cell: 'text',
        offset: offsetAfter('text', 'scale(cell.calc.period, ', MARKDOWN),
        triggerCharacter: ','
      });
      const signature = help?.signatures[help.activeSignature];
      const parameter = signature?.parameters[signature.activeParameter ?? -1];

      expect(signature?.activeParameter).toBe(1);
      expect(parameter).toBeDefined();
      expect(signature?.label.slice(parameter?.from, parameter?.to)).toMatch(/\bfactor\b/);
    });

    it.each([
      {name: 'an empty complete value', body: '', closing: '}'},
      {name: 'an empty unfinished value', body: '', closing: ''},
      {name: 'an unfinished member', body: 'cell.calc.pe', closing: ''}
    ])('review ownership hides generated call signatures in $name', async ({body, closing}) => {
      const prefix = '🧭 Live ${cell.calc.period} then ${';
      const source = prefix + body + closing;
      const notebook = editCell(MARKDOWN, 'text', () => source);
      expect(
        await ask(tools, {
          feature: 'signatureHelp',
          notebook,
          cell: 'text',
          offset: prefix.length + body.length,
          triggerCharacter: undefined
        })
      ).toBeUndefined();
    });

    it('review ownership retains the authored call signature in an unfinished projection', async () => {
      const source = '🧭 Live ${cell.calc.period} then ${cell.calc.scale(cell.calc.period, ';
      const notebook = editCell(MARKDOWN, 'text', () => source);
      const help = await ask(tools, {
        feature: 'signatureHelp',
        notebook,
        cell: 'text',
        offset: source.length,
        triggerCharacter: ','
      });
      const signature = help?.signatures[help.activeSignature];
      const parameter = signature?.parameters[signature.activeParameter ?? -1];
      if (signature === undefined || parameter === undefined) {
        throw new Error('Expected the authored scale call to offer its factor parameter.');
      }
      expect(signature.activeParameter).toBe(1);
      expect(signature.label.slice(parameter.from, parameter.to)).toMatch(/\bfactor\b/);
    });

    it.each([
      {
        source: '🌒 Leading text ${cell.calc.per}',
        prefix: '🌒 Leading text ${cell.calc.',
        typed: 'per',
        label: 'period',
        accepted: '🌒 Leading text ${cell.calc.period}'
      },
      {
        source: '🌒 Leading text ${cell.calc.per',
        prefix: '🌒 Leading text ${cell.calc.',
        typed: 'per',
        label: 'period',
        accepted: '🌒 Leading text ${cell.calc.period'
      },
      {
        source: '🌒 Leading text ${}',
        prefix: '🌒 Leading text ${',
        typed: '',
        label: 'cell',
        accepted: '🌒 Leading text ${cell}'
      },
      {
        source: '🌒 Leading text ${',
        prefix: '🌒 Leading text ${',
        typed: '',
        label: 'cell',
        accepted: '🌒 Leading text ${cell'
      },
      {
        source: '🌒 Live ${(() => { const marker = "🛰"; return mar; })()}',
        prefix: '🌒 Live ${(() => { const marker = "🛰"; return ',
        typed: 'mar',
        label: 'marker',
        accepted: '🌒 Live ${(() => { const marker = "🛰"; return marker; })()}'
      }
    ])(
      'completes and resolves at the original caret in $source',
      async ({source, prefix, typed, label, accepted}) => {
        const notebook = editCell(MARKDOWN, 'text', () => source);
        const offset = prefix.length + typed.length;
        const completions = await ask(tools, {
          feature: 'complete',
          notebook,
          cell: 'text',
          offset,
          triggerCharacter: undefined
        });
        const completion = completions?.items.find(item => item.label === label);
        if (completion === undefined) {
          throw new Error(`Expected the native Markdown completion ${label}.`);
        }
        const resolved = await ask(tools, {
          feature: 'resolveCompletion',
          notebook,
          cell: 'text',
          item: completion.item
        });
        const applied = applyEdits(notebook, [
          {cell: 'text', ...completion.edit},
          ...resolved.additionalEdits.map(edit => ({cell: 'text', ...edit}))
        ]);

        expect(completions?.cellSource).toBe(source);
        expect(completions?.from).toBe(prefix.length);
        expect(completion.edit).toEqual({from: prefix.length, to: offset, insert: label});
        expect(resolved.cellSource).toBe(source);
        expect(resolved.additionalEdits).toEqual([]);
        expect(readSource('text', applied)).toBe(accepted);
      }
    );

    it('withholds an auto-import that would require inserting a module import into prose', async () => {
      const source = '🌒 Leading text ${peri}';
      const notebook = editCell(MARKDOWN, 'text', () => source);
      const completions = await ask(tools, {
        feature: 'complete',
        notebook,
        cell: 'text',
        offset: source.indexOf('peri') + 'peri'.length,
        triggerCharacter: undefined
      });

      expect(completions?.cellSource).toBe(source);
      expect(completions?.items.some(item => item.label === 'period')).toBe(false);
    });

    it('answers no TypeScript question in plain prose that resembles a cell expression', async () => {
      const source = '🧭 Plain prose mentions cell.calc.period, not a live value.';
      const notebook = editCell(MARKDOWN, 'text', () => source);
      const at = {notebook, cell: 'text', offset: source.indexOf('period') + 1};

      expect(await ask(tools, {feature: 'hover', ...at})).toBeUndefined();
      expect(await ask(tools, {feature: 'complete', ...at, triggerCharacter: undefined})).toBeUndefined();
      expect(
        await ask(tools, {feature: 'signatureHelp', ...at, triggerCharacter: undefined})
      ).toBeUndefined();
      expect(await ask(tools, {feature: 'definition', ...at})).toEqual([]);
      expect(await ask(tools, {feature: 'references', ...at})).toEqual({
        places: [],
        firstReads: [],
        unlisted: []
      });
      expect((await ask(tools, {feature: 'rename', ...at, newName: 'year'})).kind).toBe('refused');
    });
  });

  it('answers before any check, from a session it starts', async () => {
    const fresh = await loadCompileTools({fetch: createFakeFetch({})});

    const hover = await ask(fresh, {
      feature: 'hover',
      notebook: NOTEBOOK,
      cell: 'config',
      offset: offsetAfter('config', 'export function ') + 1
    });

    expect(hover?.markdown).toContain('function scale(value: number, factor: number): number');
  });

  it('Python typed exports: changes native member completions when the Python source changes', async () => {
    const fresh = await loadCompileTools({fetch: createFakeFetch({})});
    const numbers = editCell(NOTEBOOK, 'rows', () => '__all__ = ["users"]\nusers = [1.0, 2.0]\n');
    const notebook = editCell(numbers, 'use', () => "import {users} from 'cell:rows';\nusers[0]!.");
    const resolve: DependencyResolver = () => Promise.resolve({kind: 'missing'});
    await buildNotebook(fresh, notebook, resolve);
    const numeric = await ask(fresh, {
      feature: 'complete',
      notebook,
      cell: 'use',
      offset: readSource('use', notebook).length,
      triggerCharacter: '.'
    });

    expect(numeric?.items.some(item => item.label === 'toFixed')).toBe(true);
    expect(numeric?.items.some(item => item.label === 'toUpperCase')).toBe(false);

    const edited = editCell(notebook, 'rows', () => '__all__ = ["users"]\nusers = ["milo"]\n');
    await buildNotebook(fresh, edited, resolve);
    const textual = await ask(fresh, {
      feature: 'complete',
      notebook: edited,
      cell: 'use',
      offset: readSource('use', edited).length,
      triggerCharacter: '.'
    });

    expect(textual?.items.some(item => item.label === 'toUpperCase')).toBe(true);
    expect(textual?.items.some(item => item.label === 'toFixed')).toBe(false);
  });

  it('uses the latest checked Lua record types for TypeScript editor questions', async () => {
    const fresh = await loadCompileTools({fetch: createFakeFetch({})});
    const notebook = readNotebook(`---
typerion: 1
---
\`\`\`lua {#producer}
---@class Reading
---@field amount number
---@class Data
---@field nested Reading
---@type Data
local data = {nested = {amount = 3}}
return {data = data}
\`\`\`
\`\`\`ts {#use}
import {data} from 'cell:producer';
const wrong: string = data.nested.amount;
\`\`\`
`);
    const resolve: DependencyResolver = () => Promise.resolve({kind: 'missing'});
    const checked = await buildNotebook(fresh, notebook, resolve);
    expect(
      checked.problems.some(
        problem => problem.kind === 'cell' && problem.cell === 'use' && problem.severity === 'error'
      )
    ).toBe(true);

    const draft = editCell(notebook, 'use', source => `${source}\ndata.nested.amount.`);
    const numeric = await ask(fresh, {
      feature: 'complete',
      notebook: draft,
      cell: 'use',
      offset: readSource('use', draft).length,
      triggerCharacter: '.'
    });
    expect(numeric?.items.some(item => item.label === 'toFixed')).toBe(true);
    expect(numeric?.items.some(item => item.label === 'toUpperCase')).toBe(false);

    const changed = editCell(notebook, 'producer', source =>
      source.replace('amount number', 'amount string').replace('amount = 3', 'amount = "ready"')
    );
    const rechecked = await buildNotebook(fresh, changed, resolve);
    expect(
      rechecked.problems.some(
        problem => problem.kind === 'cell' && problem.cell === 'use' && problem.severity === 'error'
      )
    ).toBe(false);
    const changedDraft = editCell(changed, 'use', source => `${source}\ndata.nested.amount.`);
    const textual = await ask(fresh, {
      feature: 'complete',
      notebook: changedDraft,
      cell: 'use',
      offset: readSource('use', changedDraft).length,
      triggerCharacter: '.'
    });
    expect(textual?.items.some(item => item.label === 'toUpperCase')).toBe(true);
    expect(textual?.items.some(item => item.label === 'toFixed')).toBe(false);
  });
});

/*
 * Helpers.
 */

async function ask<Feature extends LanguageFeature>(
  tools: CompileTools,
  question: Extract<LanguageQuestion, {readonly feature: Feature}>
): Promise<LanguageAnswers[Feature]> {
  const answer = await answerLanguageQuestion(tools, question);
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
