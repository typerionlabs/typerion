import '#/index.css';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {editorTheme} from '#/editorTheme.ts';
import {symbolReferences} from '#/symbolReferences.ts';
import type {CellLanguageService, SymbolReferences} from '#/types/language.ts';

/*
 * Constants.
 */

const FOUND: SymbolReferences = {
  name: 'speed',
  references: [
    {
      cellName: 'config',
      scope: 'place',
      span: {from: 0, to: 5},
      line: 1,
      text: 'speed',
      match: {from: 0, to: 5}
    },
    {
      cellName: 'use',
      scope: 'place',
      span: {from: 8, to: 13},
      line: 2,
      text: 'speed * 2',
      match: {from: 0, to: 5}
    }
  ],
  unlisted: []
};

/** WCAG 2.5.8's spacing for a target under 24px: no other target's center within 24px of its own. */
const MIN_TARGET_SPACING_PX = 24;

const PHONE = {width: 320, height: 640};

/*
 * Tests.
 */

test("a touch screen's names keep their centers 24px apart at a phone's width, so a finger can't take two", async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(PHONE.width, PHONE.height);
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
