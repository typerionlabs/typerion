import {
  acceptCompletion,
  autocompletion,
  CompletionContext,
  completionStatus,
  currentCompletions,
  selectedCompletion,
  startCompletion
} from '@codemirror/autocomplete';
import type {Completion} from '@codemirror/autocomplete';
import {EditorState} from '@codemirror/state';
import type {Extension} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {classHighlighter} from '@lezer/highlight';
import type {CellCompletion, CellHover, ResolvedCompletion} from '@typerionlabs/compiler';
import {expect, onTestFinished, test, vi} from 'vitest';
import {userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {cursorHover, languageCompletionSources} from '#/languageFeatures.ts';
import type {CellLanguageService, CompletionSourceMode, ImportableSpecifier} from '#/types/language.ts';

/*
 * Constants.
 */

const COMPLETION: CellCompletion = {
  label: 'unit',
  labelDetail: undefined,
  source: 'cell:config',
  kind: 6,
  detail: undefined,
  sortText: '1',
  edit: {from: 0, to: 3, insert: 'unit'},
  item: {label: 'unit'}
};

const STARS: ImportableSpecifier = {specifier: 'typerion:examples/stars', detail: 'Stars'};

/** Longer than the editor's pause before it asks a host, with room for the answer to land. */
const PAST_PAUSE_MS = 400;

const RESOLVED: ResolvedCompletion = {
  cellSource: 'uni',
  detail: undefined,
  documentation: undefined,
  additionalEdits: [{from: 0, to: 0, insert: "import {unit} from 'cell:config';\n"}]
};

/*
 * Tests.
 */

test('accept retries a cancelled details lookup and still applies its auto-import', async () => {
  const resolve = vi
    .fn<CellLanguageService['resolve']>()
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(RESOLVED);
  const {view, option} = await setUpCompletion(resolve);
  if (typeof option.info !== 'function') {
    throw new Error('Completion details must be resolved on demand.');
  }
  await option.info(option);

  accept(view, option);

  await vi.waitFor(() => expect(view.state.doc.toString()).toBe("import {unit} from 'cell:config';\nunit"));
  expect(resolve).toHaveBeenCalledTimes(2);
});

test.each([
  {name: 'missing', answer: undefined},
  {name: 'stale', answer: {...RESOLVED, cellSource: 'older source'}}
])('a $name resolve inserts the completion without applying an unsafe import', async ({answer}) => {
  const {view, option} = await setUpCompletion(vi.fn().mockResolvedValue(answer));

  accept(view, option);

  await vi.waitFor(() => expect(view.state.doc.toString()).toBe('unit'));
});

test('an edit while resolve waits does not apply completion offsets to new text', async () => {
  const pending = createDeferred<ResolvedCompletion | undefined>();
  const {view, option} = await setUpCompletion(() => pending.promise);
  accept(view, option);
  view.dispatch({changes: {from: 0, insert: 'new '}});

  pending.resolve(RESOLVED);
  await pending.promise;
  await Promise.resolve();

  expect(view.state.doc.toString()).toBe('new uni');
});

test('the answered completion list drops auto-imports from cells below this cell', async () => {
  const {option, result} = await setUpCompletion(vi.fn().mockResolvedValue(RESOLVED), [
    COMPLETION,
    {...COMPLETION, label: 'doubled', source: 'cell:below'}
  ]);

  expect(result.options.map(entry => entry.label)).toEqual([option.label]);
});

test('repeated Mod-k Mod-i ignores a cancelled hover instead of announcing nothing', async () => {
  const first = createDeferred<CellHover | undefined>();
  const second = createDeferred<CellHover | undefined>();
  const hover = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const announce = vi.fn();
  const view = mount(
    'speed',
    cursorHover({hover} as unknown as CellLanguageService, classHighlighter, announce, 'symbols')
  );
  view.focus();

  await showCursorHover();
  await showCursorHover();
  expect(hover).toHaveBeenCalledTimes(2);
  second.resolve({from: 0, to: 5, markdown: 'Current docs'});
  await vi.waitFor(() => expect(announce).toHaveBeenCalledWith('Current docs'));
  await vi.waitFor(() =>
    expect(document.querySelector('.cm-typerion-docs')?.textContent).toContain('Current docs')
  );
  first.resolve(undefined);
  await first.promise;
  await Promise.resolve();

  expect(announce.mock.calls).toEqual([['Current docs']]);
  expect(document.querySelector('.cm-typerion-docs')?.textContent).toContain('Current docs');
});

test.each([
  ['symbols', ['Go to definition', 'Find references', 'Rename…']],
  ['definition', ['Go to definition']]
] as const)('the cursor hover offers %s actions and no others', async (actions, labels) => {
  const hover = vi.fn(() => Promise.resolve({from: 0, to: 5, markdown: 'Docs', hasDefinition: true}));
  const view = mount(
    'speed',
    cursorHover({hover} as unknown as CellLanguageService, classHighlighter, vi.fn(), actions)
  );
  view.focus();

  await showCursorHover();

  await vi.waitFor(() => expect(document.querySelector('.cm-typerion-symbol-actions')).not.toBeNull());
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.cm-typerion-symbol-actions button')];
  expect(buttons).toHaveLength(labels.length);
  for (const [index, label] of labels.entries()) {
    await expect.element(buttons[index]!).toHaveAccessibleName(label);
  }
});

test.each(['Unknown', '```python\nUnknown\n```', 'Any', '```typescript\nany\n```', '   '])(
  'a placeholder-only hover keeps named symbol commands without empty documentation: %s',
  async markdown => {
    const announce = vi.fn();
    const view = mount(
      'figure',
      cursorHover(
        {
          hover: async () => ({from: 0, to: 6, markdown, hasDefinition: true})
        } as unknown as CellLanguageService,
        classHighlighter,
        announce,
        'symbols'
      )
    );
    view.focus();
    await showCursorHover();
    await vi.waitFor(() => expect(announce).toHaveBeenCalledWith('Symbol actions.'));
    const region = document.querySelector<HTMLElement>('.cm-typerion-docs')!;
    await expect.element(region).toHaveAccessibleName('Symbol actions');
    expect(region.querySelector('pre, p')).toBeNull();
    const buttons = [...region.querySelectorAll('button')];
    for (const [index, label] of ['Go to definition', 'Find references', 'Rename…'].entries()) {
      await expect.element(buttons[index]!).toHaveAccessibleName(label);
    }
    await userEvent.keyboard('{Escape}');
    expect(document.querySelector('.cm-typerion-docs')).toBeNull();
  }
);

test.each(['Unknown', 'any', ''])(
  'a placeholder-only hover without commands stays closed: %s',
  async markdown => {
    const announce = vi.fn();
    const view = mount(
      'value',
      cursorHover(
        {hover: async () => ({from: 0, to: 5, markdown})} as unknown as CellLanguageService,
        classHighlighter,
        announce,
        'symbols'
      )
    );
    view.focus();
    await showCursorHover();
    await vi.waitFor(() => expect(announce).toHaveBeenCalledWith('Nothing to show here.'));
    expect(document.querySelector('.cm-typerion-docs')).toBeNull();
  }
);

test.each(['```typescript\nconst value: any\n```', '```python\nUnknown\n```\n\nAuthored documentation.'])(
  'a useful signature or documentation survives a placeholder type: %s',
  async markdown => {
    const view = mount(
      'value',
      cursorHover(
        {hover: async () => ({from: 0, to: 5, markdown})} as unknown as CellLanguageService,
        classHighlighter,
        vi.fn(),
        'symbols'
      )
    );
    view.focus();
    await showCursorHover();
    await vi.waitFor(() => expect(document.querySelector('.cm-typerion-docs pre')).not.toBeNull());
    await expect
      .element(document.querySelector<HTMLElement>('.cm-typerion-docs')!)
      .toHaveAccessibleName('Documentation');
  }
);

test('documentation without a source definition offers no symbol actions', async () => {
  const view = mount(
    'Math',
    cursorHover(
      {
        hover: async () => ({from: 0, to: 4, markdown: 'Language documentation', hasDefinition: false})
      } as unknown as CellLanguageService,
      classHighlighter,
      vi.fn(),
      'symbols'
    )
  );
  view.focus();
  await showCursorHover();
  await vi.waitFor(() =>
    expect(document.querySelector('.cm-typerion-docs')?.textContent).toContain('Language documentation')
  );
  expect(document.querySelector('.cm-typerion-symbol-actions')).toBeNull();
});

test('Escape during a pending cursor hover prevents it from opening or announcing', async () => {
  const pending = createDeferred<CellHover | undefined>();
  const announce = vi.fn();
  const view = mount(
    'speed',
    cursorHover(
      {hover: () => pending.promise} as unknown as CellLanguageService,
      classHighlighter,
      announce,
      'symbols'
    )
  );
  view.focus();
  await showCursorHover();
  await userEvent.keyboard('{Escape}');

  pending.resolve({from: 0, to: 5, markdown: 'Dismissed docs'});
  await pending.promise;
  await Promise.resolve();

  expect(announce).not.toHaveBeenCalled();
  expect(document.querySelector('.cm-typerion-docs')).toBeNull();
});

test('destroying the editor while completion resolves prevents a late dispatch', async () => {
  const pending = createDeferred<ResolvedCompletion | undefined>();
  const {view, option} = await setUpCompletion(() => pending.promise);
  accept(view, option);
  const dispatch = vi.spyOn(view, 'dispatch');
  view.destroy();

  pending.resolve(RESOLVED);
  await pending.promise;
  await Promise.resolve();

  expect(dispatch).not.toHaveBeenCalled();
  expect(view.state.doc.toString()).toBe('uni');
});

test('destroying the editor while hover waits prevents a late announcement', async () => {
  const pending = createDeferred<CellHover | undefined>();
  const hover = vi.fn().mockReturnValue(pending.promise);
  const announce = vi.fn();
  const view = mount(
    'speed',
    cursorHover({hover} as unknown as CellLanguageService, classHighlighter, announce, 'symbols')
  );
  view.focus();
  await showCursorHover();
  expect(hover).toHaveBeenCalledOnce();
  const dispatch = vi.spyOn(view, 'dispatch');
  view.destroy();

  pending.resolve({from: 0, to: 5, markdown: 'Disposed docs'});
  await pending.promise;
  await Promise.resolve();

  expect(dispatch).not.toHaveBeenCalled();
  expect(announce).not.toHaveBeenCalled();
});

test.each(['typescript', 'python', 'markdown'] as const)(
  'whole-import completion removes a closed brace only in TypeScript (%s)',
  async sourceMode => {
    const insert = "import {unit} from 'cell:config';";
    const {view, option} = await setUpCompletion(
      vi.fn(),
      [{...COMPLETION, source: undefined, edit: {from: 0, to: 8, insert}}],
      {sourceMode, doc: 'import {}', offset: 8, request: 'explicit'}
    );

    accept(view, option, {from: 0, to: 8});

    expect(view.state.doc.toString()).toBe(sourceMode === 'typescript' ? insert : `${insert}}`);
  }
);

test('Python import text uses native suggestions, not TypeScript cell-specifier fallback', async () => {
  const {view, option} = await setUpCompletion(
    vi.fn(),
    [{...COMPLETION, label: 'config', source: undefined, edit: {from: 6, to: 11, insert: 'config'}}],
    {sourceMode: 'python', doc: "from 'cell:", offset: 11, request: 'explicit'}
  );

  accept(view, option, {from: 6, to: 11});

  expect(view.state.doc.toString()).toBe("from 'config");
});

test.each([
  {name: 'at EOF', suffix: ''},
  {name: 'before following text', suffix: '\nprint(city)'}
])('accepts a retained Python completion after backspace $name', async ({suffix}) => {
  const source = 'city = "Lisbon"\ncity.up';
  const offset = source.length;
  const from = offset - 'up'.length;
  const complete = vi.fn().mockResolvedValue({
    cellSource: source + suffix,
    from,
    isIncomplete: false,
    items: [
      {
        ...COMPLETION,
        label: 'upper',
        source: undefined,
        kind: 2,
        edit: {from, to: offset, insert: 'upper'},
        item: {label: 'upper'}
      }
    ]
  });
  const service = {complete, resolve: vi.fn()} as unknown as CellLanguageService;
  const view = mount(
    source + suffix,
    autocompletion({
      override: languageCompletionSources(service, classHighlighter, 'python', vi.fn()),
      activateOnTyping: false,
      interactionDelay: 0,
      selectOnOpen: true
    })
  );
  view.dispatch({selection: {anchor: offset}});
  expect(startCompletion(view)).toBe(true);
  await expect.poll(() => completionStatus(view.state)).toBe('active');
  const offered = selectedCompletion(view.state);
  expect(offered?.label).toBe('upper');

  view.dispatch({
    changes: {from: offset - 1, to: offset},
    selection: {anchor: offset - 1},
    userEvent: 'delete.backward'
  });

  await expect.poll(() => completionStatus(view.state)).toBe('active');
  expect(view.state.doc.toString()).toBe(`${source.slice(0, -1)}${suffix}`);
  expect(currentCompletions(view.state)).toContain(offered);
  expect(selectedCompletion(view.state)).toBe(offered);
  expect(complete).toHaveBeenCalledOnce();
  expect(() => acceptCompletion(view)).not.toThrow();
  expect(view.state.doc.toString()).toBe(`city = "Lisbon"\ncity.upper${suffix}`);
  expect(view.state.selection.main.head).toBe(from + 'upper'.length);
});

test('a refused Python auto-import refreshes suggestions without inserting an unbound name', async () => {
  const pending = createDeferred<ResolvedCompletion | undefined>();
  const source = 'Pa';
  const completion: CellCompletion = {
    ...COMPLETION,
    label: 'Path',
    source: 'pathlib',
    edit: {from: 0, to: source.length, insert: 'Path'},
    item: {label: 'Path'}
  };
  const resolve = vi
    .fn()
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue({
      cellSource: source,
      detail: undefined,
      documentation: undefined,
      additionalEdits: [{from: 0, to: 0, insert: 'from pathlib import Path\n'}]
    });
  const service = {
    complete: vi
      .fn()
      .mockResolvedValue({cellSource: source, from: 0, isIncomplete: true, items: [completion]}),
    resolve
  } as unknown as CellLanguageService;
  const view = mount(
    source,
    autocompletion({
      override: languageCompletionSources(service, classHighlighter, 'python', vi.fn()),
      activateOnTyping: false,
      interactionDelay: 0,
      selectOnOpen: true
    })
  );
  view.dispatch({selection: {anchor: source.length}});
  startCompletion(view);
  await expect.poll(() => completionStatus(view.state)).toBe('active');

  acceptCompletion(view);
  pending.resolve(undefined);
  await pending.promise;
  await Promise.resolve();

  expect(view.state.doc.toString()).toBe(source);
  await expect.poll(() => completionStatus(view.state)).toBe('active');
  acceptCompletion(view);
  await expect.poll(() => view.state.doc.toString()).toBe('from pathlib import Path\nPath');
});

test('an R cursor hover shows docs without advertising unsupported symbol actions', async () => {
  const announce = vi.fn();
  const pending = createDeferred<CellHover | undefined>();
  const hover = vi
    .fn()
    .mockResolvedValueOnce({from: 0, to: 5, markdown: '```python\nspeed: int\n```'})
    .mockReturnValueOnce(pending.promise);
  const rejectUnsupportedRequest = (): never => {
    throw new Error('This hover fixture does not support another language request.');
  };
  const service: CellLanguageService = {
    hover,
    complete: rejectUnsupportedRequest,
    resolve: rejectUnsupportedRequest,
    signatureHelp: rejectUnsupportedRequest,
    goToDefinition: rejectUnsupportedRequest,
    rename: rejectUnsupportedRequest,
    findReferences: rejectUnsupportedRequest,
    revealReference: rejectUnsupportedRequest,
    revealCell: rejectUnsupportedRequest,
    cancel: rejectUnsupportedRequest,
    readImportableSpecifiers: rejectUnsupportedRequest,
    searchImportableNodes: rejectUnsupportedRequest
  };
  const view = mount('speed', cursorHover(service, classHighlighter, announce, 'docs-only'));
  view.focus();

  await showCursorHover();

  await vi.waitFor(() => expect(announce).toHaveBeenCalledWith('speed: int'));
  const docs = document.querySelector('.cm-typerion-docs');
  expect(docs?.querySelector('pre')?.textContent).toBe('speed: int');
  expect(docs?.querySelector('button')).toBeNull();
  if (!(docs instanceof HTMLElement)) {
    throw new Error('The opened documentation must have a focusable region.');
  }
  await showCursorHover();
  await vi.waitFor(() => expect(hover).toHaveBeenCalledTimes(2));
  docs.focus();
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => docs.isConnected).toBe(false);
  expect(document.activeElement).toBe(view.contentDOM);
  pending.resolve({from: 0, to: 5, markdown: 'A dismissed refresh.'});
  await pending.promise;
  expect(announce).toHaveBeenCalledExactlyOnceWith('speed: int');
  await expect.poll(() => document.querySelector('.cm-typerion-docs')).toBeNull();
});

