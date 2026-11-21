import '#/index.css';
import {EditorView} from '@codemirror/view';
import type {Cell, ViewShell} from '@typerionlabs/format';
import {Provider} from 'react-redux';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {createEditorStore} from '#/state/store.ts';
import type {CellEditorLinks} from '#/types/source.ts';
import {ViewCellEditors} from '#/ViewCellEditors.tsx';

/*
 * Constants.
 */

const SOURCE = "import {view} from 'typerion:view';";

const SHELL: ViewShell = {html: '<canvas data-view></canvas>', css: 'canvas {}'};

const CELL: Cell = {
  name: 'glow',
  language: 'ts',
  source: SOURCE,
  read: undefined,
  classes: [],
  attributes: [],
  shell: SHELL
};

/** One store for every render, so a rerender keeps the editors mounted. */
const STORE = createEditorStore();

const LINKS: CellEditorLinks = {
  onSourceChange: () => undefined,
  onRun: () => undefined,
  languageService: undefined,
  onViewChange: () => undefined
};

/*
 * Tests.
 */

test("typing in the CSS tab changes the view's CSS and leaves its code alone", async () => {
  const onShellChange = vi.fn<(part: keyof ViewShell, text: string) => void>();
  const onSourceChange = vi.fn<(source: string) => void>();
  const screen = await renderEditors(SHELL, onShellChange, {...LINKS, onSourceChange});

  await userEvent.click(screen.getByText('CSS', {exact: true}));
  const editor = screen.getByRole('textbox', {name: 'CSS shell of cell glow'});
  await expect.element(editor).toBeVisible();
  await userEvent.click(editor);
  await userEvent.keyboard('{ControlOrMeta>}{End}{/ControlOrMeta}x');

  expect(onShellChange).toHaveBeenLastCalledWith('css', `${SHELL.css}x`);
  expect(onSourceChange).not.toHaveBeenCalled();
});

test('a shell saved elsewhere replaces what its editor shows', async () => {
  const onShellChange = vi.fn<(part: keyof ViewShell, text: string) => void>();
  const screen = await renderEditors(SHELL, onShellChange, LINKS);
  const editor = screen.getByRole('textbox', {name: 'HTML shell of cell glow', includeHidden: true});
  await expect.element(editor).toBeInTheDocument();

  const saved = {...SHELL, html: '<div data-view></div>'};
  await screen.rerender(<Editors shell={saved} onShellChange={onShellChange} links={LINKS} />);

  const view = EditorView.findFromDOM(editor.element() as HTMLElement);
  expect(view?.state.doc.toString()).toBe(saved.html);
});

/*
 * Helpers.
 */

async function renderEditors(
  shell: ViewShell,
  onShellChange: (part: keyof ViewShell, text: string) => void,
  links: CellEditorLinks
) {
  await import('#/cellEditorView.ts');
  return render(<Editors shell={shell} onShellChange={onShellChange} links={links} />);
}

function Editors({
  shell,
  onShellChange,
  links
}: {
  shell: ViewShell;
  onShellChange: (part: keyof ViewShell, text: string) => void;
  links: CellEditorLinks;
}) {
  return (
    <Provider store={STORE}>
      <ViewCellEditors
        cell={{...CELL, shell}}
        shell={shell}
        readSource={() => SOURCE}
        problems={[]}
        checkedSource={undefined}
        links={links}
        onShellChange={onShellChange}
      />
    </Provider>
  );
}
