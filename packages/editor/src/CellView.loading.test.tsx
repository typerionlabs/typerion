import '#/index.css';
import type {RunLoading} from '@typerionlabs/runtime/schemas';
import {announce} from '@typerionlabs/ui';
import {Provider} from 'react-redux';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {holdViewport} from '#/cellHeader.fixture.tsx';
import {CellView} from '#/CellView.tsx';
import {IDLE_AUTHORING, IDLE_LINKS} from '#/fixableCell.fixture.tsx';
import {observeDeferredSpeech, recordLiveSpeech} from '#/liveSpeech.fixture.ts';
import {createRunLoading} from '#/runLoading.ts';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {ReadyRuntime} from '#/runtimeLoad.fixture.tsx';
import {createEditorStore} from '#/state/store.ts';

const DESKTOP_PX = {width: 1280, height: 900};

/*
 * Tests.
 */

test.each([DESKTOP_PX, {width: 390, height: 844}])(
  'loading hints keep the output and paragraph fixed on every frame at $width px',
  async viewport => {
    await holdViewport(viewport);
    const store = createEditorStore();
    const view = (run: CellRun) => (
      <Provider store={store}>
        <CellView
          cell={{name: 'empty', language: 'py', source: ''}}
          notebookExports={undefined}
          renderSource={() => undefined}
          links={IDLE_LINKS}
          problems={[]}
          run={run}
          runBlock={undefined}
          edits="unedited"
          view={undefined}
          figure={undefined}
          authoring={IDLE_AUTHORING}
          onStop={() => undefined}
          onControlChange={() => undefined}
          onInspectValue={async () => undefined}
        />
      </Provider>
    );
    const screen = await render(view(IDLE_RUN), {wrapper: ReadyRuntime});
    await document.fonts.ready;
    const output = screen.getByRole('region', {name: 'Output of cell empty'}).element();
    const readBoxes = () => ({
      output: output.getBoundingClientRect().toJSON(),
      paragraph: output.querySelector('p:not([aria-hidden])')!.getBoundingClientRect().toJSON()
    });
    const before = readBoxes();
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    announce('Ready.');
    await observeDeferredSpeech();
    const speech = recordLiveSpeech();
    onTestFinished(speech.stop);
    const phases: readonly (RunLoading | undefined)[] = [
      undefined,
      {phase: 'engine-download', language: 'Python'},
      {phase: 'engine-start', language: 'Python'},
      {phase: 'packages', names: ['numpy', 'pandas', 'scipy', 'six', 'pint']},
      {
        phase: 'wheel-download',
        name: 'a-package-with-an-unusually-long-name'.repeat(5),
        completed: 0,
        total: 5
      },
      {phase: 'wheel-download', name: 'pint', completed: 1, total: 5},
      {phase: 'wheel-download', name: 'pint', completed: 2, total: 5},
      {phase: 'wheel-install', name: 'pint', completed: 0, total: 5},
      undefined
    ];
    for (const loading of phases) {
      await screen.rerender(view({...IDLE_RUN, status: 'running', loading: createRunLoading(loading)}));
      await observeDeferredSpeech();
      for (const _frame of [0, 1, 2]) {
        await new Promise<number>(resolve => requestAnimationFrame(resolve));
        expect(readBoxes()).toEqual(before);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(viewport.width);
      }
      if (loading?.phase === 'packages') {
        expect(output.getAttribute('aria-describedby')).not.toBeNull();
        expect(document.getElementById(output.getAttribute('aria-describedby')!)?.textContent).toContain(
          'Loading numpy, pandas, scipy, six, pint…'
        );
      }
    }
    expect(speech.read().filter(words => words === 'Cell empty. Downloading pint…')).toEqual([
      'Cell empty. Downloading pint…'
    ]);
    expect(speech.read().some(words => /of 5/.test(words))).toBe(false);
    expect(speech.read().some(words => words === 'Cell empty. Installing pint…')).toBe(false);
    await screen.rerender(view({...IDLE_RUN, status: 'finished'}));
    await settleRender();
    expect(readBoxes()).toEqual(before);
    await screen.rerender(
      view({
        ...IDLE_RUN,
        status: 'running',
        exports: [{name: 'answer', preview: '42'}],
        loading: createRunLoading({phase: 'engine-download', language: 'Python'})
      })
    );
    expect(output.querySelector('p:not([aria-hidden])')).toBeNull();
  }
);

/*
 * Helpers.
 */

async function settleRender(): Promise<void> {
  for (const _frame of [0, 1]) {
    await new Promise<number>(resolve => requestAnimationFrame(resolve));
  }
}
