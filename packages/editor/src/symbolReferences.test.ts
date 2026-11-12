import '#/index.css';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import type {UnfollowedReader} from '@typerionlabs/compiler';
import {emulateTouchScreen} from '@typerionlabs/ui/testing/pointer';
import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {editorTheme} from '#/editorTheme.ts';
import {symbolReferences} from '#/symbolReferences.ts';
import type {CellLanguageService, SymbolReferences} from '#/types/language.ts';

/*
 * Constants.
 */

const FOUND: SymbolReferences = {
  name: 'speed',
  references: [
    {cellName: 'config', span: {from: 0, to: 5}, line: 1, text: 'speed', match: {from: 0, to: 5}},
    {cellName: 'use', span: {from: 8, to: 13}, line: 2, text: 'speed * 2', match: {from: 0, to: 5}}
  ],
  unlisted: []
};

const THREE_UNLISTED: readonly UnfollowedReader[] = [
  {cell: 'first', kind: 'sql'},
  {cell: 'reader', kind: 'r'},
  {cell: 'second', kind: 'sql'}
];

/** WCAG 2.5.8's spacing for a target under 24px: no other target's center within 24px of its own. */
const MIN_TARGET_SPACING_PX = 24;

const PHONE = {width: 320, height: 640};

/*
 * Tests.
 */

