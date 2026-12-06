import {computePublishedNotebookHash, readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {afterEach, beforeAll, describe, expect, it, vi} from 'vite-plus/test';

import {createCheckerClient} from '#/checkerClient.ts';
import type {NotebookChecker} from '#/checkerClient.ts';
import {serveNotebookChecker} from '#/checkerService.ts';
import type {CompileTools} from '#/compileTools.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import {loadCompileTools} from '#/node.ts';
import type {CheckerPort, CheckerReply, CheckerRequest, CheckerWorker} from '#/types/checker.ts';
import type {DependencyResolver} from '#/types/compile.ts';

/*
 * Types.
 */

// A worker that answers only when a test makes it, and that a test kills or stops by hand.
type SilentWorker = CheckerWorker & {
  readonly sent: readonly CheckerRequest[];
  readonly reply: (reply: CheckerReply) => void;
  readonly die: () => void;
  readonly readIsTerminated: () => boolean;
};

/*
 * Constants.
 */

const NOTEBOOK = readNotebook(`---
typerion: 1
title: 'Checked in a worker'
summary: ''
---

\`\`\`ts {#speed}
import {speedOfLight} from 'typerion:constants/physics';

export const doubled: number = speedOfLight * 2;
\`\`\`
`);

const MARKDOWN = readNotebook(`---
typerion: 1
title: 'Asked through the worker'
summary: ''
---

\`\`\`ts {#calc}
export const period = 365.25;
\`\`\`

<!-- cell text -->
🧭 A year lasts \${cell.calc.period} days.
`);

const COMPLETION_REGIONS = readNotebook(`---
typerion: 1
title: 'Completion region replacement'
summary: ''
---

\`\`\`ts {#calc}
/** Original orbital period. */
export const period = 365.25;
\`\`\`

\`\`\`ts {#mars}
/** Inserted destination period. */
export const period = 687;
\`\`\`

<!-- cell text -->
Draft.
`);

const AT = {notebook: NOTEBOOK, cell: 'speed', offset: NOTEBOOK.cells[0]?.source.indexOf('doubled') ?? 0};

/** A TypeScript cell that exports a name, and a Python cell that imports it. */
const TS_SHARED = readNotebook(`---
typerion: 1
---

\`\`\`ts {#source}
export const rows = [1, 2];
\`\`\`

\`\`\`py {#reader}
from cell.source import rows
total = len(rows)
\`\`\`
`);

/** A Python cell that shares a name, and a TypeScript cell that imports it. */
const SHARED = readNotebook(`---
typerion: 1
---

\`\`\`py {#owner}
rows = [1, 2]
__all__ = ['rows']
\`\`\`

\`\`\`ts {#use}
import {rows} from 'cell:owner';

export const count = rows.length;
\`\`\`
`);

/** A data cell, a TypeScript cell's list of rows and value, and queries that read them. */
const QUERIES = readNotebook(`---
typerion: 1
---

\`\`\`csv {#missions}
mission,target
Mariner 4,Mars
\`\`\`

\`\`\`ts {#planets}
export const distances = [{planet: 'Mars', au: 1.52}];
export const since = 1960;
\`\`\`

\`\`\`sql {#farthest columns="mission:text au:number"}
select m.mission, d.au, count(*) as n
from cell.missions m
join cell.planets.distances d on d.planet = m.target
where d.au > $cell.planets.since -- cell.planets.distances
\`\`\`

\`\`\`sql {#again columns="au:number"}
select au from cell.planets.distances
\`\`\`
`);

const SIGNAL_SOURCE =
  "import {slider} from 'typerion:input';\nexport const pick = slider({label: 'Pick', min: 0, max: 10, value: 2, step: 1});";

const HOVERED = {from: 0, to: 0, markdown: 'const doubled: number'};

const resolveConstants: DependencyResolver = () =>
  Promise.resolve({kind: 'found', source: 'export const speedOfLight = 299_792_458;\n'});

/*
 * Tests.
 */

describe('createCheckerClient', () => {
  // `let` because the compiler loads once for the suite, and each test closes its checker.
  let tools: CompileTools;
  let checker: NotebookChecker | undefined;

  beforeAll(async () => {
    tools = await loadCompileTools({fetch: createFakeFetch({})});
  });

  afterEach(() => {
    checker?.dispose();
    checker = undefined;
  });

  it("checks in the worker, and asks the page's resolver for the nodes a notebook imports", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);

    const outcome = await checker.check(NOTEBOOK);

    expect(outcome.kind === 'checked' ? outcome.result.problems : outcome).toEqual([]);
    expect(outcome).toMatchObject({checkMs: expect.any(Number)});
  });

  it.each([
    ['ts', 'export const total=42;', 'total'],
    ['py', 'total=42\n__all__ = ["total"]', 'total'],
    ['r', "#' @export\ntotal <- 42", 'total'],
    ['csv', 'value\n42', 'rows'],
    ['sql', 'SELECT 42 AS value', 'rows']
  ])(
    'auto-imports a %s cell export into Lua without a pre-existing require',
    async (language, source, name) => {
      checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
      const prefix = name.slice(0, -1);
      const notebook = readNotebook(
        `---\ntyperion: 1\n---\n\`\`\`${language} {#producer}\n${source}\n\`\`\`\n\`\`\`lua {#consumer}\nreturn {answer=${prefix}}\n\`\`\`\n`
      );
      await checker.check(notebook);
      const cell = notebook.cells.find(cell => cell.name === 'consumer')!;
      const offered = await checker.complete({
        notebook,
        cell: cell.name,
        offset: cell.source.lastIndexOf(prefix) + prefix.length
      });
      if (offered.kind !== 'answered') {
        throw new Error(`Expected Lua auto-import candidates, not ${offered.kind}.`);
      }
      const completion = offered.value?.items.find(
        item => item.label === name && item.source === 'cell.producer'
      );
      expect(completion).toBeDefined();
      const resolved = await checker.resolveCompletion({notebook, cell: cell.name}, completion!.item);
      expect(resolved).toMatchObject({
        kind: 'answered',
        value: {
          additionalEdits: [{insert: `local ${name} = require("cell.producer").${name}\n`, from: 0, to: 0}]
        }
      });
      const changed = {
        ...notebook,
        cells: notebook.cells.map(cell => (cell.name === 'producer' ? {...cell, source: ''} : cell))
      };
      const expired = await checker.resolveCompletion({notebook: changed, cell: cell.name}, completion!.item);
      expect(expired).toMatchObject({kind: 'answered', value: {additionalEdits: []}});
      const refreshed = await checker.complete({
        notebook: changed,
        cell: cell.name,
        offset: cell.source.lastIndexOf(prefix) + prefix.length
      });
      expect(
        refreshed.kind === 'answered' && refreshed.value?.items.some(item => item.source === 'cell.producer')
      ).toBe(false);
    }
  );

  it('answers SQL catalogs from current emitted exports and Python checked types', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = readNotebook(`---
typerion: 1
---

\`\`\`ts {#code}
export type Shape = {name: string};
export const view = <div />;
export const count: number = 1;
\`\`\`

\`\`\`py {#settings}
threshold: str = "low"
__all__ = ["threshold"]
\`\`\`

\`\`\`sql {#query}
select 1
\`\`\`
`);
    const result = await checker.sqlCompletionCatalog({notebook, cell: 'query'});
    expect(result.kind).toBe('answered');
    if (result.kind !== 'answered') {
      return;
    }
    expect(result.value.names.map(entry => entry.exportName)).toEqual(['view', 'count']);
    expect(result.value.values.map(entry => [entry.exportName, entry.type])).toEqual([
      ['threshold', 'string']
    ]);
    const cells = notebook.cells.map(cell =>
      cell.name === 'code' ? {...cell, source: 'export const changed: number = 2;'} : cell
    );
    const changed = await checker.sqlCompletionCatalog({notebook: {...notebook, cells}, cell: 'query'});
    expect(changed.kind === 'answered' && changed.value.names.map(entry => entry.exportName)).toEqual([
      'changed'
    ]);
  });

  it('updates a locked notebook import only when requested and then keeps the new pin', async () => {
    const specifier = 'typerion:@milo/analysis';
    const snapshot = async (expression: string) => {
      const source = `---\ntyperion: 1\n---\n\n\`\`\`ts {#result}\nexport const answer = ${expression};\n\`\`\`\n`;
      return {source, manifest: [], sha256: await computePublishedNotebookHash(source, [])};
    };
    const old = await snapshot('42');
    const updated = await snapshot("'later'");
    const newer = await snapshot('43');
    const publication = {latest: updated};
    const resolve: DependencyResolver = async (name, hash) => {
      if (name !== specifier) {
        return {kind: 'missing'};
      }
      if (hash === old.sha256) {
        return {kind: 'notebook', snapshot: old};
      }
      if (hash === updated.sha256) {
        return {kind: 'notebook', snapshot: updated};
      }
      return {kind: 'notebook', snapshot: publication.latest};
    };
    const root = readNotebook(`---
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
`);
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolve);

    const pinned = await checker.check(root);
    expect(pinned.kind).toBe('checked');
    if (pinned.kind !== 'checked') {
      throw new Error(pinned.message);
    }
    expect(pinned.result.problems).toEqual([]);
    expect(pinned.result.importPins).toEqual({[specifier]: old.sha256});

    const refreshed = await checker.check(root, {imports: 'update'});
    expect(refreshed.kind).toBe('checked');
    if (refreshed.kind !== 'checked') {
      throw new Error(refreshed.message);
    }
    expect(refreshed.result.problems).toEqual([
      expect.objectContaining({kind: 'cell', cell: 'use', code: 'ts2322', severity: 'error'})
    ]);
    expect(refreshed.result.importPins).toEqual({[specifier]: updated.sha256});
    if (refreshed.result.importPins === undefined) {
      throw new Error('Expected updated import pins.');
    }

    publication.latest = newer;
    const frozen = await checker.check({
      ...root,
      lock: {...root.lock, imports: refreshed.result.importPins}
    });
    expect(frozen.kind).toBe('checked');
    if (frozen.kind !== 'checked') {
      throw new Error(frozen.message);
    }
    expect(frozen.result.importPins).toEqual({[specifier]: updated.sha256});
    expect(frozen.result.problems).toEqual(refreshed.result.problems);
  });

  it("fails a node's import in the resolver's words when the resolver throws", async () => {
    const throwing: DependencyResolver = () => Promise.reject(new Error('The library is offline.'));
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), throwing);

    const outcome = await checker.check(NOTEBOOK);

    expect(
      outcome.kind === 'checked' ? outcome.result.problems.map(problem => problem.message) : outcome
    ).toEqual(["Couldn't load typerion:constants/physics: The library is offline."]);
  });

  it('answers a check whose compilers failed to load as crashed, and loads them again for the next', async () => {
    const loads = [() => Promise.reject(new Error('tsrs.wasm answered 503.')), () => Promise.resolve(tools)];
    checker = createCheckerClient(
      () =>
        startChannelWorker(() => (loads.shift() ?? (() => Promise.reject(new Error('Loaded too often.'))))()),
      resolveConstants
    );

    const first = await checker.check(NOTEBOOK);
    const second = await checker.check(NOTEBOOK);

    expect(first).toEqual({kind: 'crashed', message: 'tsrs.wasm answered 503.'});
    expect(second.kind).toBe('checked');
  });

  it('retries a Python overflow once in a fresh worker, isolates a second failure, and resets after editing', async () => {
    const notebook = readNotebook('---\ntyperion: 1\n---\n```python {#deep}\nvalue = 42\n```\n');
    const workers = Array.from({length: 4}, () => createSilentWorker());
    const remaining = [...workers];
    checker = createCheckerClient(() => remaining.shift()!, resolveConstants);
    const held = checker.check(notebook);
    workers[0]!.reply({
      kind: 'crashed',
      id: 0,
      pythonCell: 'deep',
      message: 'Maximum call stack size exceeded.'
    });
    expect(workers[0]!.readIsTerminated()).toBe(true);
    expect(workers[1]!.sent[0]).toMatchObject({kind: 'check', pythonRecovery: {deep: 'opaque'}});
    workers[1]!.reply({
      kind: 'crashed',
      id: 1,
      pythonCell: 'deep',
      message: 'Maximum call stack size exceeded.'
    });
    expect(workers[1]!.readIsTerminated()).toBe(true);
    expect(workers[2]!.sent[0]).toMatchObject({kind: 'check', pythonRecovery: {deep: 'unavailable'}});
    workers[2]!.reply({
      kind: 'checked',
      id: 2,
      result: {problems: [], built: undefined, lockAdditions: {}, packageFailures: []}
    });
    expect((await held).kind).toBe('checked');
    const changed = {...notebook, cells: notebook.cells.map(cell => ({...cell, source: 'value = 43'}))};
    const next = checker.check(changed);
    expect(workers[2]!.readIsTerminated()).toBe(true);
    expect(workers[3]!.sent[0]).not.toHaveProperty('pythonRecovery');
    checker.dispose();
    expect((await next).kind).toBe('unanswered');
  });

  it('keeps a newer check pending when another check exhausts Python’s stack', async () => {
    const notebook = readNotebook('---\ntyperion: 1\n---\n```python {#deep}\nvalue = 42\n```\n');
    const workers = Array.from({length: 2}, () => createSilentWorker());
    const remaining = [...workers];
    checker = createCheckerClient(() => remaining.shift()!, resolveConstants);
    const older = checker.check(notebook);
    const latest = checker.check(notebook);
    const hover = checker.hover({notebook, cell: 'deep', offset: 0});
    let wasAnswered = false;
    void latest.then(() => {
      wasAnswered = true;
    });
    workers[0]!.reply({
      kind: 'crashed',
      id: 0,
      pythonCell: 'deep',
      message: 'Maximum call stack size exceeded.'
    });
    await Promise.resolve();
    expect(wasAnswered).toBe(false);
    await expect(hover).resolves.toEqual({kind: 'cancelled'});
    for (const request of workers[1]!.sent) {
      workers[1]!.reply({
        kind: 'checked',
        id: request.id,
        result: {problems: [], built: undefined, lockAdditions: {}, packageFailures: []}
      });
    }
    expect((await latest).kind).toBe('checked');
    expect((await older).kind).toBe('checked');
  });

  it('settles a check held by a worker that died as unanswered, and starts a new worker for the next', async () => {
    const silent = createSilentWorker();
    const workers: CheckerWorker[] = [silent, startChannelWorker(() => Promise.resolve(tools))];
    checker = createCheckerClient(() => workers.shift() ?? silent, resolveConstants);

    const held = checker.check(NOTEBOOK);
    silent.die();

    expect(await held).toEqual({kind: 'unanswered', message: 'The checker stopped unexpectedly.'});
    expect((await checker.check(NOTEBOOK)).kind).toBe('checked');
  });

  it('settles a question a dead worker held at the same moment as a check as crashed, since it is no check', async () => {
    const silent = createSilentWorker();
    checker = createCheckerClient(() => silent, resolveConstants);

    const check = checker.check(NOTEBOOK);
    const hover = checker.hover(AT);
    silent.die();

    expect(await check).toEqual({kind: 'unanswered', message: 'The checker stopped unexpectedly.'});
    expect(await hover).toEqual({kind: 'crashed', message: 'The checker stopped unexpectedly.'});
  });

  it("fails a node's import when the resolver's answer can't be sent to the worker", async () => {
    const unsendable: DependencyResolver = () =>
      Promise.resolve({kind: 'found', source: 'export const speedOfLight = 1;', toString: () => ''} as never);
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), unsendable);

    const outcome = await checker.check(NOTEBOOK);

    expect(
      outcome.kind === 'checked' ? outcome.result.problems.map(problem => problem.code) : outcome
    ).toEqual(['dependency-failed']);
  });

  it('gives up on a check the worker never answers, and stops the worker', async () => {
    vi.useFakeTimers();
    try {
      const silent = createSilentWorker();
      const stuck = createCheckerClient(() => silent, resolveConstants);

      const held = stuck.check(NOTEBOOK);
      await vi.runAllTimersAsync();

      expect(await held).toEqual({
        kind: 'unanswered',
        message: 'The checker made no progress for 60 seconds.'
      });
      expect(silent.readIsTerminated()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for a slow check for as long as the worker keeps making progress', async () => {
    vi.useFakeTimers();
    try {
      const silent = createSilentWorker();
      const slow = createCheckerClient(() => silent, resolveConstants);

      const held = slow.check(NOTEBOOK);
      for (let elapsed = 0; elapsed < 600_000; elapsed += 30_000) {
        await vi.advanceTimersByTimeAsync(30_000);
        silent.reply({kind: 'progress'});
      }
      silent.reply({kind: 'crashed', id: 0, message: 'Done at last.'});

      expect(await held).toEqual({kind: 'crashed', message: 'Done at last.'});
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers a query's hover in SQL's words, with the checker's type for a TypeScript cell's rows", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    await checker.check(QUERIES);

    const table = await checker.hover(atQuery('farthest', 'distances d'));
    const data = await checker.hover(atQuery('farthest', 'missions m'));
    const column = await checker.hover(atQuery('farthest', 'mission,'));
    const value = await checker.hover(atQuery('farthest', 'since'));
    const call = await checker.hover(atQuery('farthest', 'count'));
    const comment = await checker.hover(atQuery('farthest', '-- cell.planets.distances'));

    expect(readHover(table)).toBe(
      '`cell.planets.distances`\n\nA table from TypeScript cell `planets`.\n\n```typescript\nconst distances: {\n    planet: string;\n    au: number;\n}[]\n```'
    );
    expect(readHover(data)).toBe(
      '`cell.missions`\n\nA table from data cell `missions`.\n\nColumns: `mission` text, `target` text.'
    );
    expect(readHover(column)).toBe('`mission` text, in `cell.missions`.');
    expect(readHover(value)).toBe(
      '`$cell.planets.since`\n\nA value from TypeScript cell `planets`.\n\n```typescript\nconst since: 1960\n```'
    );
    expect(readHover(call)).toContain('`count(*)` counts every row.');
    expect(readHover(comment)).toBeUndefined();
  });

  it('goes from a query to where a cell makes its table, column or shared name', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    await checker.check(QUERIES);
    const planets = QUERIES.cells.find(cell => cell.name === 'planets')?.source ?? '';

    const table = await checker.definition(atQuery('farthest', 'distances d'));
    const column = await checker.definition(atQuery('farthest', 'mission,'));

    expect(table.kind === 'answered' ? table.value : table).toEqual([
      {
        kind: 'cell',
        cell: 'planets',
        from: planets.indexOf('distances'),
        to: planets.indexOf('distances') + 9
      }
    ]);
    expect(column.kind === 'answered' ? column.value : column).toEqual([
      {kind: 'cell', cell: 'missions', from: 0, to: 'mission'.length}
    ]);
  });

  it('renames a shared table from a query in its cell and every query that reads it', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    await checker.check(QUERIES);

    const renamed = await checker.rename(atQuery('farthest', 'distances d'), 'meanDistances');
    const found = await checker.references(atQuery('again', 'distances'));

    const changes =
      renamed.kind === 'answered' && renamed.value.kind === 'renamed' ? renamed.value.changes : [];
    expect(changes.map(change => [change.cell, applyEdits(change.source, change.edits)])).toEqual([
      ['planets', "export const meanDistances = [{planet: 'Mars', au: 1.52}];\nexport const since = 1960;"],
      [
        'farthest',
        'select m.mission, d.au, count(*) as n\nfrom cell.missions m\njoin cell.planets.meanDistances d on d.planet = m.target\nwhere d.au > $cell.planets.since -- cell.planets.distances'
      ],
      ['again', 'select au from cell.planets.meanDistances']
    ]);
    expect(found.kind === 'answered' ? found.value.places.map(each => each.cell) : found).toEqual([
      'planets',
      'farthest',
      'again'
    ]);
    expect(found.kind === 'answered' ? found.value.unlisted : found).toEqual([]);
  });

  it('renames a Lua cell export from a SQL query', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = readNotebook(`---
typerion: 1
---
\`\`\`lua {#owner}
return {moons={{name="Io"}}}
\`\`\`
\`\`\`sql {#names}
select name from cell.owner.moons
\`\`\`
`);
    await checker.check(notebook);
    const query = notebook.cells.find(cell => cell.name === 'names')?.source ?? '';
    const renamed = await checker.rename(
      {notebook, cell: 'names', offset: query.indexOf('moons') + 1},
      'satellites'
    );
    const changes =
      renamed.kind === 'answered' && renamed.value.kind === 'renamed' ? renamed.value.changes : [];
    expect(changes.map(change => [change.cell, applyEdits(change.source, change.edits)])).toEqual([
      ['owner', 'return {satellites={{name="Io"}}}'],
      ['names', 'select name from cell.owner.satellites']
    ]);
  });

  it('renames a quoted Lua keyword export and its TypeScript consumer together', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = readNotebook(`---
typerion: 1
---
\`\`\`lua {#owner}
return {["end"]=3}
\`\`\`
\`\`\`ts {#consumer}
import {end} from "cell:owner";
export const result = end;
\`\`\`
`);
    await checker.check(notebook);
    const source = notebook.cells.find(cell => cell.name === 'owner')?.source ?? '';
    const renamed = await checker.rename(
      {notebook, cell: 'owner', offset: source.indexOf('end') + 1},
      'total'
    );
    const changes =
      renamed.kind === 'answered' && renamed.value.kind === 'renamed' ? renamed.value.changes : [];
    expect(changes.map(change => [change.cell, applyEdits(change.source, change.edits)])).toEqual([
      ['owner', 'return {["total"]=3}'],
      ['consumer', 'import {total} from "cell:owner";\nexport const result = total;']
    ]);
  });

  it("renames a Python cell's shared table from a query, where Python writes it and the query reads it", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = readNotebook(`---
typerion: 1
---

\`\`\`py {#owner}
moons = [{'name': 'Io'}]
__all__ = ['moons']
\`\`\`

\`\`\`sql {#names}
select name from cell.owner.moons
\`\`\`
`);
    await checker.check(notebook);
    const query = notebook.cells.find(cell => cell.name === 'names')?.source ?? '';

    const renamed = await checker.rename(
      {notebook, cell: 'names', offset: query.indexOf('moons') + 1},
      'satellites'
    );

    const changes =
      renamed.kind === 'answered' && renamed.value.kind === 'renamed' ? renamed.value.changes : [];
    expect(changes.map(change => [change.cell, applyEdits(change.source, change.edits)])).toEqual([
      ['owner', "satellites = [{'name': 'Io'}]\n__all__ = ['satellites']"],
      ['names', 'select name from cell.owner.satellites']
    ]);
  });

  it('renames an export a query reads both as a table and as a value once at each place', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = readNotebook(`---
typerion: 1
---

\`\`\`ts {#p}
export const d = [{n: 1}];
\`\`\`

\`\`\`sql {#twice}
select * from cell.p.d where n in (select unnest($cell.p.d))
\`\`\`
`);
    await checker.check(notebook);
    const owner = notebook.cells.find(cell => cell.name === 'p')?.source ?? '';

    const renamed = await checker.rename({notebook, cell: 'p', offset: owner.indexOf('d =')}, 'rows2');

    const changes =
      renamed.kind === 'answered' && renamed.value.kind === 'renamed' ? renamed.value.changes : renamed;
    expect(
      Array.isArray(changes)
        ? changes.map(change => [change.cell, change.edits.length, applyEdits(change.source, change.edits)])
        : changes
    ).toEqual([
      ['p', 1, 'export const rows2 = [{n: 1}];'],
      ['twice', 2, 'select * from cell.p.rows2 where n in (select unnest($cell.p.rows2))']
    ]);
  });

  it('renames a value from where a query reads it as a parameter, in its cell and the query', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    await checker.check(QUERIES);

    const renamed = await checker.rename(atQuery('farthest', 'since'), 'start');

    const changes =
      renamed.kind === 'answered' && renamed.value.kind === 'renamed' ? renamed.value.changes : [];
    expect(changes.map(change => [change.cell, applyEdits(change.source, change.edits)])).toEqual([
      ['planets', "export const distances = [{planet: 'Mars', au: 1.52}];\nexport const start = 1960;"],
      [
        'farthest',
        'select m.mission, d.au, count(*) as n\nfrom cell.missions m\njoin cell.planets.distances d on d.planet = m.target\nwhere d.au > $cell.planets.start -- cell.planets.distances'
      ]
    ]);
  });

  it("refuses a rename from a query of a name an R cell or another notebook defines, saying where it's from", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = readNotebook(`---
typerion: 1
---

\`\`\`r {#frames}
#' @export
moons <- data.frame(name = 'Io')
\`\`\`

\`\`\`ts {#constants}
export {speedOfLight} from 'typerion:constants/physics';
\`\`\`

\`\`\`sql {#reads}
select * from cell.frames.moons where 1 < $cell.constants.speedOfLight
\`\`\`
`);
    await checker.check(notebook);
    const query = notebook.cells.find(cell => cell.name === 'reads')?.source ?? '';
    const reasons: unknown[] = [];
    for (const word of ['moons', 'speedOfLight']) {
      const outcome = await checker.rename(
        {notebook, cell: 'reads', offset: query.indexOf(word) + 1},
        'renamed'
      );
      reasons.push(
        outcome.kind === 'answered' && outcome.value.kind === 'refused' ? outcome.value.reason : outcome
      );
    }

    expect(reasons).toEqual([
      '`moons` is named in R cell `frames`, and R names can’t be renamed, since a name in R can also be a column.',
      "It comes from `typerion:constants/physics`, which this notebook can't change."
    ]);
  });

  it('refuses a rename in a query, in one sentence, where no cell shares the name', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    await checker.check(QUERIES);

    const places = [
      atQuery('farthest', '-- cell.planets.distances'),
      atQuery('farthest', 'missions m'),
      atQuery('farthest', 'planets.distances d'),
      atQuery('farthest', 'mission,')
    ];
    const reasons: unknown[] = [];
    for (const at of places) {
      const outcome = await checker.rename(at, 'renamed');
      reasons.push(
        outcome.kind === 'answered' && outcome.value.kind === 'refused' ? outcome.value.reason : outcome
      );
    }

    expect(reasons).toEqual([
      'There’s no table or column to rename here.',
      'That’s a cell’s name. Rename the cell by its name instead.',
      'That’s a cell’s name. Rename the cell by its name instead.',
      'Rename `mission` in the header of data cell `missions`.'
    ]);
  });

  it('answers a question in the worker, from the cells and the nodes the last check found', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    await checker.check(NOTEBOOK);

    const outcome = await checker.hover({...AT, offset: AT.offset + 1});

    expect(outcome.kind === 'answered' ? outcome.value?.markdown : outcome).toContain(
      'const doubled: number'
    );
  });

  it("types a Python cell's name from another notebook after a TypeScript cell's question, as before it", async () => {
    const specifier = 'typerion:@milo/speeds';
    const published = `---\ntyperion: 1\n---\n\n\`\`\`ts {#result}\nexport const speedOfLight = 299_792_458;\n\`\`\`\n`;
    const snapshot = {
      source: published,
      manifest: [],
      sha256: await computePublishedNotebookHash(published, [])
    };
    const resolve: DependencyResolver = async name =>
      name === specifier ? {kind: 'notebook', snapshot} : {kind: 'missing'};
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolve);
    const source = 'from typerion.handle.milo.speeds import speedOfLight\nfast = speedOfLight\n';
    const notebook = withReader(
      readNotebook(
        `---\ntyperion: 1\n---\n\n\`\`\`ts {#use}\nimport {speedOfLight} from '${specifier}';\nexport const doubled = speedOfLight * 2;\n\`\`\`\n`
      ),
      'py',
      source
    );
    const reader = notebook.cells.at(-1);
    const use = notebook.cells[0];
    if (reader === undefined || use === undefined) {
      throw new Error('Expected the TypeScript and Python cells.');
    }
    const readHover = async () => {
      const outcome = await checker?.hover({
        notebook,
        cell: reader.name,
        offset: source.lastIndexOf('speedOfLight') + 1
      });
      return outcome?.kind === 'answered' ? outcome.value?.markdown : undefined;
    };
    await checker.check(notebook);
    const before = await readHover();

    await checker.hover({notebook, cell: use.name, offset: use.source.indexOf('doubled') + 1});

    expect(before).toContain('299792458');
    expect(await readHover()).toBe(before);
  });

  it("renames and finds a Python cell's shared name in the TypeScript cell that imports it too", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    await checker.check(SHARED);
    const owner = SHARED.cells.find(cell => cell.name === 'owner');
    if (owner === undefined) {
      throw new Error('Expected the Python owner.');
    }
    const at = {notebook: SHARED, cell: 'owner', offset: owner.source.indexOf('rows') + 1};

    const renamed = await checker.rename(at, 'records');
    const found = await checker.references(at);

    const changes =
      renamed.kind === 'answered' && renamed.value.kind === 'renamed' ? renamed.value.changes : [];
    expect(changes.map(change => [change.cell, applyEdits(change.source, change.edits)])).toEqual([
      ['owner', "records = [1, 2]\n__all__ = ['records']"],
      ['use', "import {records} from 'cell:owner';\n\nexport const count = records.length;"]
    ]);
    expect(found.kind === 'answered' ? found.value.places.map(each => each.cell) : []).toEqual([
      'owner',
      'use'
    ]);
  });

  it.each(['rows', 'len(rows)'])('follows a Python reader of a TypeScript export at %s', async word => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    await checker.check(TS_SHARED);
    const reader = TS_SHARED.cells[1]!;
    const offset = reader.source.indexOf(word) + (word.startsWith('len') ? 5 : 1);
    const at = {notebook: TS_SHARED, cell: reader.name, offset};
    const found = await checker.references(at);
    expect(
      found.kind === 'answered' ? found.value.places.map(place => [place.cell, place.spans.length]) : found
    ).toEqual([
      ['source', 1],
      ['reader', 2]
    ]);
    const renamed = await checker.rename(at, 'records');
    expect(
      renamed.kind === 'answered' && renamed.value.kind === 'renamed'
        ? renamed.value.changes.map(change => [change.cell, applyEdits(change.source, change.edits)])
        : renamed
    ).toEqual([
      ['source', 'export const records = [1, 2];'],
      ['reader', 'from cell.source import records\ntotal = len(records)']
    ]);
  });

  it('starts a Python reader rename at the public TypeScript export, not a nested namesake', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = readNotebook(`---\ntyperion: 1\n---\n
\`\`\`ts {#owner}
function other() { const rows = 0; return rows; }
const value = [1, 2];
export {value as rows};
\`\`\`
\`\`\`py {#reader}
from cell.owner import rows
print(rows)
\`\`\`
`);
    await checker.check(notebook);
    const outcome = await checker.rename(
      {notebook, cell: 'reader', offset: notebook.cells[1]!.source.lastIndexOf('rows') + 1},
      'records'
    );
    expect(readRenamedSources(outcome)).toEqual([
      [
        'owner',
        'function other() { const rows = 0; return rows; }\nconst value = [1, 2];\nexport {value as records};'
      ],
      ['reader', 'from cell.owner import records\nprint(records)']
    ]);
  });

  it.each(['ts', 'py'] as const)('keeps a Python import alias local for a %s owner', async language => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = readNotebook(`---\ntyperion: 1\n---\n
\`\`\`${language} {#owner}
${language === 'ts' ? 'export const rows = [1, 2];' : "rows = [1, 2]\n__all__ = ['rows']"}
\`\`\`
\`\`\`py {#reader}
from cell.owner import rows as local
print(local)
\`\`\`
`);
    await checker.check(notebook);
    const reader = notebook.cells[1]!;
    const outcome = await checker.rename(
      {notebook, cell: 'reader', offset: reader.source.lastIndexOf('local') + 1},
      'items'
    );
    expect(readRenamedSources(outcome)).toEqual([
      ['reader', 'from cell.owner import rows as items\nprint(items)']
    ]);
  });

  it.each([
    ...(['ts', 'py'] as const).flatMap(owner =>
      (['ts', 'py', 'sql', 'md'] as const).map(reader => ({
        owner,
        reader,
        kind: 'number',
        name: 'rate',
        newName: 'speed',
        ownerSource: owner === 'ts' ? 'export const rate = 3;' : "rate = 3\n__all__ = ['rate']",
        readerSource: {
          ts: "import {rate} from 'cell:owner';\nconsole.log(rate);",
          py: 'from cell.owner import rate\nprint(rate)',
          sql: 'select $cell.owner.rate as value',
          md: 'Rate ${cell.owner.rate}.'
        }[reader]
      }))
    ),
    {
      owner: 'ts',
      reader: 'py',
      kind: 'signal',
      name: 'pick',
      newName: 'level',
      ownerSource: SIGNAL_SOURCE,
      readerSource: 'from cell.owner import pick\nprint(pick)'
    },
    {
      owner: 'ts',
      reader: 'sql',
      kind: 'signal',
      name: 'pick',
      newName: 'level',
      ownerSource: SIGNAL_SOURCE,
      readerSource: 'select $cell.owner.pick as value'
    },
    {
      owner: 'ts',
      reader: 'sql',
      kind: 'table',
      name: 'rows',
      newName: 'records',
      ownerSource: 'export const rows = [{value: 3}];',
      readerSource: 'select value from cell.owner.rows'
    },
    {
      owner: 'py',
      reader: 'sql',
      kind: 'table',
      name: 'frame',
      newName: 'records',
      ownerSource: "import pandas as pd\nframe = pd.DataFrame({'value': [3]})\n__all__ = ['frame']",
      readerSource: 'select value from cell.owner.frame'
    }
  ])(
    '$kind $owner → $reader follows definitions, references and renames from both sides',
    async ({owner, reader, ownerSource, readerSource, name, newName}) => {
      checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
      const readerCell =
        reader === 'md'
          ? `<!-- cell reader -->\n${readerSource}`
          : `\`\`\`${reader} {#reader}\n${readerSource}\n\`\`\``;
      const notebook = readNotebook(
        `---\ntyperion: 1\n---\n\n\`\`\`${owner} {#owner}\n${ownerSource}\n\`\`\`\n\n${readerCell}\n`
      );
      await checker.check(notebook);
      for (const cell of notebook.cells) {
        const at = {notebook, cell: cell.name, offset: cell.source.indexOf(name) + 1};
        const definition = await checker.definition(at);
        expect(definition.kind === 'answered' ? definition.value : definition).toEqual(
          expect.arrayContaining([expect.objectContaining({cell: 'owner'})])
        );
        const references = await checker.references(at);
        expect(
          references.kind === 'answered'
            ? references.value.places.map(place => [place.cell, place.spans.length])
            : references
        ).toEqual([
          ['owner', 1],
          ['reader', reader === 'ts' || reader === 'py' ? 2 : 1]
        ]);
        const renamed = await checker.rename(at, newName);
        expect(readRenamedSources(renamed)).toEqual([
          ['owner', ownerSource.replaceAll(name, newName)],
          ['reader', readerSource.replaceAll(name, newName)]
        ]);
      }
    }
  );

  it('keeps a bare Markdown expression outside the cross-cell import namespace', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = readNotebook(
      '---\ntyperion: 1\n---\n\n```ts {#owner}\nexport const rate = 3;\n```\n\n<!-- cell text -->\nRate ${rate}.\n'
    );
    const checked = await checker.check(notebook);
    expect(checked.kind === 'checked' ? checked.result.problems : checked).toEqual([
      expect.objectContaining({kind: 'cell', cell: 'text', code: 'ts2304'})
    ]);
  });

  it.each(['ts', 'py'] as const)(
    'refuses a reader binding collision from a %s owner in either language',
    async language => {
      checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
      const notebook = readNotebook(`---\ntyperion: 1\n---\n
\`\`\`${language} {#owner}
${language === 'ts' ? 'export const rows = [{value: 1}];' : "rows = [{'value': 1}]\n__all__ = ['rows']"}
\`\`\`
\`\`\`ts {#typescript}
import {rows} from 'cell:owner';
const records = 3;
console.log(rows, records);
\`\`\`
\`\`\`py {#python}
from cell.owner import rows
records = 3
print(rows, records)
\`\`\`
\`\`\`sql {#query}
select value from cell.owner.rows
\`\`\`
<!-- cell prose -->
Rows: \${cell.owner.rows.length}.
`);
      await checker.check(notebook);
      for (const cell of notebook.cells) {
        const outcome = await checker.rename(
          {notebook, cell: cell.name, offset: cell.source.indexOf('rows') + 1},
          'records'
        );
        expect(outcome).toMatchObject({
          kind: 'answered',
          value: {kind: 'refused', reason: expect.stringMatching(/typescript.*records|records.*typescript/)}
        });
      }
      const pythonOnly = {...notebook, cells: notebook.cells.filter(cell => cell.name !== 'typescript')};
      const outcome = await checker.rename(
        {notebook: pythonOnly, cell: 'owner', offset: pythonOnly.cells[0]!.source.indexOf('rows') + 1},
        'records'
      );
      expect(outcome).toMatchObject({
        kind: 'answered',
        value: {kind: 'refused', reason: expect.stringMatching(/python.*records|records.*python/)}
      });
    }
  );

  it('renames a TypeScript export in the Python cells that import it too', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    await checker.check(TS_SHARED);
    const source = TS_SHARED.cells.find(cell => cell.name === 'source');
    if (source === undefined) {
      throw new Error('Expected the TypeScript owner.');
    }

    const renamed = await checker.rename(
      {notebook: TS_SHARED, cell: 'source', offset: source.source.indexOf('rows') + 1},
      'records'
    );

    const changes =
      renamed.kind === 'answered' && renamed.value.kind === 'renamed' ? renamed.value.changes : [];
    expect(changes.map(change => [change.cell, applyEdits(change.source, change.edits)])).toEqual([
      ['source', 'export const records = [1, 2];'],
      ['reader', 'from cell.source import records\ntotal = len(records)']
    ]);
  });

  it("renames only the import and its uses, never a reader's own local of the same name", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const local =
      'from cell.source import rows\ntotal = len(rows)\n\ndef other():\n    rows = 3\n    return rows';
    const notebook = withReader(TS_SHARED, 'py', local);
    const source = notebook.cells.find(each => each.name === 'source');

    const renamed = await checker.rename(
      {notebook, cell: 'source', offset: (source?.source.indexOf('rows') ?? 0) + 1},
      'records'
    );

    const changes =
      renamed.kind === 'answered' && renamed.value.kind === 'renamed' ? renamed.value.changes : [];
    expect(changes.map(change => [change.cell, applyEdits(change.source, change.edits)])).toContainEqual([
      'other',
      'from cell.source import records\ntotal = len(records)\n\ndef other():\n    rows = 3\n    return rows'
    ]);
  });

  it("leaves an ordinary check's problems as they were, after a rename asks with its own stub", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = withReader(
      TS_SHARED,
      'py',
      'from cell.source import rows, missing\ncount: str = len(rows)'
    );
    const before = await checker.check(notebook);
    const source = notebook.cells.find(each => each.name === 'source');

    await checker.rename(
      {notebook, cell: 'source', offset: (source?.source.indexOf('rows') ?? 0) + 1},
      'records'
    );
    const after = await checker.check(notebook);

    const problems = (outcome: typeof before) =>
      outcome.kind === 'checked' ? outcome.result.problems : outcome;
    expect(problems(before)).not.toEqual([]);
    expect(problems(after)).toEqual(problems(before));
  });

  it('renames a TypeScript export where a Python cell reads it as an attribute', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = withReader(TS_SHARED, 'py', 'import cell.source\ncount = len(cell.source.rows)');
    const source = notebook.cells.find(each => each.name === 'source');

    const renamed = await checker.rename(
      {notebook, cell: 'source', offset: (source?.source.indexOf('rows') ?? 0) + 1},
      'records'
    );

    const changes =
      renamed.kind === 'answered' && renamed.value.kind === 'renamed' ? renamed.value.changes : [];
    expect(changes.map(change => [change.cell, applyEdits(change.source, change.edits)])).toContainEqual([
      'other',
      'import cell.source\ncount = len(cell.source.records)'
    ]);
  });

  it('refuses a rename, changing no cell, where an R cell reads the name, which no checker follows', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const cases = [
      {notebook: withReader(TS_SHARED, 'r', 'count <- length(cell.source::rows)'), cell: 'source'},
      {notebook: withReader(SHARED, 'r', 'count <- length(cell.owner::rows)'), cell: 'owner'}
    ];

    for (const {notebook, cell} of cases) {
      const owner = notebook.cells.find(each => each.name === cell);
      const renamed = await checker.rename(
        {notebook, cell, offset: (owner?.source.indexOf('rows') ?? 0) + 1},
        'records'
      );
      expect(renamed).toEqual({
        kind: 'answered',
        value: {
          kind: 'refused',
          reason:
            "The R cell other reads this name in a way a rename can't follow. Change it in that cell by hand first, then rename it here.",
          unfollowed: [{cell: 'other', kind: 'r'}]
        }
      });
    }
  });

  it("names every cell a rename can't follow, SQL and R together, in the notebook's order", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const notebook = readNotebook(`---
typerion: 1
---

\`\`\`ts {#orbit}
export const rows = [{name: 'Mars'}];
\`\`\`

\`\`\`sql {#first columns="name:text"}
select * from cell.orbit
\`\`\`

\`\`\`r {#reader}
count <- length(cell.orbit::rows)
\`\`\`

\`\`\`sql {#second columns="name:text"}
select * from cell.orbit
\`\`\`
`);
    const orbit = notebook.cells.find(each => each.name === 'orbit');

    const renamed = await checker.rename(
      {notebook, cell: 'orbit', offset: (orbit?.source.indexOf('rows') ?? 0) + 1},
      'records'
    );

    expect(renamed).toEqual({
      kind: 'answered',
      value: {
        kind: 'refused',
        reason:
          "The cells first, reader and second read this name in a way a rename can't follow. Change it in those cells by hand first, then rename it here.",
        unfollowed: [
          {cell: 'first', kind: 'sql'},
          {cell: 'reader', kind: 'r'},
          {cell: 'second', kind: 'sql'}
        ]
      }
    });
  });

  it('follows a TypeScript reader of a Python name to its owner, for references and rename alike', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const withR = withReader(SHARED, 'r', 'count <- length(cell.owner::rows)');
    const use = SHARED.cells.find(each => each.name === 'use')?.source ?? '';
    const at = {cell: 'use', offset: use.lastIndexOf('rows') + 1};

    const found = await checker.references({notebook: withR, ...at});
    const renamed = await checker.rename({notebook: SHARED, ...at}, 'items');
    const refused = await checker.rename({notebook: withR, ...at}, 'items');

    expect(found.kind === 'answered' ? found.value.places.map(each => each.cell) : []).toEqual([
      'owner',
      'use'
    ]);
    expect(found.kind === 'answered' ? found.value.firstReads.map(each => each.cell) : []).toEqual(['other']);
    expect(
      renamed.kind === 'answered' && renamed.value.kind === 'renamed'
        ? renamed.value.changes.map(change => applyEdits(change.source, change.edits))
        : []
    ).toEqual([
      "items = [1, 2]\n__all__ = ['items']",
      "import {items} from 'cell:owner';\n\nexport const count = items.length;"
    ]);
    expect(refused).toMatchObject({
      kind: 'answered',
      value: {kind: 'refused', unfollowed: [{cell: 'other', kind: 'r'}]}
    });
  });

  it('lets the rename through once the R cell reads the new name, as its refusal tells the author to', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const changed = withReader(SHARED, 'r', 'count <- length(cell.owner::items)');
    const use = SHARED.cells.find(each => each.name === 'use')?.source ?? '';

    const renamed = await checker.rename(
      {notebook: changed, cell: 'use', offset: use.lastIndexOf('rows') + 1},
      'items'
    );

    expect(renamed).toMatchObject({kind: 'answered', value: {kind: 'renamed'}});
  });

  it("lists a name's verified places, and the R cell that reads it once, at its first read, from either language", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const cases = [
      {
        notebook: withReader(TS_SHARED, 'r', 'count <- length(cell.source::rows)'),
        cell: 'source',
        reader: 'reader'
      },
      {notebook: withReader(SHARED, 'r', 'count <- length(cell.owner::rows)'), cell: 'owner', reader: 'use'}
    ];

    for (const {notebook, cell, reader} of cases) {
      const owner = notebook.cells.find(each => each.name === cell);
      const found = await checker.references({
        notebook,
        cell,
        offset: (owner?.source.indexOf('rows') ?? 0) + 1
      });

      expect(found.kind === 'answered' ? found.value.places.map(each => each.cell) : []).toEqual([
        cell,
        reader
      ]);
      const other = notebook.cells.find(each => each.name === 'other')?.source ?? '';
      const read = other.indexOf('cell.');
      expect(found.kind === 'answered' ? found.value.firstReads : []).toEqual([
        {cell: 'other', source: other, spans: [{from: read, to: other.indexOf(')')}]}
      ]);
      expect(found.kind === 'answered' ? found.value.unlisted : []).toEqual([]);
    }
  });

  it('answers a Markdown definition through the real worker service and native compiler', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const text = MARKDOWN.cells.find(cell => cell.name === 'text');
    const calc = MARKDOWN.cells.find(cell => cell.name === 'calc');
    if (text === undefined || calc === undefined) {
      throw new Error('Expected the authored text and calculation cells.');
    }
    const from = calc.source.indexOf('period');

    const outcome = await checker.definition({
      notebook: MARKDOWN,
      cell: text.name,
      offset: text.source.indexOf('period') + 1
    });

    expect(outcome).toEqual({
      kind: 'answered',
      value: [{kind: 'cell', cell: calc.name, from, to: from + 'period'.length}]
    });
  });

  it("answers an R cell's definition from its source, through the real worker service", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const source = 'total <- 3\nlabel <- paste(total)';
    const notebook = withReader(NOTEBOOK, 'r', source);
    const reader = notebook.cells.at(-1);
    if (reader === undefined) {
      throw new Error('Expected the R reader cell.');
    }

    const outcome = await checker.definition({
      notebook,
      cell: reader.name,
      offset: source.lastIndexOf('total') + 1
    });

    expect(outcome).toEqual({
      kind: 'answered',
      value: [{kind: 'cell', cell: reader.name, from: 0, to: 'total'.length}]
    });
  });

  it('resolves a real Markdown completion after its native item crosses the worker channel', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const source = '🧭 A year lasts ${cell.calc.per';
    const notebook = {
      ...MARKDOWN,
      cells: MARKDOWN.cells.map(cell => (cell.name === 'text' ? {...cell, source} : cell))
    };
    const offered = await checker.complete({notebook, cell: 'text', offset: source.length});
    if (offered.kind !== 'answered') {
      throw new Error(`Expected a native Markdown completion, not ${offered.kind}.`);
    }
    const completion = offered.value?.items.find(item => item.label === 'period');
    if (completion === undefined) {
      throw new Error('Expected the native period completion.');
    }

    const resolved = await checker.resolveCompletion({notebook, cell: 'text'}, completion.item);

    expect(offered.value?.cellSource).toBe(source);
    expect(completion.edit).toEqual({
      from: source.length - 'per'.length,
      to: source.length,
      insert: 'period'
    });
    expect(resolved).toMatchObject({
      kind: 'answered',
      value: {cellSource: source, additionalEdits: []}
    });
  });

  it('review ownership refuses an old native completion after a same-length region is inserted', async () => {
    const client = createCheckerClient(
      () => startChannelWorker(() => Promise.resolve(tools)),
      resolveConstants
    );
    checker = client;
    const prefix = '🧭 Live ${cell.mars.period} then ';
    const originalFragment = '${cell.calc.pe';
    const source = prefix + originalFragment;
    const notebook = {
      ...COMPLETION_REGIONS,
      cells: COMPLETION_REGIONS.cells.map(cell => (cell.name === 'text' ? {...cell, source} : cell))
    };
    const original = await readPeriodCompletion(client, notebook, source.length);
    expect(
      await client.resolveCompletion({notebook, cell: 'text'}, structuredClone(original.item))
    ).toMatchObject({
      kind: 'answered',
      value: {documentation: expect.stringContaining('Original orbital period.')}
    });

    const insertedFragment = '${cell.mars.pe\n`opaque boundary` then ';
    const shiftedSource = prefix + insertedFragment + originalFragment;
    const shifted = {
      ...notebook,
      cells: notebook.cells.map(cell => (cell.name === 'text' ? {...cell, source: shiftedSource} : cell))
    };
    const inserted = await readPeriodCompletion(client, shifted, prefix.length + '${cell.mars.pe'.length);
    expect(
      await client.resolveCompletion({notebook: shifted, cell: 'text'}, structuredClone(inserted.item))
    ).toMatchObject({
      kind: 'answered',
      value: {documentation: expect.stringContaining('Inserted destination period.')}
    });

    const stale = await client.resolveCompletion(
      {notebook: shifted, cell: 'text'},
      structuredClone(original.item)
    );
    if (stale.kind === 'answered') {
      expect(stale.value.documentation).not.toEqual(expect.stringContaining('Inserted destination period.'));
    }
    expect(stale.kind).not.toBe('answered');

    const current = await readPeriodCompletion(client, shifted, shiftedSource.length);
    expect(
      await client.resolveCompletion({notebook: shifted, cell: 'text'}, structuredClone(current.item))
    ).toMatchObject({
      kind: 'answered',
      value: {documentation: expect.stringContaining('Original orbital period.')}
    });
  });

  describe('native Python consumers', () => {
    it('answers local Python hover and completion at authored UTF-16 offsets without __all__', async () => {
      checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
      const source = 'prefix = "🧭"; café_value = "Lisbon"\r\ncafé_value\r\ncafé_';
      const parsed = readNotebook(`---
typerion: 1
title: 'Local Python queries'
summary: ''
---

\`\`\`py {#private}
${source}
\`\`\`
`);
      const notebook = {
        ...parsed,
        cells: parsed.cells.map(cell => (cell.name === 'private' ? {...cell, source} : cell))
      };
      const cell = notebook.cells.find(candidate => candidate.name === 'private');
      if (cell === undefined) {
        throw new Error('Expected the authored private Python cell.');
      }
      const from = cell.source.lastIndexOf('café_value');
      const hovered = await checker.hover({notebook, cell: cell.name, offset: from + 1});

      expect(hovered).toMatchObject({
        kind: 'answered',
        value: {from, to: from + 'café_value'.length, markdown: expect.stringContaining('Lisbon')}
      });

      const offset = cell.source.lastIndexOf('café_') + 'café_'.length;
      const offered = await checker.complete({notebook, cell: cell.name, offset});
      if (offered.kind !== 'answered') {
        throw new Error(`Expected native Python completions, not ${offered.kind}.`);
      }
      const completion = offered.value?.items.find(item => item.label === 'café_value');
      expect(offered.value?.cellSource).toBe(cell.source);
      expect(offered.value?.from).toBe(offset - 'café_'.length);
      expect(completion?.edit).toEqual({
        from: offset - 'café_'.length,
        to: offset,
        insert: 'café_value'
      });
    });

    it('resolves authored Python function documentation after native completion crosses the worker channel', async () => {
      checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
      const notebook = readNotebook(`---
typerion: 1
title: 'Python completion documentation'
summary: ''
---

\`\`\`py {#private}
def _rectangle_area(width: float, height: float) -> float:
    """Compute the private rectangle area."""
    return width * height

_rectangle_ar
\`\`\`
`);
      const cell = notebook.cells.find(candidate => candidate.name === 'private');
      if (cell === undefined) {
        throw new Error('Expected the authored private Python cell.');
      }
      const offset = cell.source.lastIndexOf('_rectangle_ar') + '_rectangle_ar'.length;
      const offered = await checker.complete({notebook, cell: cell.name, offset});
      if (offered.kind !== 'answered') {
        throw new Error(`Expected native Python completions, not ${offered.kind}.`);
      }
      const completion = offered.value?.items.find(item => item.label === '_rectangle_area');
      if (completion === undefined) {
        throw new Error('Expected the private _rectangle_area completion.');
      }

      const resolved = await checker.resolveCompletion(
        {notebook, cell: cell.name},
        structuredClone(completion.item)
      );

      expect(completion.edit).toEqual({
        from: offset - '_rectangle_ar'.length,
        to: offset,
        insert: '_rectangle_area'
      });
      expect(resolved).toMatchObject({
        kind: 'answered',
        value: {
          cellSource: cell.source,
          documentation: expect.stringContaining('Compute the private rectangle area.'),
          additionalEdits: []
        }
      });
    });

    it('marks the real second parameter in native Python signature help', async () => {
      checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
      const notebook = readNotebook(`---
typerion: 1
title: 'Python signature parameters'
summary: ''
---

\`\`\`py {#private}
def _rectangle_area(width: float, height: float) -> float:
    """Compute the private rectangle area."""
    return width * height

_rectangle_area(2,
\`\`\`
`);
      const cell = notebook.cells.find(candidate => candidate.name === 'private');
      if (cell === undefined) {
        throw new Error('Expected the authored private Python cell.');
      }
      const outcome = await checker.signatureHelp(
        {notebook, cell: cell.name, offset: cell.source.lastIndexOf(',') + 1},
        {triggerCharacter: ','}
      );
      if (outcome.kind !== 'answered' || outcome.value === undefined) {
        throw new Error('Expected native Python signature help.');
      }
      const signature = outcome.value.signatures[outcome.value.activeSignature];
      if (signature === undefined) {
        throw new Error('Expected the active native Python signature.');
      }

      expect(signature.activeParameter).toBe(1);
      expect(signature.parameters.map(span => signature.label.slice(span.from, span.to))).toEqual([
        'width: float',
        'height: float'
      ]);
      expect(signature.documentation).toContain('Compute the private rectangle area.');
    });

    it('checks canonical Python missing members with __all__ guidance, then ordinary type errors', async () => {
      checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
      const notebook = readNotebook(`---
typerion: 1
title: 'Python sharing diagnostics'
summary: ''
---

\`\`\`py {#weather-values}
station_name = "Lisbon"
__all__ = []
\`\`\`

\`\`\`py {#consumer}
from cell.weather_values import station_name
number: int = "not an integer"
\`\`\`
`);

      const missing = await checker.check(notebook);
      if (missing.kind !== 'checked') {
        throw new Error(`Expected a checked Python notebook, not ${missing.kind}.`);
      }
      expect(missing.result.problems).toHaveLength(2);
      expect(missing.result.problems[1]).toMatchObject({
        kind: 'cell',
        cell: 'consumer',
        severity: 'error',
        message: expect.stringContaining('(invalid-assignment)')
      });
      expect(missing.result.problems[0]).toMatchObject({
        kind: 'cell',
        cell: 'consumer',
        severity: 'error',
        range: {
          line: 1,
          column: 'from cell.weather_values import '.length + 1,
          endLine: 1,
          endColumn: 'from cell.weather_values import station_name'.length + 1
        },
        message: expect.stringContaining('__all__')
      });
      expect(missing.result.problems[0]?.message).toContain('weather-values');
      expect(missing.result.problems[0]?.message).toContain('station_name');

      const shared = {
        ...notebook,
        cells: notebook.cells.map(cell =>
          cell.name === 'weather-values'
            ? {...cell, source: 'station_name = "Lisbon"\n__all__ = ["station_name"]\n'}
            : cell
        )
      };
      const repaired = await checker.check(shared);

      const repairedProblems = repaired.kind === 'checked' ? repaired.result.problems : repaired;
      expect(repairedProblems).toEqual([
        expect.objectContaining({message: expect.stringContaining('(invalid-assignment)')})
      ]);
    });

    it('rejects native Python auto-import metadata expired by an interleaved check', async () => {
      checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
      const parsed = readNotebook('---\ntyperion: 1\n---\n\n```py {#private}\nPa\n```\n');
      const notebook = {...parsed, cells: parsed.cells.map(cell => ({...cell, source: 'Pa'}))};
      const offered = await checker.complete({notebook, cell: 'private', offset: 2});
      if (offered.kind !== 'answered') {
        throw new Error(`Expected native Python completions, not ${offered.kind}.`);
      }
      const path = offered.value?.items.find(item => item.label === 'Path' && item.source === 'pathlib');
      if (path === undefined) {
        throw new Error('Expected the genuine pathlib.Path auto-import.');
      }
      const original = await checker.resolveCompletion({notebook, cell: 'private'}, path.item);
      expect(original).toMatchObject({
        kind: 'answered',
        value: {additionalEdits: [expect.objectContaining({insert: expect.stringContaining('pathlib')})]}
      });
      const other = readNotebook(
        '---\ntyperion: 1\n---\n\n```py {#other}\nvalue = 1\n__all__ = ["value"]\n```\n'
      );
      const checked = await checker.check(other);
      expect(checked.kind === 'checked' ? checked.result.problems : checked).toEqual([]);

      const expired = await checker.resolveCompletion(
        {notebook, cell: 'private'},
        structuredClone(path.item)
      );

      expect(expired.kind, JSON.stringify(expired)).not.toBe('answered');
    });
  });

  it('sends the worker one question per feature at a time, cancelling each one a newer one replaces', async () => {
    const silent = createSilentWorker();
    checker = createCheckerClient(() => silent, resolveConstants);

    const asking = checker;
    const hovers = Array.from({length: 10}, (_, index) => asking.hover({...AT, offset: index}));
    const signatureHelp = asking.signatureHelp(AT);
    const [first, second] = silent.sent.map(request => (request.kind === 'ask' ? request.id : -1));
    silent.reply({kind: 'answered', id: first ?? -1, answer: {feature: 'hover', value: HOVERED}});
    const [, , last] = silent.sent;

    expect(await Promise.all(hovers.slice(0, -1))).toEqual(
      Array.from({length: 9}, () => ({kind: 'cancelled'}))
    );
    expect(silent.sent).toHaveLength(3);
    expect(second).toBeDefined();
    expect(last).toMatchObject({kind: 'ask', question: {feature: 'hover', offset: 9}});
    silent.reply({
      kind: 'answered',
      id: last?.kind === 'ask' ? last.id : -1,
      answer: {feature: 'hover', value: HOVERED}
    });
    silent.reply({kind: 'answered', id: second ?? -1, answer: {feature: 'signatureHelp', value: undefined}});
    expect(await hovers.at(-1)).toEqual({kind: 'answered', value: HOVERED});
    expect(await signatureHelp).toEqual({kind: 'answered', value: undefined});
  });

  it.each(['navigation', 'hover'] as const)(
    'a %s definition and the other purpose both keep their answers',
    async purpose => {
      const silent = createSilentWorker();
      checker = createCheckerClient(() => silent, resolveConstants);
      const targets = [{kind: 'cell', cell: 'speed', from: 0, to: 5}] as const;
      const first = checker.definition(AT, {purpose});
      const second = checker.definition(AT, {purpose: purpose === 'hover' ? 'navigation' : 'hover'});

      for (const request of silent.sent) {
        if (request.kind === 'ask') {
          silent.reply({kind: 'answered', id: request.id, answer: {feature: 'definition', value: targets}});
        }
      }

      expect(await Promise.all([first, second])).toEqual([
        {kind: 'answered', value: targets},
        {kind: 'answered', value: targets}
      ]);
    }
  );

  it.each(['navigation', 'hover'] as const)(
    'a newer %s definition replaces only its own purpose',
    async purpose => {
      const silent = createSilentWorker();
      checker = createCheckerClient(() => silent, resolveConstants);
      const replaced = checker.definition(AT, {purpose});
      const independent = checker.definition(AT, {purpose: purpose === 'hover' ? 'navigation' : 'hover'});
      const latest = checker.definition({...AT, offset: AT.offset + 1}, {purpose});
      const targets = [{kind: 'cell', cell: 'speed', from: 0, to: 5}] as const;

      for (const request of silent.sent) {
        if (request.kind === 'ask') {
          silent.reply({kind: 'answered', id: request.id, answer: {feature: 'definition', value: targets}});
        }
      }

      expect(await replaced).toEqual({kind: 'cancelled'});
      expect(await independent).toEqual({kind: 'answered', value: targets});
      expect(await latest).toEqual({kind: 'answered', value: targets});
    }
  );

  it("cancels a question when the caller's signal aborts, and drops the worker's late answer", async () => {
    const silent = createSilentWorker();
    checker = createCheckerClient(() => silent, resolveConstants);
    const controller = new AbortController();

    const held = checker.hover(AT, {signal: controller.signal});
    controller.abort();
    const [asked] = silent.sent;
    silent.reply({
      kind: 'answered',
      id: asked?.kind === 'ask' ? asked.id : -1,
      answer: {feature: 'hover', value: HOVERED}
    });

    expect(await held).toEqual({kind: 'cancelled'});
  });

  it('settles the questions a dead worker held or had waiting, and sends none of them to the next worker', async () => {
    const silent = createSilentWorker();
    const startWorker = vi.fn(() => silent);
    checker = createCheckerClient(startWorker, resolveConstants);

    const hover = checker.hover(AT);
    const replaced = checker.complete(AT);
    const waiting = checker.complete({...AT, offset: 1});
    silent.die();

    const crashed = {kind: 'crashed', message: 'The checker stopped unexpectedly.'};
    expect(await hover).toEqual(crashed);
    expect(await replaced).toEqual({kind: 'cancelled'});
    expect(await waiting).toEqual(crashed);
    expect(startWorker).toHaveBeenCalledTimes(1);
  });

  it('rejects a question about a missing cell', async () => {
    checker = createCheckerClient(createSilentWorker, resolveConstants);

    await expect(checker.hover({...AT, cell: 'missing'})).rejects.toThrow();
  });

  it('settles a waiting check as unanswered when it stops, and stops its worker', async () => {
    const silent = createSilentWorker();
    const stopped = createCheckerClient(() => silent, resolveConstants);

    const held = stopped.check(NOTEBOOK);
    stopped.dispose();

    expect(await held).toEqual({kind: 'unanswered', message: 'The checker was stopped.'});
    expect(silent.readIsTerminated()).toBe(true);
  });
});

