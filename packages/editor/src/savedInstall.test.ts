import type {Cell, CellLanguage, Notebook} from '@typerionlabs/format';
import {expect, onTestFinished, test, vi} from 'vitest';

import type {NotebookAuthoring} from '#/cellAuthoring.ts';
import {createChangeMarker} from '#/changeMarks.ts';
import {createEditorRegistry} from '#/editorRegistry.ts';
import {readLastCellLanguage} from '#/newNotebook.ts';
import {createSavedInstall} from '#/savedInstall.ts';
import {cellSourceInstalled} from '#/state/cells.ts';
import {cellFieldsChanged, cellReadPartsChanged, packageLockUpdated, titleChanged} from '#/state/notebook.ts';
import type {CellRow} from '#/state/notebook.ts';

/*
 * Constants.
 */

const PIN = {version: '2.2.0', sha256: undefined};

const OPENED: Notebook = {
  title: 'Orbits',
  summary: '',
  preview: undefined,
  frontMatter: {},
  references: '',
  cells: [
    createCell('ts', 'radius', 'export const radius = 2;'),
    createCell('ts', 'area', 'export const area = 4;'),
    createCell('py', 'chart', 'print(1)')
  ],
  lock: {packages: {pypi: {numpy: PIN}}, resolved: {pypi: {numpy: PIN}}, kept: {}}
};

/*
 * Tests.
 */

test.each([
  {change: 'import pins', saved: {...OPENED, lock: {...OPENED.lock, imports: {'cell:orbit': 'v2'}}}},
  {change: "the lock's kept fields", saved: {...OPENED, lock: {...OPENED.lock, kept: {note: 'kept'}}}},
  {
    change: "the lock's [data] table",
    saved: {...OPENED, lock: {...OPENED.lock, kept: {data: {'orbits.csv': {sha256: 'abc'}}}}}
  },
  {change: 'unknown front matter', saved: {...OPENED, frontMatter: {theme: 'dark'}}}
])('a version that changes $change rebuilds, and applies nothing', ({saved}) => {
  const page = createPage(OPENED);

  const answer = page.install.applySaved({...saved, title: 'Changed too'});

  expect(answer).toBe('rebuild');
  expect(page.dispatch).not.toHaveBeenCalled();
  expect(page.setSource).not.toHaveBeenCalled();
  expect(page.noteCellsChange).not.toHaveBeenCalled();
});

test('a notebook whose shape the store no longer holds rebuilds', () => {
  const page = createPage(OPENED, 'closed');

  expect(page.install.applySaved({...OPENED, title: 'Changed'})).toBe('rebuild');
  expect(page.dispatch).not.toHaveBeenCalled();
});

test('a version of new sources, cells, order, title and pins installs in place, as one batch', () => {
  const page = createPage(OPENED);
  const [radius, area] = OPENED.cells as [Cell, Cell, Cell];
  const saved: Notebook = {
    ...OPENED,
    title: 'Orbits, revised',
    cells: [
      createCell('ts', 'chart', 'export const chart = 1;'),
      {...radius, source: 'export const radius = 3;'},
      {...area, name: 'surface'}
    ],
    lock: {packages: {npm: {d3: PIN}}, resolved: {npm: {d3: PIN}}, kept: {}}
  };

  expect(page.install.applySaved(saved)).toBe('applied');

  const rows = page.readRows();
  expect(page.authoring.drop.mock.calls.map(([row]) => row)).toEqual([rows[1], rows[2]]);
  expect(page.authoring.insert.mock.calls.map(([, cell]) => cell)).toEqual([saved.cells[0], saved.cells[2]]);
  expect(page.setSource).toHaveBeenCalledExactlyOnceWith(rows[0], 'export const radius = 3;');
  expect(page.authoring.order).toHaveBeenCalledExactlyOnceWith(['chart', 'radius', 'surface']);
  expect(page.dispatch.mock.calls.map(([action]) => action)).toEqual([
    cellSourceInstalled({name: 'radius', source: 'export const radius = 3;'}),
    cellSourceInstalled({name: 'chart', source: 'export const chart = 1;'}),
    cellSourceInstalled({name: 'surface', source: area.source}),
    titleChanged('Orbits, revised'),
    packageLockUpdated({packages: {pypi: {}, npm: {d3: PIN}}, resolved: {pypi: {}, npm: {d3: PIN}}})
  ]);
  expect(page.noteCellsChange).toHaveBeenCalledOnce();
});

