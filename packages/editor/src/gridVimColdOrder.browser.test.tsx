import '#/index.css';
import {Vim} from '@replit/codemirror-vim';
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
import type * as Register from '#/vimRegister.ts';

const TIMEOUT_MS = 60_000;
const SOURCE_POLL_TIMEOUT_MS = 15_000;
const DESTINATION_SOURCE = 'name,count\nreceiver,0';
const ORIGIN_SOURCE = 'name,count\nnewer,2';

const loading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  const state: {requested: boolean; actual: typeof Register | undefined} = {
    requested: false,
    actual: undefined
  };
  return {gate: createDeferred<void>(), state};
});

vi.mock('#/vimRegister.ts', async original => {
  loading.state.requested = true;
  await loading.gate.promise;
  const actual = await original<typeof Register>();
  loading.state.actual = actual;
  return actual;
});

test(
  'cold register commands retain input order across two mounted grids',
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
        order: `---\ntyperion: 1\ntitle: Cold register order\nsummary: ''\n---\n\n\`\`\`csv {#destination key=name}\n${DESTINATION_SOURCE}\n\`\`\`\n\n\`\`\`csv {#origin key=name}\n${ORIGIN_SOURCE}\n\`\`\`\n`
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
    await expect.poll(() => loading.state.requested).toBe(true);
    const LINEWISE = true;
    Vim.getRegisterController().pushText(undefined, 'yank', 'older\t1\n', LINEWISE);
    await userEvent.click(origin.getByRole('gridcell', {name: 'newer', exact: true}));
    await userEvent.keyboard('yy');
    await userEvent.click(destination.getByRole('gridcell', {name: 'receiver', exact: true}));
    await userEvent.keyboard('p');
    expect(await readSources(host)).toEqual([DESTINATION_SOURCE, ORIGIN_SOURCE]);
    expect(loading.state.actual).toBeUndefined();
    loading.gate.resolve();

    await expect
      .poll(() => {
        const register = loading.state.actual?.readVimRegister();
        return register === undefined ? undefined : parsePastedText(register.text);
      })
      .toEqual([['newer', '2']]);
    await expect
      .poll(() => readSources(host), {timeout: SOURCE_POLL_TIMEOUT_MS})
      .toEqual(['name,count\nreceiver,0\nnewer,2', ORIGIN_SOURCE]);
    await userEvent.keyboard('u');
    await expect
      .poll(() => readSources(host), {timeout: SOURCE_POLL_TIMEOUT_MS})
      .toEqual([DESTINATION_SOURCE, ORIGIN_SOURCE]);
  },
  TIMEOUT_MS
);

/** @sideEffect Reads the saved notebook. */
async function readSources(host: ReturnType<typeof createMemoryHost>) {
  const saved = await host.store.open('order');
  if (saved === undefined) {
    throw new Error('The connected notebook disappeared.');
  }
  const notebook = readNotebookFile(saved.text).notebook;
  if (notebook === undefined || notebook.cells.some(cell => cell.language !== 'data')) {
    throw new Error('The connected data cells did not round-trip.');
  }
  return notebook.cells.map(cell => cell.source);
}