/*
 * Helpers.
 */

function readNotebook(text: string): Notebook {
  const read = readNotebookFile(text);
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0].code}.`);
  }
  return read.notebook;
}

/** @sideEffect Requests a native completion through the worker channel. */
async function readPeriodCompletion(client: NotebookChecker, notebook: Notebook, offset: number) {
  const offered = await client.complete({notebook, cell: 'text', offset});
  if (offered.kind !== 'answered') {
    throw new Error(`Expected a native period completion, not ${offered.kind}.`);
  }
  const completion = offered.value?.items.find(item => item.label === 'period');
  if (completion === undefined) {
    throw new Error('Expected the native period completion.');
  }
  return completion;
}

/** `notebook` with one more cell, `other`, in `language`, that reads another cell's name. */
function withReader(notebook: Notebook, language: 'py' | 'r', source: string): Notebook {
  const [other] = readNotebook(
    `---\ntyperion: 1\n---\n\n\`\`\`${language} {#other}\n${source}\n\`\`\`\n`
  ).cells;
  if (other === undefined) {
    throw new Error('Expected the reading cell.');
  }
  return {...notebook, cells: [...notebook.cells, other]};
}

/** A question at the start of `text` in the query of `cellName`, plus one, inside its first word. */
function atQuery(cellName: string, text: string) {
  const source = QUERIES.cells.find(cell => cell.name === cellName)?.source ?? '';
  const at = source.indexOf(text);
  if (at < 0) {
    throw new Error(`Expected \`${text}\` in ${cellName}.`);
  }
  return {notebook: QUERIES, cell: cellName, offset: at + 1};
}

