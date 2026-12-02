import type {CellEdit, CellSpan, DefinitionTarget} from '@typerionlabs/compiler';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import type {LanguageOutcome, NotebookChecker} from '@typerionlabs/compiler/browser';
import type {Cell, Notebook} from '@typerionlabs/format';
import {expect, onTestFinished, test, vi} from 'vitest';

import {createDeferred} from '#/async.fixture.ts';
import {searchNoNodes} from '#/host.fixture.ts';
import {computeSymbolReferences, createNotebookLanguage} from '#/notebookLanguage.ts';
import type {LanguagePage} from '#/notebookLanguage.ts';

/*
 * Types.
 */

type Calls = {
  readonly edits: (readonly [string, readonly CellEdit[]])[];
  readonly reveals: (readonly [string, CellSpan])[];
};

/*
 * Constants.
 */

const CONFIG = 'export const speed = 3;\nexport const unit = "m/s";';

const USE = "import {speed} from 'cell:config';\n\nconsole.log(speed * 2);";

const NOTEBOOK: Notebook = {
  title: '',
  summary: '',
  preview: undefined,
  frontMatter: {},
  references: '',
  lock: {packages: {}, resolved: {}, kept: {}},
  cells: [
    computeCell('intro', 'md', 'Prose.'),
    computeCell('config', 'ts', CONFIG),
    computeCell('shared', 'py', 'import math\n\ndef area(r):\n    return math.pi * r ** 2\n'),
    computeCell('use', 'ts', USE),
    {...computeCell('fit', 'md', 'speed <- 3'), language: 'r', shares: undefined}
  ]
};

const RENAMED: LanguageOutcome<unknown> = {
  kind: 'answered',
  value: {
    kind: 'renamed',
    changes: [
      {cell: 'config', source: CONFIG, edits: [{from: 13, to: 18, insert: 'pace'}]},
      {
        cell: 'use',
        source: USE,
        edits: [
          {from: 8, to: 13, insert: 'pace'},
          {from: 48, to: 53, insert: 'pace'}
        ]
      }
    ]
  }
};

/*
 * Tests.
 */

test('a rename edits every cell it touches while each still reads as the checker read it', async () => {
  const {service, calls} = setUp({rename: RENAMED});

  await expect(service.rename(USE, 9, 'pace')).resolves.toBeUndefined();

  expect(calls.edits.map(([cellName, edits]) => [cellName, edits.length])).toEqual([
    ['config', 1],
    ['use', 2]
  ]);
});

test("an R cell's rename says why R names stay as they are, and asks the checker nothing", async () => {
  const {language, checker} = setUp({rename: RENAMED});

  await expect(language.forCell('fit').rename('speed <- 3', 0, 'pace')).resolves.toBe(
    'R names can’t be renamed, since a name in R can also be a column. A cell can be renamed by its name.'
  );
  expect(checker.rename).not.toHaveBeenCalled();
});

test('a rename whose cells changed while it was asked edits none of them, and says why', async () => {
  const {service, calls, setSource} = setUp({rename: RENAMED});
  setSource('config', `${CONFIG}\n// typed while the rename was asked`);

  await expect(service.rename(USE, 9, 'pace')).resolves.toMatch(/changed while renaming/);

  expect(calls.edits).toEqual([]);
});

test("references list in the notebook's order, by line, with the name marked in its line", () => {
  const found = computeSymbolReferences(
    {
      places: [
        {cell: 'use', source: USE, spans: [{from: 48, to: 53}]},
        {cell: 'config', source: CONFIG, spans: [{from: 13, to: 18}]}
      ],
      firstReads: [],
      unlisted: [{cell: 'reader', kind: 'r'}]
    },
    NOTEBOOK
  );

  expect(found).toEqual({
    name: 'speed',
    references: [
      {
        cellName: 'config',
        scope: 'place',
        span: {from: 13, to: 18},
        line: 1,
        text: 'export const speed = 3;',
        match: {from: 13, to: 18}
      },
      {
        cellName: 'use',
        scope: 'place',
        span: {from: 48, to: 53},
        line: 3,
        text: 'console.log(speed * 2);',
        match: {from: 12, to: 17}
      }
    ],
    unlisted: [{cell: 'reader', kind: 'r'}]
  });
});

test("an R cell's first read joins the references in the notebook's order, and names the name without its cell", () => {
  const reader = 'n <- cell.config::speed';
  const readerCell = {...computeCell('reader', 'md', reader), language: 'r', shares: undefined} as const;
  const notebook = {...NOTEBOOK, cells: [readerCell, ...NOTEBOOK.cells]};
  const firstReads = [{cell: 'reader', source: reader, spans: [{from: 5, to: 23}]}];

  const withPlaces = computeSymbolReferences(
    {places: [{cell: 'config', source: CONFIG, spans: [{from: 13, to: 18}]}], firstReads, unlisted: []},
    notebook
  );
  const alone = computeSymbolReferences({places: [], firstReads, unlisted: []}, notebook);

  expect(
    typeof withPlaces === 'string' ? [] : withPlaces.references.map(each => [each.cellName, each.scope])
  ).toEqual([
    ['reader', 'cell'],
    ['config', 'place']
  ]);
  expect(typeof alone === 'string' ? alone : alone.name).toBe('speed');
});

