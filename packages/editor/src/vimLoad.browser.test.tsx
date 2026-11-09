import '#/index.css';
import {EditorView} from '@codemirror/view';
import {getCM, Vim} from '@replit/codemirror-vim';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import {parsePastedText} from '@typerionlabs/format/data';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {DraftPage} from '#/DraftPage.tsx';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import type * as Bindings from '#/vimBindings.ts';
import type * as Register from '#/vimRegister.ts';

const TIMEOUT_MS = 60_000;
const SOURCE_POLL_TIMEOUT_MS = 15_000;
const DESTINATION_SOURCE = 'name,count\nreceiver,0';
const ORIGIN_SOURCE = 'name,count\nolder,2';
const NATIVE_SOURCE = '//newer\t3';

const loading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  const state = {requested: false, bindingsLoaded: false};
  return {gate: createDeferred<void>(), state};
});

vi.mock('#/vimRegister.ts', async original => {
  loading.state.requested = true;
  await loading.gate.promise;
  return original<typeof Register>();
});

vi.mock('#/vimBindings.ts', async original => {
  const actual = await original<typeof Bindings>();
  loading.state.bindingsLoaded = true;
  return actual;
});

test(
  'native Vim waits for cold register work and preserves the latest accepted yank',
  async () => {
    const previous = localStorage.getItem('typerion:key-bindings');
    localStorage.setItem('typerion:key-bindings', 'vim');
    onTestFinished(() => {
      loading.gate.resolve();
      if (previous === null) {
        localStorage.removeItem('typerion:key-bindings');
      } else {
        localStorage.setItem('typerion:key-bindings', previous);
      }
    });
    const host = createMemoryHost({
      sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
      notebooks: {
        order: `---\ntyperion: 1\ntitle: Native register order\nsummary: ''\n---\n\n\`\`\`csv {#destination key=name}\n${DESTINATION_SOURCE}\n\`\`\`\n\n\`\`\`csv {#origin key=name}\n${ORIGIN_SOURCE}\n\`\`\`\n\n\`\`\`ts {#native}\n${NATIVE_SOURCE}\n\`\`\`\n`
      }
    });
    const screen = await render(
      <EditorProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="order" />
      </EditorProvider>
    );
    const destination = screen.getByRole('grid', {name: 'Data of cell destination'});
    const origin = screen.getByRole('grid', {name: 'Data of cell origin'});
    await expect.element(destination, {timeout: TIMEOUT_MS}).toBeVisible();
    await expect.element(origin, {timeout: TIMEOUT_MS}).toBeVisible();
    await expect.poll(() => loading.state.requested && loading.state.bindingsLoaded).toBe(true);
    const content = screen.getByRole('textbox', {name: 'Source of cell native'});
    await expect.element(content, {timeout: TIMEOUT_MS}).toBeVisible();
    const element = content.element();
    if (!(element instanceof HTMLElement)) {
      throw new Error('The real native editor did not mount.');
    }
    const native = EditorView.findFromDOM(element);
    if (native === null) {
      throw new Error('The mounted source must be a real CodeMirror editor.');
    }
    const nativeSource = native.state.doc.toString();
    const nativeAt = nativeSource.indexOf(NATIVE_SOURCE);
    expect(nativeAt).toBeGreaterThanOrEqual(0);

    await userEvent.click(origin.getByRole('gridcell', {name: 'older', exact: true}));
    await userEvent.keyboard('yy');
    expect(getCM(native)).toBeNull();
    await expect.element(content).toHaveAttribute('contenteditable', 'false');
    native.focus();
    native.dispatch({selection: {anchor: nativeAt}});
    await userEvent.keyboard('i');
    expect(native.state.doc.toString()).toBe(nativeSource);
    await userEvent.click(destination.getByRole('gridcell', {name: 'receiver', exact: true}));
    await userEvent.keyboard('p');
    expect(await readSources(host)).toEqual([DESTINATION_SOURCE, ORIGIN_SOURCE]);
    loading.gate.resolve();

    const firstPaste = 'name,count\nreceiver,0\nolder,2';
    await expect
      .poll(() => readSources(host), {timeout: SOURCE_POLL_TIMEOUT_MS})
      .toEqual([firstPaste, ORIGIN_SOURCE]);
    await expect.poll(() => getCM(native) !== null).toBe(true);
    native.focus();
    native.dispatch({selection: {anchor: nativeAt}});
    await userEvent.keyboard('{Escape}yy');
    expect(parsePastedText(Vim.getRegisterController().getRegister().toString())).toEqual([['//newer', '3']]);
    await userEvent.click(destination.getByRole('gridcell', {name: 'receiver', exact: true}));
    await userEvent.keyboard('p');
    await expect
      .poll(() => readSources(host), {timeout: SOURCE_POLL_TIMEOUT_MS})
      .toEqual(['name,count\nreceiver,0\n//newer,3\nolder,2', ORIGIN_SOURCE]);
    expect(native.state.doc.toString()).toBe(nativeSource);
    await userEvent.keyboard('u');
    await expect
      .poll(() => readSources(host), {timeout: SOURCE_POLL_TIMEOUT_MS})
      .toEqual([firstPaste, ORIGIN_SOURCE]);
    await userEvent.keyboard('u');
    await expect
      .poll(() => readSources(host), {timeout: SOURCE_POLL_TIMEOUT_MS})
      .toEqual([DESTINATION_SOURCE, ORIGIN_SOURCE]);
  },
  TIMEOUT_MS
);

/** @sideEffect Reads the saved data cells. */
async function readSources(host: ReturnType<typeof createMemoryHost>) {
  const saved = await host.store.open('order');
  if (saved === undefined) {
    throw new Error('The connected notebook disappeared.');
  }
  const notebook = readNotebookFile(saved.text).notebook;
  if (notebook === undefined) {
    throw new Error('The connected notebook did not round-trip.');
  }
  return notebook.cells.filter(cell => cell.language === 'data').map(cell => cell.source);
}
