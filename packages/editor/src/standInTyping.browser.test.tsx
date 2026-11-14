import '#/index.css';
import {EditorView} from '@codemirror/view';
import {Provider} from 'react-redux';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {CellEditor} from '#/CellEditor.tsx';
import type * as EditorModule from '#/cellEditorView.ts';
import {createEditorStore} from '#/state/store.ts';
import type {CellEditorLinks} from '#/types/source.ts';

/*
 * Constants.
 */

const SOURCE = 'const a = 1;';
const LABEL = 'Source of cell early';

const editorLoading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  return {gate: createDeferred<void>()};
});

vi.mock('#/cellEditorView.ts', async original => {
  await editorLoading.gate.promise;
  return original<typeof EditorModule>();
});

/*
 * Tests.
 */

test('keys and a paste typed into the stand-in land in the editor once it loads', async () => {
  onTestFinished(() => editorLoading.gate.resolve());
  const sources: string[] = [];
  const links: CellEditorLinks = {
    onSourceChange: source => sources.push(source),
    onRun: () => undefined,
    languageService: undefined,
    onViewChange: () => undefined
  };
  const screen = await render(
    <Provider store={createEditorStore()}>
      <CellEditor
        cell={{name: 'early', language: 'ts', source: SOURCE}}
        readSource={() => SOURCE}
        problems={[]}
        checkedSource={undefined}
        links={links}
      />
    </Provider>
  );
  const standIn = screen.getByRole('region', {name: LABEL});
  await userEvent.click(standIn);
  await userEvent.keyboard('//x{Backspace}y{Enter}');
  const paste = new ClipboardEvent('paste', {
    clipboardData: new DataTransfer(),
    bubbles: true,
    cancelable: true
  });
  paste.clipboardData?.setData('text/plain', 'pasted ');
  standIn.element().dispatchEvent(paste);
  expect(paste.defaultPrevented).toBe(true);
  editorLoading.gate.resolve();

  const editor = screen.getByRole('textbox', {name: LABEL});
  await expect.element(editor).toHaveFocus();
  const view = EditorView.findFromDOM(editor.element() as HTMLElement);
  await expect.poll(() => view?.state.doc.toString()).toBe(`//y\npasted ${SOURCE}`);
  expect(sources.at(-1)).toBe(`//y\npasted ${SOURCE}`);
});