test("an import specifier lists the cells above, then the host's notebooks, then the built-ins", async () => {
  const answer = createDeferred<readonly ImportableSpecifier[]>();
  const view = mountSpecifierEditor(vi.fn(() => answer.promise));

  expect(startCompletion(view)).toBe(true);
  await expect.poll(() => readLabels(view)).toEqual(['cell:config', 'typerion:signal']);
  answer.resolve([STARS]);

  await expect
    .poll(() => readLabels(view))
    .toEqual(['cell:config', 'typerion:examples/stars', 'typerion:signal']);
});

test.each([
  {host: 'a silent host', search: () => new Promise<never>(() => {})},
  {host: 'a rejecting host', search: () => Promise.reject(new Error('The catalogue is down.'))}
])('$host leaves the cells above and the built-ins in place, with no error', async ({search}) => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const view = mountSpecifierEditor(vi.fn(search));

  expect(startCompletion(view)).toBe(true);

  await expect.poll(() => readLabels(view)).toEqual(['cell:config', 'typerion:signal']);
  await vi.advanceTimersByTimeAsync(PAST_PAUSE_MS);
  expect(readLabels(view)).toEqual(['cell:config', 'typerion:signal']);
});

test('keys typed within the pause ask the host once, for the text as it ends', async () => {
  const search = vi.fn<CellLanguageService['searchImportableNodes']>(async () => [STARS]);
  const view = mountSpecifierEditor(search);

  typeAtEnd(view, 't');
  typeAtEnd(view, 'y');

  await expect.poll(() => readLabels(view)).toContain('typerion:examples/stars');
  expect(search.mock.calls.map(([query]) => query)).toEqual(['ty']);
});

