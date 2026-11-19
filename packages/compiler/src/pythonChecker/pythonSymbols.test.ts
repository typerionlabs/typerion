import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import type {Cell, Notebook} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {loadPythonChecker} from '#/pythonChecker/pythonChecker.ts';
import type {LanguageAnswer} from '#/types/checker.ts';
import type {CellRenameChange} from '#/types/language.ts';
import type {PythonChecker} from '#/types/python.ts';

/*
 * Constants.
 */

const FIELDS = {read: undefined, classes: [], attributes: [], shell: undefined} as const;

const OWNER = "rows = [1, 2]\nprint(rows)\n__all__ = ['rows']\n";

const READER = 'from cell.owner import rows\ntotal = len(rows)\n';

const ATTRIBUTE = 'import cell.owner\ncount = len(cell.owner.rows)\n';

/*
 * Tests.
 */

describe("a Python cell's rename", () => {
  it("renames a shared name in every cell that names it, and in its owner's `__all__`, from any of them", async () => {
    const checker = await readChecker();
    const notebook = notebookOf([cell('owner', OWNER), cell('reader', READER), cell('attribute', ATTRIBUTE)]);
    const expected = [
      {cell: 'owner', source: "records = [1, 2]\nprint(records)\n__all__ = ['records']\n"},
      {cell: 'reader', source: 'from cell.owner import records\ntotal = len(records)\n'},
      {cell: 'attribute', source: 'import cell.owner\ncount = len(cell.owner.records)\n'}
    ];

    // A use of the name in each cell, never the owner's `__all__` string, which names no symbol.
    const uses = [
      ['owner', OWNER.indexOf('print(rows') + 'print('.length + 1],
      ['reader', READER.lastIndexOf('rows') + 1],
      ['attribute', ATTRIBUTE.lastIndexOf('rows') + 1]
    ] as const;
    for (const [name, offset] of uses) {
      expect(applyChanges(rename(checker, notebook, name, offset, 'records'))).toEqual(expected);
      expect(checker.askSymbol(renameQuestion(notebook, name, offset, 'records')).shared).toEqual({
        cell: 'owner',
        name: 'rows'
      });
    }
  });

  it("renames a cell's own name only where that cell names it", async () => {
    const checker = await readChecker();
    const source = 'def area(width):\n    return width * 2\n';
    const notebook = notebookOf([cell('local', source), cell('owner', OWNER)]);

    const answer = rename(checker, notebook, 'local', source.indexOf('width') + 1, 'size');

    expect(applyChanges(answer)).toEqual([{cell: 'local', source: 'def area(size):\n    return size * 2\n'}]);
  });

  it("says why it renames nothing: no symbol, a cell, the language, or an `__all__` it can't follow", async () => {
    const checker = await readChecker();
    const crowded = "rows = [1]\n__all__ = ['rows'] + ['more']\n";
    const notebook = notebookOf([cell('owner', crowded), cell('reader', READER)]);

    expect(refusalOf(rename(checker, notebook, 'reader', READER.indexOf('from') + 1, 'x'))).toBe(
      'There’s no symbol to rename here.'
    );
    expect(refusalOf(rename(checker, notebook, 'reader', READER.indexOf('owner') + 1, 'x'))).toBe(
      'That’s a cell’s name. Rename the cell by its name instead.'
    );
    expect(refusalOf(rename(checker, notebook, 'reader', READER.indexOf('len') + 1, 'x'))).toBe(
      "It's declared outside this notebook, so it can't be renamed here."
    );
    expect(refusalOf(rename(checker, notebook, 'reader', READER.lastIndexOf('rows') + 1, 'records'))).toBe(
      "The Python cell `owner` lists this name in a way a rename can't follow. Change the name in its `__all__` and here by hand."
    );
    expect(refusalOf(rename(checker, notebook, 'reader', READER.lastIndexOf('rows') + 1, 'lambda'))).toBe(
      '`lambda` is a reserved word in Python or TypeScript.'
    );
  });
});

