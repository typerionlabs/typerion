import {CompletionContext} from '@codemirror/autocomplete';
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
import type {CellLanguageService} from '#/types/language.ts';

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
    cursorHover({hover} as unknown as CellLanguageService, classHighlighter, announce)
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

test('Escape during a pending cursor hover prevents it from opening or announcing', async () => {
  const pending = createDeferred<CellHover | undefined>();
  const announce = vi.fn();
  const view = mount(
    'speed',
    cursorHover({hover: () => pending.promise} as unknown as CellLanguageService, classHighlighter, announce)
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
    cursorHover({hover} as unknown as CellLanguageService, classHighlighter, announce)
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

/*
 * Helpers.
 */

async function setUpCompletion(
  resolve: CellLanguageService['resolve'],
  items: readonly CellCompletion[] = [COMPLETION]
) {
  const service = {
    resolve,
    complete: vi.fn().mockResolvedValue({cellSource: 'uni', from: 0, isIncomplete: false, items}),
    readImportableSpecifiers: () => [{specifier: 'cell:config', detail: 'TypeScript'}]
  } as unknown as CellLanguageService;
  const view = mount('uni', []);
  const source = languageCompletionSources(service, classHighlighter, 'code')[1]!;
  const result = await source(new CompletionContext(view.state, 3, true));
  if (result === null || result.options[0] === undefined) {
    throw new Error('Expected a completion for uni.');
  }
  return {view, option: result.options[0], result};
}

/** @sideEffect Applies the offered completion through its CodeMirror callback. */
function accept(view: EditorView, option: Completion): void {
  if (typeof option.apply !== 'function') {
    throw new Error('Expected an auto-import completion callback.');
  }
  option.apply(view, option, 0, 3);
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