test('a newer key aborts the host question asked before it, whose late answer never shows', async () => {
  const first = createDeferred<readonly ImportableSpecifier[]>();
  const search = vi
    .fn<CellLanguageService['searchImportableNodes']>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce([STARS]);
  const view = mountSpecifierEditor(search);
  typeAtEnd(view, 't');
  await vi.waitFor(() => expect(search).toHaveBeenCalledOnce());
  const firstSignal = search.mock.calls[0]?.[1];

  typeAtEnd(view, 'y');

  expect(firstSignal?.aborted).toBe(true);
  first.resolve([{specifier: 'typerion:old/answer', detail: 'Old'}]);
  await expect.poll(() => readLabels(view)).toContain('typerion:examples/stars');
  expect(readLabels(view)).not.toContain('typerion:old/answer');
});

test("a host suggestion's text shows as text, never as markup", async () => {
  const view = mountSpecifierEditor(vi.fn(async () => [{...STARS, detail: '<b>Stars</b>'}]));

  expect(startCompletion(view)).toBe(true);

  await expect.poll(() => readLabels(view)).toContain('typerion:examples/stars');
  const details = [...document.querySelectorAll('.cm-completionDetail')].map(node => node.textContent);
  expect(details).toContain('<b>Stars</b>');
  expect(document.querySelector('.cm-tooltip-autocomplete b')).toBeNull();
});