test('references found in a cell that has changed since are refused, not shown at moved offsets', () => {
  const found = computeSymbolReferences(
    {places: [{cell: 'config', source: 'older text', spans: []}], firstReads: [], unlisted: []},
    NOTEBOOK
  );

  expect(found).toMatch(/changed while finding references/);
});

test('a definition in another cell shows there, and one in a Python cell lands on its `def`', async () => {
  const definitions: DefinitionTarget[][] = [
    [{kind: 'cell', cell: 'config', from: 13, to: 18}],
    [{kind: 'export', cell: 'shared', name: 'area'}]
  ];
  const {service, calls} = setUp({definition: () => ({kind: 'answered', value: definitions.shift()})});

  await service.goToDefinition(USE, 50);
  await service.goToDefinition(USE, 50);

  expect(calls.reveals).toEqual([
    ['config', {from: 13, to: 18}],
    ['shared', {from: 17, to: 21}]
  ]);
});

test("a definition in another notebook or a package's types says why it doesn't open", async () => {
  const answers: DefinitionTarget[][] = [
    [{kind: 'node', specifier: 'typerion:physics', name: 'g'}],
    [{kind: 'declaration', path: '/node_modules/typescript/lib/lib.es5.d.ts'}]
  ];
  const {service, calls} = setUp({definition: () => ({kind: 'answered', value: answers.shift()})});

  await expect(service.goToDefinition(USE, 50)).resolves.toBe(
    'This is defined in typerion:physics, which can’t be opened here.'
  );
  await expect(service.goToDefinition(USE, 50)).resolves.toMatch(/package’s or the language’s types/);
  expect(calls.reveals).toEqual([]);
});

test.each([
  {targets: [{kind: 'cell', cell: 'config', from: 13, to: 18}], hasDefinition: true},
  {targets: [{kind: 'declaration', path: '/lib.es5.d.ts'}], hasDefinition: false},
  {targets: [], hasDefinition: false}
] satisfies readonly {targets: readonly DefinitionTarget[]; hasDefinition: boolean}[])(
  'hover navigation follows source definitions, not language declarations ($hasDefinition)',
  async ({targets, hasDefinition}) => {
    const {service, calls, prepareNodeNavigation} = setUp({
      hover: async () => ({kind: 'answered', value: {from: 48, to: 53, markdown: 'Docs'}}),
      definition: () => ({kind: 'answered', value: targets})
    });
    expect((await service.hover(USE, 50))?.hasDefinition).toBe(hasDefinition);
    expect(calls.reveals).toEqual([]);
    expect(prepareNodeNavigation).not.toHaveBeenCalled();
  }
);

test('a hover finishing during definition navigation preserves both the target and its actions', async () => {
  const checker = createNotebookChecker({resolve: async () => ({kind: 'missing'})});
  const hovered = createDeferred<void>();
  const releaseHover = createDeferred<void>();
  onTestFinished(() => {
    releaseHover.resolve();
    checker.dispose();
  });
  const {service, calls} = setUp({
    checker: {
      ...checker,
      hover: async (...args) => {
        const answer = await checker.hover(...args);
        hovered.resolve();
        await releaseHover.promise;
        return answer;
      },
      definition: (...args) => {
        const answer = checker.definition(...args);
        if (args[1]?.purpose !== 'hover') {
          releaseHover.resolve();
        }
        return answer;
      }
    }
  });
  const hover = service.hover(USE, 50);
  await hovered.promise;
  await service.goToDefinition(USE, 50);

  expect(calls.reveals).toEqual([['config', {from: 13, to: 18}]]);
  expect(await hover).toMatchObject({hasDefinition: true});
});

test('an R hover keeps its runtime answer alive while checking its source definition', async () => {
  const askR = vi.fn<LanguagePage['askR']>(async () => ({kind: 'hover', summary: ' num 3'}));
  const {language, checker} = setUp({
    askR,
    definition: () => ({kind: 'answered', value: [{kind: 'cell', cell: 'fit', from: 0, to: 5}]})
  });

  const hover = await language.forCell('fit').hover('speed <- 3', 1);

  expect(hover).toMatchObject({hasDefinition: true, markdown: '```\n num 3\n```'});
  expect(askR.mock.calls[0]?.[2].signal.aborted).toBe(false);
  expect(checker.hover).not.toHaveBeenCalled();
});

test('an R namespace read offers its source definition before the runtime has an answer', async () => {
  const {language} = setUp({
    definition: () => ({kind: 'answered', value: [{kind: 'cell', cell: 'config', from: 13, to: 18}]})
  });
  const source = 'print(cell.config::speed)';
  expect(await language.forCell('fit').hover(source, source.indexOf('speed') + 1)).toMatchObject({
    markdown: '',
    hasDefinition: true
  });
});

