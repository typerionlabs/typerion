import '#/index.css';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {classHighlighter} from '@lezer/highlight';
import {expect, onTestFinished, test, vi} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {cursorHover, languageHover} from '#/languageFeatures.ts';
import type {CellLanguageService, PackageHover} from '#/types/language.ts';

/*
 * Constants.
 */

const HOVER = {from: 0, to: 5, markdown: 'Speed documentation', hasDefinition: true};
const POINTER_SETTLE_MS = 1000;

/*
 * Tests.
 */

test('a touch selection keeps its actions when a compatibility mouse rests over the word', async () => {
  const pending = createDeferred<PackageHover | undefined>();
  const hover = vi
    .fn<CellLanguageService['hover']>()
    .mockImplementationOnce(() => pending.promise)
    .mockImplementation(() => {
      pending.resolve(undefined);
      return Promise.resolve(HOVER);
    });
  const service = {hover} as unknown as CellLanguageService;
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: 'speed',
      extensions: [
        languageHover(service, classHighlighter, vi.fn(), 'symbols'),
        cursorHover(service, classHighlighter, vi.fn(), 'symbols')
      ]
    })
  });
  onTestFinished(() => {
    vi.useRealTimers();
    view.destroy();
    parent.remove();
  });
  view.focus();
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  await userEvent.hover(view.contentDOM, {position: {x: 12, y: 8}});
  view.dispatch({selection: {anchor: 0, head: 5}, userEvent: 'select.pointer'});
  await vi.advanceTimersByTimeAsync(POINTER_SETTLE_MS);
  pending.resolve(HOVER);
  vi.useRealTimers();
  await expect.poll(() => parent.querySelector('.cm-tooltip:not(.cm-tooltip-hover)')).not.toBeNull();

  for (const name of ['Go to definition', 'Find references', 'Rename…']) {
    await expect.element(page.getByRole('button', {name, exact: true})).toBeVisible();
  }
  expect(parent.querySelector('.cm-tooltip-hover')).toBeNull();
});