describe("a Python cell's references and definitions", () => {
  it("finds a shared name in each cell that names it, in the notebook's order", async () => {
    const checker = await readChecker();
    const notebook = notebookOf([cell('owner', OWNER), cell('reader', READER), cell('attribute', ATTRIBUTE)]);

    const answer = checker.ask({
      feature: 'references',
      notebook,
      cell: 'reader',
      offset: READER.lastIndexOf('rows') + 1
    });

    expect(
      answer.feature === 'references' ? answer.value.places.map(each => [each.cell, each.spans.length]) : []
    ).toEqual([
      ['owner', 2],
      ['reader', 2],
      ['attribute', 1]
    ]);
  });

  it("goes from a reader to the name another cell shares, and from a use to the cell's own definition", async () => {
    const checker = await readChecker();
    const source = 'width = 3\narea = width * 2\n';
    const notebook = notebookOf([cell('owner', OWNER), cell('reader', READER), cell('local', source)]);

    const shared = checker.ask({
      feature: 'definition',
      notebook,
      cell: 'reader',
      offset: READER.lastIndexOf('rows') + 1
    });
    const own = checker.ask({
      feature: 'definition',
      notebook,
      cell: 'local',
      offset: source.lastIndexOf('width') + 1
    });

    expect(shared.feature === 'definition' ? shared.value : []).toContainEqual(
      expect.objectContaining({cell: 'owner'})
    );
    expect(own.feature === 'definition' ? own.value : []).toEqual([
      {kind: 'cell', cell: 'local', from: 0, to: 5}
    ]);
  });

  it('goes from a reader to the cell in another language that shares the name, typed or not yet', async () => {
    const checker = await readChecker();
    const source = 'from cell.by_year import rows\ncount = len(rows)\n';
    const query: Cell = {
      ...FIELDS,
      name: 'by-year',
      source: 'select 1 as year',
      language: 'sql',
      columns: undefined
    };
    const notebook = notebookOf([query, cell('reader', source)]);
    const typed = new Map([['cell.by_year', {stub: 'rows: list[float]\n', code: []}]]);
    const ask = (offset: number, stubs: typeof typed) =>
      checker.ask({feature: 'definition', notebook, cell: 'reader', offset}, new Map(), new Map(), stubs)
        .value;
    const expected = [{kind: 'export', cell: 'by-year', name: 'rows'}];

    for (const offset of [source.indexOf('rows') + 1, source.lastIndexOf('rows') + 1]) {
      expect(ask(offset, typed)).toEqual(expected);
      expect(ask(offset, new Map())).toEqual(expected);
    }
  });
});

describe("a Python cell's definitions in another notebook", () => {
  it('goes to the notebook that shares a name, whether its exports cell is Python or TypeScript', async () => {
    const checker = await readChecker();
    const source =
      'from typerion.examples.zones import warm_distance_au\nfrom typerion.examples.stars import brightest\n' +
      'au = warm_distance_au(1.0)\nname = brightest\n';
    const notebook = notebookOf([cell('reader', source)]);
    const notebookSources = new Map([
      [
        'typerion.examples.zones',
        "def warm_distance_au(luminosity: float) -> float:\n    return luminosity\n__all__ = ['warm_distance_au']\n"
      ]
    ]);
    const typeScriptStubs = new Map([['typerion.examples.stars', {stub: 'brightest: str\n', code: []}]]);
    const ask = (name: string) =>
      checker.ask(
        {feature: 'definition', notebook, cell: 'reader', offset: source.lastIndexOf(name) + 1},
        new Map(),
        notebookSources,
        typeScriptStubs
      );

    expect(ask('warm_distance_au').value).toEqual([
      {kind: 'node', specifier: 'typerion:examples/zones', name: 'warm_distance_au'}
    ]);
    expect(ask('brightest').value).toEqual([
      {kind: 'node', specifier: 'typerion:examples/stars', name: 'brightest'}
    ]);
  });

  it("goes to the notebook a name is imported from when that notebook's types haven't reached Python", async () => {
    const checker = await readChecker();
    const source = 'from typerion.examples.zones import warm_distance_au\nau = warm_distance_au(1.0)\n';
    const notebook = notebookOf([cell('reader', source)]);

    const answer = checker.ask({
      feature: 'definition',
      notebook,
      cell: 'reader',
      offset: source.lastIndexOf('warm_distance_au') + 1
    });

    expect(answer.value).toEqual([
      {kind: 'node', specifier: 'typerion:examples/zones', name: 'warm_distance_au'}
    ]);
  });
});

/*
 * Helpers.
 */

async function readChecker(): Promise<PythonChecker> {
  return loadPythonChecker(await readFile(new URL('../vendor/ty/ty.wasm', import.meta.url)));
}

function cell(name: string, source: string): Cell {
  return {...FIELDS, name, source, language: 'py'};
}

function notebookOf(cells: readonly Cell[]): Notebook {
  const read = readNotebookFile('---\ntyperion: 1\n---\n');
  if (read.notebook === undefined) {
    throw new Error('Expected an empty notebook.');
  }
  return {...read.notebook, cells};
}

function renameQuestion(notebook: Notebook, name: string, offset: number, newName: string) {
  return {feature: 'rename', notebook, cell: name, offset, newName} as const;
}

/** @sideEffect Queries real native references. */
function rename(checker: PythonChecker, notebook: Notebook, name: string, offset: number, newName: string) {
  return checker.ask(renameQuestion(notebook, name, offset, newName));
}

function refusalOf(answer: LanguageAnswer): string | undefined {
  return answer.feature === 'rename' && answer.value.kind === 'refused' ? answer.value.reason : undefined;
}

/** Each changed cell's source with its edits applied, so a test reads the result, not the offsets. */
function applyChanges(answer: LanguageAnswer): readonly {cell: string; source: string}[] {
  if (answer.feature !== 'rename' || answer.value.kind !== 'renamed') {
    throw new Error(`Expected a rename, got ${JSON.stringify(answer.value)}.`);
  }
  return answer.value.changes.map((change: CellRenameChange) => ({
    cell: change.cell,
    source: change.edits
      .toReversed()
      .reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), change.source)
  }));
}
