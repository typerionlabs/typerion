import {EditorView} from '@codemirror/view';
import type {Cell} from '@typerionlabs/format';
import {Provider} from 'react-redux';
import {expect} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {CellEditor} from '#/CellEditor.tsx';
import {CellView} from '#/CellView.tsx';
import {IDLE_AUTHORING, IDLE_LINKS} from '#/fixableCell.fixture.tsx';
import {IDLE_RUN} from '#/runStates.ts';
import {ReadyRuntime} from '#/runtimeLoad.fixture.tsx';
import {createEditorStore} from '#/state/store.ts';
import {ViewCellEditors} from '#/ViewCellEditors.tsx';

/*
 * Constants.
 */

const OUTPUT_HEIGHT_PX = 280;
const CELL_WIDTH_PX = 1100;
const VIEW_SHELL = {html: '<div data-view></div>', css: 'div {}'};

/*
 * Helpers.
 */

/** @sideEffect Renders an editor beside taller output, measuring the cell before mounting its source. */
export async function renderTallCell(mode: 'ts' | 'md' | 'view') {
  const language = mode === 'md' ? 'md' : 'ts';
  const source =
    language === 'ts' ? 'const first = 1;\nexport const last = 2;' : '## Results\n\nThe last line.';
  const cell: Cell = {
    name: 'tall',
    language,
    source,
    read: undefined,
    classes: [],
    attributes: [],
    shell: mode === 'view' ? VIEW_SHELL : undefined
  };
  const store = createEditorStore();
  const draw = (surface: 'empty' | 'editor') => (
    <Provider store={store}>
      <ReadyRuntime>
        <div style={{containerType: 'inline-size', containerName: 'article', width: CELL_WIDTH_PX}}>
          <CellView
            cell={cell}
            notebookExports={undefined}
            problems={[]}
            run={{...IDLE_RUN, status: 'finished', completedRevision: 1}}
            runBlock={undefined}
            edits="unedited"
            view={<div style={{height: OUTPUT_HEIGHT_PX}}>Tall output</div>}
            figure={undefined}
            links={IDLE_LINKS}
            authoring={IDLE_AUTHORING}
            onStop={() => undefined}
            onControlChange={() => undefined}
            onInspectValue={async () => undefined}
            renderSource={links => {
              if (surface === 'empty') {
                return undefined;
              }
              if (mode === 'view') {
                return (
                  <ViewCellEditors
                    cell={{...cell, shell: VIEW_SHELL}}
                    shell={VIEW_SHELL}
                    readSource={() => source}
                    problems={[]}
                    checkedSource={undefined}
                    links={links}
                    onShellChange={() => undefined}
                  />
                );
              }
              return (
                <CellEditor
                  cell={cell}
                  readSource={() => source}
                  problems={[]}
                  checkedSource={undefined}
                  links={links}
                />
              );
            }}
          />
        </div>
      </ReadyRuntime>
    </Provider>
  );
  const screen = await render(draw('empty'));
  if (language === 'md') {
    await userEvent.click(screen.getByRole('button', {name: 'Edit text of cell tall'}));
    await expect
      .element(screen.getByRole('button', {name: 'Finish editing text of cell tall'}))
      .toBeVisible();
    await expect.element(screen.getByRole('heading', {name: 'Results', exact: true})).toBeVisible();
  }
  await document.fonts.ready;
  const article = screen.getByRole('article', {name: 'Cell tall'}).element();
  const height = article.getBoundingClientRect().height;
  await screen.rerender(draw('editor'));
  const content = screen.getByRole('textbox', {name: 'Source of cell tall'});
  await expect.element(content).toBeVisible();
  const view = EditorView.findFromDOM(content.element() as HTMLElement)!;
  article.scrollIntoView({block: 'center'});
  const body = article.querySelector(':scope > div')!.firstElementChild!;
  return {article, body, height, source, view};
}