/*
 * Helpers.
 */

async function setUpCompletion(
  resolve: CellLanguageService['resolve'],
  items: readonly CellCompletion[] = [COMPLETION],
  {
    sourceMode,
    doc,
    offset,
    request
  }: {
    readonly sourceMode: CompletionSourceMode;
    readonly doc: string;
    readonly offset: number;
    readonly request: 'explicit' | 'typing';
  } = {sourceMode: 'typescript', doc: 'uni', offset: 3, request: 'explicit'}
) {
  const service = {
    resolve,
    complete: vi
      .fn()
      .mockResolvedValue({cellSource: doc, from: items[0]?.edit.from ?? 0, isIncomplete: false, items}),
    readImportableSpecifiers: () => [{specifier: 'cell:config', detail: 'TypeScript'}]
  } as unknown as CellLanguageService;
  const view = mount(doc, []);
  const sources = languageCompletionSources(service, classHighlighter, sourceMode, vi.fn());
  const context = new CompletionContext(view.state, offset, request === 'explicit');
  const results = await Promise.all(sources.map(source => Promise.resolve(source(context))));
  const result = results.find(answer => answer !== null) ?? null;
  if (result === null || result.options[0] === undefined) {
    throw new Error(`Expected a completion for ${doc}.`);
  }
  return {view, option: result.options[0], result};
}