function readHover(outcome: Awaited<ReturnType<NotebookChecker['hover']>>): string | undefined {
  return outcome.kind === 'answered' ? outcome.value?.markdown : outcome.kind;
}

/** `source` with `edits` applied, so a test reads the result rather than offsets. */
function applyEdits(source: string, edits: readonly {from: number; to: number; insert: string}[]): string {
  return edits
    .toReversed()
    .reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
}

/** The real service behind a `MessageChannel`, which clones messages as a worker's channel does. */
function startChannelWorker(loadTools: () => Promise<CompileTools>): CheckerWorker {
  const {port1, port2} = new MessageChannel();
  serveNotebookChecker(port2 as unknown as CheckerPort, loadTools);
  port1.start();
  port2.start();
  return {
    postMessage: request => {
      port1.postMessage(request);
    },
    addEventListener: (type: string, listener: (event: never) => void) => {
      port1.addEventListener(type, listener as () => void);
    },
    terminate: () => {
      port1.close();
    }
  };
}

function createSilentWorker(): SilentWorker {
  const events = new EventTarget();
  // `let` for the one switch `terminate` flips.
  let isTerminated = false;
  const sent: CheckerRequest[] = [];
  return {
    sent,
    postMessage: request => {
      sent.push(request);
    },
    addEventListener: (type: string, listener: (event: never) => void) => {
      events.addEventListener(type, listener as () => void);
    },
    terminate: () => {
      isTerminated = true;
    },
    reply: reply => {
      events.dispatchEvent(new MessageEvent('message', {data: reply}));
    },
    die: () => {
      events.dispatchEvent(new Event('error'));
    },
    readIsTerminated: () => isTerminated
  };
}

function readRenamedSources(outcome: Awaited<ReturnType<NotebookChecker['rename']>>) {
  if (outcome.kind !== 'answered' || outcome.value.kind !== 'renamed') {
    return outcome;
  }
  return outcome.value.changes.map(change => [change.cell, applyEdits(change.source, change.edits)]);
}