test('a move alone reorders the cells and touches nothing in them', () => {
  const page = createPage(OPENED);
  const [radius, area, chart] = OPENED.cells as [Cell, Cell, Cell];

  expect(page.install.applySaved({...OPENED, cells: [area, radius, chart]})).toBe('applied');

  expect(page.authoring.order).toHaveBeenCalledExactlyOnceWith(['area', 'radius', 'chart']);
  expect(page.authoring.drop).not.toHaveBeenCalled();
  expect(page.authoring.insert).not.toHaveBeenCalled();
  expect(page.setSource).not.toHaveBeenCalled();
  expect(page.dispatch).not.toHaveBeenCalled();
});

test("a cell's read parts and classes install in place, and only a changed language recasts it", () => {
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value)
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  stored.set('typerion:last-cell-language', 'py');
  const page = createPage(OPENED);
  const [radius, area, chart] = OPENED.cells as [Cell, Cell, Cell];
  const saved: Notebook = {
    ...OPENED,
    cells: [
      {...radius, read: ['code']},
      {...area, classes: ['wide']},
      {...chart, language: 'ts'}
    ]
  };

  expect(page.install.applySaved(saved)).toBe('applied');
  expect(readLastCellLanguage()).toBe('ts');

  const rows = page.readRows();
  expect(page.authoring.drop.mock.calls.map(([row]) => row)).toEqual([rows[2]]);
  expect(page.dispatch.mock.calls.map(([action]) => action)).toEqual([
    cellReadPartsChanged({id: 'radius', read: ['code']}),
    cellFieldsChanged({id: 'area', cell: saved.cells[1]!}),
    cellSourceInstalled({name: 'chart', source: chart.source})
  ]);
});

test('a data cell whose columns change recasts, and one whose source alone changes installs in place', () => {
  const table: Cell = {
    name: 'table',
    language: 'data',
    source: 'name,count\nalpha,1\n',
    read: undefined,
    classes: [],
    attributes: [],
    shell: undefined,
    key: undefined,
    set: [],
    types: []
  };
  const notebook = {...OPENED, cells: [table]};

  const keyed = createPage(notebook);
  keyed.install.applySaved({...notebook, cells: [{...table, key: 'name'}]});
  const edited = createPage(notebook);
  edited.install.applySaved({...notebook, cells: [{...table, source: 'name,count\nbeta,2\n'}]});

  expect(keyed.authoring.drop).toHaveBeenCalledOnce();
  expect(edited.authoring.drop).not.toHaveBeenCalled();
  expect(edited.setSource).toHaveBeenCalledExactlyOnceWith(edited.readRows()[0], 'name,count\nbeta,2\n');
});

/*
 * Helpers.
 */

/** A page over `notebook`'s cells, as the store holds them, or holds none once it has `closed`. */
function createPage(notebook: Notebook, store: 'open' | 'closed' = 'open') {
  const rows: readonly CellRow[] = notebook.cells.map(cell => ({id: cell.name, cell}));
  const authoring = {
    add: vi.fn(),
    remove: vi.fn(),
    move: vi.fn(),
    validateName: vi.fn(),
    rename: vi.fn(),
    setReadParts: vi.fn(),
    togglePreview: vi.fn(),
    insert: vi.fn<NotebookAuthoring['insert']>(),
    drop: vi.fn<NotebookAuthoring['drop']>(),
    order: vi.fn<NotebookAuthoring['order']>()
  } satisfies NotebookAuthoring;
  const dispatch = vi.fn();
  const setSource = vi.fn();
  const noteCellsChange = vi.fn();
  const readRows = (): readonly CellRow[] => rows;
  const install = createSavedInstall(
    {
      notebook,
      readNotebook: () => notebook,
      readRows: () => (store === 'open' ? rows : undefined),
      dispatch,
      editors: createEditorRegistry(),
      authoring: () => authoring,
      setSource,
      readSourcesView: () => undefined,
      noteCellsChange,
      onRenewed: vi.fn(),
      listRef: {current: null},
      mode: 'edit',
      changeMode: vi.fn()
    },
    createChangeMarker(dispatch)
  );
  return {install, authoring, dispatch, setSource, noteCellsChange, readRows};
}

function createCell(language: Extract<CellLanguage, 'ts' | 'py'>, name: string, source: string): Cell {
  return {name, source, language, read: undefined, classes: [], attributes: [], shell: undefined};
}
