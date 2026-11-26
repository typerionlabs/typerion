import '#/index.css';
import {EditorView} from '@codemirror/view';
import {Provider} from 'react-redux';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {CellEditor} from '#/CellEditor.tsx';
import type * as EditorModule from '#/cellEditorView.ts';
import {createEditorStore} from '#/state/store.ts';
import type {CellEditorLinks} from '#/types/source.ts';

/*
 * Constants.
 */

const LABEL = 'Source of cell early';
const CODE_LANGUAGES = ['ts', 'py', 'r', 'sql'] as const;
const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 844;
const GEOMETRY_TOLERANCE_PX = 0.5;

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
  await page.viewport(PHONE_WIDTH, PHONE_HEIGHT);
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
        cell={{name: 'early', language: 'ts', source: ''}}
        readSource={() => ''}
        problems={[]}
        checkedSource={undefined}
        links={links}
      />
      {CODE_LANGUAGES.map(language => (
        <CellEditor
          key={language}
          cell={{name: language, language, source: ''}}
          readSource={() => ''}
          problems={[]}
          checkedSource={undefined}
          links={links}
        />
      ))}
    </Provider>
  );
  const standIn = screen.getByRole('region', {name: LABEL});
  await expect.element(standIn).toHaveTextContent('Type code, then press Run.');
  await document.fonts.ready;
  const before = CODE_LANGUAGES.map(language =>
    screen
      .getByRole('region', {name: `Source of cell ${language}`})
      .element()
      .closest('[data-cell-editor]')!
      .getBoundingClientRect()
  );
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
  await expect.poll(() => view?.state.doc.toString()).toBe('//y\npasted ');
  expect(sources.at(-1)).toBe('//y\npasted ');
  for (const [index, language] of CODE_LANGUAGES.entries()) {
    const ready = screen.getByRole('textbox', {name: `Source of cell ${language}`});
    await expect.element(ready).toHaveAttribute('aria-placeholder', 'Type code, then press Run.');
    const after = ready.element().closest('[data-cell-editor]')!.getBoundingClientRect();
    expect(Math.abs(after.height - before[index]!.height)).toBeLessThanOrEqual(GEOMETRY_TOLERANCE_PX);
  }
});