/** @sideEffect Applies the offered completion through its CodeMirror callback. */
function accept(
  view: EditorView,
  option: Completion,
  {from, to}: {readonly from: number; readonly to: number} = {from: 0, to: 3}
): void {
  if (typeof option.apply !== 'function') {
    throw new Error('Expected an auto-import completion callback.');
  }
  option.apply(view, option, from, to);
}

/** @sideEffect Mounts an editor and removes it after the test. */
function mount(doc: string, extensions: Extension): EditorView {
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new EditorView({parent, state: EditorState.create({doc, extensions})});
  onTestFinished(() => {
    if (view.dom.isConnected) {
      view.destroy();
    }
    parent.remove();
  });
  return view;
}

/** @sideEffect Sends CodeMirror's platform-specific cursor hover chord. */
async function showCursorHover(): Promise<void> {
  const modifier = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
  await userEvent.keyboard(`{${modifier}>}k{/${modifier}}{${modifier}>}i{/${modifier}}`);
}

/** @sideEffect Mounts a TypeScript editor inside an import's quotes, whose host search is `search`. */
function mountSpecifierEditor(search: CellLanguageService['searchImportableNodes']): EditorView {
  const service = {
    readImportableSpecifiers: () => [
      {specifier: 'cell:config', detail: 'TypeScript'},
      {specifier: 'typerion:signal', detail: 'built-in'}
    ],
    searchImportableNodes: search
  } as unknown as CellLanguageService;
  const doc = "import {x} from '";
  const view = mount(
    doc,
    autocompletion({
      override: languageCompletionSources(service, classHighlighter, 'typescript', vi.fn()),
      interactionDelay: 0
    })
  );
  view.dispatch({selection: {anchor: doc.length}});
  view.focus();
  return view;
}

/** @sideEffect Types `text` at the end of the editor, as a key press would. */
function typeAtEnd(view: EditorView, text: string): void {
  const end = view.state.doc.length;
  view.dispatch({
    changes: {from: end, insert: text},
    selection: {anchor: end + text.length},
    userEvent: 'input.type'
  });
}

function readLabels(view: EditorView): readonly string[] {
  return currentCompletions(view.state).map(completion => completion.label);
}