test('Shift-F12 names the loading dialog and focuses results for keyboard navigation', async () => {
  const pending = createDeferred<SymbolReferences | string>();
  const {view, revealReference, parent} = setUp(vi.fn().mockReturnValue(pending.promise));
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  await vi.waitFor(() =>
    expect(parent.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Finding references…')
  );

  pending.resolve(FOUND);

  const buttons = await vi.waitFor(() => {
    const found = [...parent.querySelectorAll('button')];
    expect(found).toHaveLength(2);
    expect(document.activeElement).toBe(found[0]);
    return found;
  });
  expect(parent.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('2 references to speed');
  await userEvent.keyboard('{ArrowUp}');
  expect(document.activeElement).toBe(buttons[1]);
  await userEvent.keyboard('{Enter}');
  expect(revealReference).toHaveBeenCalledWith(FOUND.references[1]);
  expect(parent.querySelector('[role="dialog"]')).toBeNull();
});

test('a superseded request at the same offset cannot replace the newer results', async () => {
  const first = createDeferred<SymbolReferences | string>();
  const second = createDeferred<SymbolReferences | string>();
  const announce = vi.fn();
  const {view, parent} = setUp(
    vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
    announce
  );
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  second.resolve(FOUND);
  await vi.waitFor(() => expect(parent.querySelector('button')).toBe(document.activeElement));

  first.resolve('The notebook changed while finding references. Find them again.');
  await first.promise;
  await Promise.resolve();

  expect(announce.mock.calls).toEqual([['2 references to speed']]);
  expect(parent.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('2 references to speed');
  await userEvent.keyboard('{Escape}');
  expect(parent.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(view.contentDOM);
});

test('Escape in the editor dismisses loading references and their late answer cannot steal focus', async () => {
  const pending = createDeferred<SymbolReferences | string>();
  const announce = vi.fn();
  const {view, parent} = setUp(vi.fn().mockReturnValue(pending.promise), announce);
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  await vi.waitFor(() =>
    expect(parent.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Finding references…')
  );
  expect(document.activeElement).toBe(view.contentDOM);

  await userEvent.keyboard('{Escape}');
  await vi.waitFor(() => expect(parent.querySelector('[role="dialog"]')).toBeNull());
  pending.resolve(FOUND);
  await pending.promise;
  await settleEditor();

  expect(parent.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(view.contentDOM);
  expect(announce).not.toHaveBeenCalled();
});

test('Escape in the editor dismisses a refused references dialog', async () => {
  const {view, parent} = setUp(vi.fn().mockResolvedValue('There’s no name here to find references to.'));
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  await vi.waitFor(() =>
    expect(parent.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      'There’s no name here to find references to.'
    )
  );
  expect(document.activeElement).toBe(view.contentDOM);

  await userEvent.keyboard('{Escape}');

  await vi.waitFor(() => expect(parent.querySelector('[role="dialog"]')).toBeNull());
  expect(document.activeElement).toBe(view.contentDOM);
});

test('destroying the editor releases a pending references response without announcing it', async () => {
  const pending = createDeferred<SymbolReferences | string>();
  const announce = vi.fn();
  const findReferences = vi.fn().mockReturnValue(pending.promise);
  const {view} = setUp(findReferences, announce);
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  expect(findReferences).toHaveBeenCalledOnce();
  const dispatch = vi.spyOn(view, 'dispatch');
  view.destroy();

  pending.resolve(FOUND);
  await pending.promise;
  await settleEditor();

  expect(dispatch).not.toHaveBeenCalled();
  expect(announce).not.toHaveBeenCalled();
});

test('the closing line names the cells no search can place, in the order given, as its announcement says', async () => {
  const cases = [
    {
      unlisted: [{cell: 'reader', kind: 'r'}],
      line: "The R cell reader also reads this name, but this search can't list where."
    },
    {
      unlisted: [
        {cell: 'reader', kind: 'r'},
        {cell: 'plot', kind: 'r'}
      ],
      line: "The R cells reader and plot also read this name, but this search can't list where."
    },
    {
      unlisted: THREE_UNLISTED,
      line: "The cells first, reader and second also read this name, but this search can't list where."
    }
  ] as const;

  for (const {unlisted, line} of cases) {
    const announce = vi.fn();
    const {view, parent} = setUp(vi.fn().mockResolvedValue({...FOUND, unlisted}), announce);
    await openList(view, parent);

    expect(parent.querySelector('p:last-child')?.textContent).toBe(line);
    expect(readNames(parent).map(name => name.getAttribute('aria-label'))).toEqual(
      unlisted.map(reader => `Cell ${reader.cell}`)
    );
    expect(announce.mock.calls).toEqual([[`2 references to speed. ${line}`]]);
    view.destroy();
  }
});

test('a name in the closing line shows its cell from the top and closes the list', async () => {
  const {view, parent, revealCell} = setUp(vi.fn().mockResolvedValue({...FOUND, unlisted: THREE_UNLISTED}));
  await openList(view, parent);

  await userEvent.click(readNames(parent)[1] ?? parent);

  expect(revealCell.mock.calls).toEqual([['reader']]);
  expect(parent.querySelector('[role="dialog"]')).toBeNull();
});

test('Tab moves from a row through the names, while the arrow keys stay on the rows', async () => {
  const {view, parent} = setUp(vi.fn().mockResolvedValue({...FOUND, unlisted: THREE_UNLISTED}));
  const rows = await openList(view, parent);
  const names = readNames(parent);

  await userEvent.keyboard('{ArrowUp}');
  expect(document.activeElement).toBe(rows[1]);
  await userEvent.keyboard('{ArrowDown}');
  expect(document.activeElement).toBe(rows[0]);
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(names[0]);
  await userEvent.keyboard('{Tab}');
  expect(document.activeElement).toBe(names[1]);
});

test('Tab past the last name closes the list and returns to the code', async () => {
  const {view, parent} = setUp(vi.fn().mockResolvedValue({...FOUND, unlisted: THREE_UNLISTED}));
  await openList(view, parent);
  readNames(parent)[2]?.focus();

  await userEvent.keyboard('{Tab}');

  expect(parent.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(view.contentDOM);
});

test('Shift-Tab from the first name returns to the row that had focus', async () => {
  const {view, parent} = setUp(vi.fn().mockResolvedValue({...FOUND, unlisted: THREE_UNLISTED}));
  const rows = await openList(view, parent);
  await userEvent.keyboard('{ArrowDown}');
  await userEvent.keyboard('{Tab}');

  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');

  expect(document.activeElement).toBe(rows[1]);
});

test('Shift-Tab from a row closes the list and returns to the code', async () => {
  const {view, parent} = setUp(vi.fn().mockResolvedValue({...FOUND, unlisted: THREE_UNLISTED}));
  await openList(view, parent);

  await userEvent.keyboard('{Shift>}{Tab}{/Shift}');

  expect(parent.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(view.contentDOM);
});

test("a touch screen's names keep their centers 24px apart at a phone's width, so a finger can't take two", async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(PHONE.width, PHONE.height);
  await emulateTouchScreen();
  const unlisted = ['a', 'b', 'c', 'd', 'e'].map(cell => ({cell, kind: 'r' as const}));
  const {view, parent} = setUp(vi.fn().mockResolvedValue({...FOUND, unlisted}));
  await openList(view, parent);

  const centers = readNames(parent).map(name => {
    const box = name.getBoundingClientRect();
    return {x: box.left + box.width / 2, y: box.top + box.height / 2};
  });
  const gaps = centers.flatMap((center, index) =>
    centers.slice(index + 1).map(other => Math.hypot(center.x - other.x, center.y - other.y))
  );

  expect(centers).toHaveLength(5);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(MIN_TARGET_SPACING_PX);
});

/*
 * Helpers.
 */

/**
 * Opens the list at the cursor and waits for its rows, the first focused.
 * @sideEffect Focuses the editor and presses Shift-F12.
 */
async function openList(view: EditorView, parent: HTMLElement): Promise<readonly HTMLButtonElement[]> {
  view.focus();
  await userEvent.keyboard('{Shift>}{F12}{/Shift}');
  return vi.waitFor(() => {
    const rows = [...parent.querySelectorAll<HTMLButtonElement>('li button')];
    expect(rows).toHaveLength(FOUND.references.length);
    expect(document.activeElement).toBe(rows[0]);
    return rows;
  });
}

function readNames(parent: HTMLElement): readonly HTMLButtonElement[] {
  return [...parent.querySelectorAll<HTMLButtonElement>('p button')];
}

/** @sideEffect Waits for pending checker microtasks and the editor's next draw. */
async function settleEditor(): Promise<void> {
  await new Promise<void>(resolve => {
    requestAnimationFrame(() => resolve());
  });
}

/** @sideEffect Mounts references over a controllable checker response. */
function setUp(findReferences: CellLanguageService['findReferences'], announce = vi.fn()) {
  const revealReference = vi.fn();
  const revealCell = vi.fn();
  const parent = document.createElement('div');
  document.body.append(parent);
  const service = {findReferences, revealReference, revealCell} as unknown as CellLanguageService;
  const view = new EditorView({
    parent,
    state: EditorState.create({doc: 'speed', extensions: [editorTheme, symbolReferences(service, announce)]})
  });
  onTestFinished(() => {
    if (view.dom.isConnected) {
      view.destroy();
    }
    parent.remove();
  });
  return {view, revealReference, revealCell, parent};
}