test("an edit ends the cell's questions in flight, and a newer question ends the one before it", async () => {
  const signals: AbortSignal[] = [];
  const {service} = setUp({
    hover: options => {
      signals.push(options.signal);
      return new Promise(() => undefined);
    }
  });

  void service.hover(USE, 1);
  void service.hover(USE, 2);
  expect(signals.map(signal => signal.aborted)).toEqual([true, false]);

  service.cancel();
  expect(signals.map(signal => signal.aborted)).toEqual([true, true]);
});

test('a cell imports only the cells above it, never prose, and then the built-ins', () => {
  const {language} = setUp({});

  const [first, second, ...builtIns] = language.forCell('use').readImportableSpecifiers();
  expect([first, second]).toEqual([
    {specifier: 'cell:config', detail: 'TypeScript'},
    {specifier: 'cell:shared', detail: 'Python'}
  ]);
  expect(builtIns).toContainEqual({specifier: 'typerion:signal', detail: 'built-in'});
  expect(builtIns).toContainEqual({specifier: 'typerion:view', detail: 'built-in'});
  expect(builtIns.every(entry => entry.detail === 'built-in')).toBe(true);
});

test('external definition reserves its navigation during the gesture and opens only after the answer', async () => {
  const pending = createDeferred<LanguageOutcome<readonly DefinitionTarget[]>>();
  const {service, prepareNodeNavigation, navigation} = setUp({definition: () => pending.promise});

  const following = service.goToDefinition(USE, 50);

  expect(prepareNodeNavigation).toHaveBeenCalledOnce();
  expect(navigation.open).not.toHaveBeenCalled();
  pending.resolve({kind: 'answered', value: [{kind: 'node', specifier: 'typerion:physics', name: 'g'}]});
  await following;
  expect(navigation.open).toHaveBeenCalledExactlyOnceWith('typerion:physics', 'g');
  expect(navigation.close).toHaveBeenCalledOnce();
});

test('cancelling a definition releases its window even if the checker returns an answer', async () => {
  const pending = createDeferred<LanguageOutcome<readonly DefinitionTarget[]>>();
  const {service, navigation} = setUp({definition: () => pending.promise});
  const following = service.goToDefinition(USE, 50);
  service.cancel();

  pending.resolve({kind: 'answered', value: [{kind: 'node', specifier: 'typerion:physics', name: 'g'}]});
  await following;

  expect(navigation.open).not.toHaveBeenCalled();
  expect(navigation.close).toHaveBeenCalledOnce();
});

/*
 * Helpers.
 */

/** The `use` cell's service over a checker answering as `answers` say, and what it asked of the page. */
function setUp(answers: {
  readonly checker?: NotebookChecker;
  readonly rename?: LanguageOutcome<unknown>;
  readonly definition?: () => LanguageOutcome<unknown> | Promise<LanguageOutcome<unknown>>;
  readonly hover?: (options: {readonly signal: AbortSignal}) => Promise<LanguageOutcome<unknown>>;
  readonly askR?: LanguagePage['askR'];
}) {
  const sources = new Map(NOTEBOOK.cells.map(cell => [cell.name, cell.source]));
  const calls: Calls = {edits: [], reveals: []};
  const checker =
    answers.checker ??
    ({
      rename: vi.fn(() => Promise.resolve(answers.rename)),
      definition: vi.fn(() => Promise.resolve(answers.definition?.())),
      hover: vi.fn((_at: unknown, options: {readonly signal: AbortSignal}) => answers.hover?.(options))
    } as unknown as NotebookChecker);
  const language = createNotebookLanguage(checker, searchNoNodes);
  const navigation = {
    open: vi.fn(
      (specifier: string, _name: string | undefined) =>
        `This is defined in ${specifier}, which can’t be opened here.`
    ),
    close: vi.fn()
  };
  const prepareNodeNavigation = vi.fn(() => navigation);
  language.attach({
    readNotebook: () => ({
      ...NOTEBOOK,
      cells: NOTEBOOK.cells.map(cell => ({...cell, source: sources.get(cell.name) ?? cell.source}))
    }),
    readPackageHover: () => undefined,
    openPackage: () => undefined,
    editCell: (cellName, edits) => calls.edits.push([cellName, edits]),
    reveal: (cellName, span) => calls.reveals.push([cellName, span]),
    readCellName: cellId => cellId,
    readSharedNames: () => undefined,
    askR: answers.askR ?? (() => Promise.resolve(undefined)),
    prepareNodeNavigation
  });
  return {
    language,
    checker,
    service: language.forCell('use'),
    calls,
    prepareNodeNavigation,
    navigation,
    setSource: (cellName: string, source: string) => sources.set(cellName, source)
  };
}

function computeCell(name: string, language: 'md' | 'ts' | 'py', source: string): Cell {
  return {name, language, source, read: undefined, classes: [], attributes: [], shell: undefined};
}
