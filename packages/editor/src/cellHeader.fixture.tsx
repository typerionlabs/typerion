import type {RuntimeLoad} from '@typerionlabs/runtime';
import {Provider} from 'react-redux';
import {onTestFinished} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {CellView} from '#/CellView.tsx';
import {IDLE_AUTHORING, IDLE_LINKS} from '#/fixableCell.fixture.tsx';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {RuntimeAt} from '#/runtimeLoad.fixture.tsx';
import {createEditorStore} from '#/state/store.ts';

/*
 * Constants.
 */

/** A 320 px phone, the narrowest width the page is laid out for. */
export const PHONE_PX = {width: 320, height: 720};

/** A run that finished, whose status is a timing. */
export const RAN_RUN = {...IDLE_RUN, status: 'finished', durationMs: 1234} as const satisfies CellRun;

export const LONG_CELL_NAME = 'planets-and-their-moons-measured-over-a-year';

/** A phone's page, 320 px, less its gutters: the narrowest a cell's header gets. */
const NARROWEST_HEADER_PX = 288;

/*
 * Helpers.
 */

/** @sideEffect Resizes the test page until the test ends. */
export async function holdViewport(size: {width: number; height: number}): Promise<void> {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(size.width, size.height);
}

/**
 * A cell's header, long-named unless said, at the narrowest a phone's page lays it out, with its
 * exports badge. Given `onRevealCellError`, a status that waits on a cell goes to it.
 */
export async function renderPhoneHeader(
  run: CellRun,
  name: string = LONG_CELL_NAME,
  load: RuntimeLoad = 'ready',
  onRevealCellError?: (cellName: string) => void,
  turn: 'queued' | 'not queued' = 'not queued'
) {
  const cell = {name, language: 'ts' as const, source: 'export const a = 1;'};
  const screen = await render(
    <div style={{width: `${NARROWEST_HEADER_PX}px`}}>
      <Provider store={createEditorStore()}>
        <RuntimeAt load={load}>
          <CellView
            cell={cell}
            notebookExports={{names: [], importText: undefined}}
            renderSource={() => undefined}
            links={IDLE_LINKS}
            problems={[]}
            onRevealCellError={onRevealCellError}
            run={run}
            turn={turn}
            runBlock={undefined}
            edits="unedited"
            renderView={undefined}
            figure={undefined}
            authoring={IDLE_AUTHORING}
            onStop={() => undefined}
            onControlChange={() => undefined}
            onInspectValue={async () => undefined}
          />
        </RuntimeAt>
      </Provider>
    </div>
  );
  const header = screen.container.querySelector('header');
  if (header === null) {
    throw new Error('The cell drew no header.');
  }
  return {screen, header};
}
