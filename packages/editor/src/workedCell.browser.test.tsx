import {Provider} from 'react-redux';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {checkLanded, notebookOpened} from '#/state/cells.ts';
import {createEditorStore} from '#/state/store.ts';
import type {EditorStore} from '#/state/store.ts';
import type {NotebookMode} from '#/types/chrome.ts';
import {useWorkedCell} from '#/workedCell.ts';

vi.mock('#/lib/connection.ts', () => ({readConnectionSpeed: () => 'fast'}));

/*
 * Constants.
 */

const CHECKED = {kind: 'checked', errorCount: 0, notebookProblem: undefined, checkMs: undefined} as const;

/*
 * Tests.
 */

test.each([
  ['edit', ['plot', 'plot']],
  ['read', []]
] as const)('in %s mode, focus and an edit pick %j', async (mode, picked) => {
  const store = createEditorStore();
  store.dispatch(notebookOpened(['plot']));
  landCheck(store, 'library(dplyr)');
  const onPick = vi.fn();
  const screen = await render(<WorkedCell store={store} mode={mode} onPick={onPick} />);

  screen.getByLabelText('Source of cell plot').element().focus();
  await vi.waitFor(() =>
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Source of cell plot')
  );
  landCheck(store, 'library(dplyr)\nlibrary(ggplot2)');
  // A frame for the effects to settle, so an empty list means nothing was picked, not nothing yet.
  await new Promise(resolve => requestAnimationFrame(resolve));

  await vi.waitFor(() => expect(onPick.mock.calls.map(([cellName]) => cellName)).toEqual(picked));
});

/*
 * Helpers.
 */

/** A focusable stand-in for a cell's source editor, under the hook it drives. */
function WorkedCell({
  store,
  mode,
  onPick
}: {
  store: EditorStore;
  mode: NotebookMode;
  onPick: (cellName: string) => void;
}) {
  return (
    <Provider store={store}>
      <Picker mode={mode} onPick={onPick} />
      <div className="cm-content" aria-label="Source of cell plot" tabIndex={0} />
    </Provider>
  );
}

function Picker({mode, onPick}: {mode: NotebookMode; onPick: (cellName: string) => void}) {
  useWorkedCell(mode, onPick);
  return null;
}

/** @sideEffect Dispatches a check of `source` for cell `plot`. */
function landCheck(store: EditorStore, source: string): void {
  store.dispatch(
    checkLanded({cells: {plot: {problems: [], source}}, summary: CHECKED, valueExports: undefined})
  );
}
