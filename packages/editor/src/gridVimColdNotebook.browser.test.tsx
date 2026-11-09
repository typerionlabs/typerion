import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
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
const SOURCE = 'name,count\nmilo,1\nsecond,2\nthird,3';
const SETTINGS = {key: 'name', set: [], types: []};

// A separate module scope keeps the real register cold despite the warm integration suites.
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
  'two cold deletions survive canonical Redux metadata cloning and retain both undo steps',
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
        queue: `---\ntyperion: 1\ntitle: Cold queue\nsummary: ''\n---\n\n\`\`\`csv {#observations key=name}\n${SOURCE}\n\`\`\`\n`
      }
    });
    const screen = await render(
      <EditorProvider host={host} queryClient={new QueryClient()}>
        <DraftPage id="queue" />
      </EditorProvider>
    );
    const grid = screen.getByRole('grid', {name: 'Data of cell observations'});
    await expect.element(grid, {timeout: TIMEOUT_MS}).toBeVisible();
    await expect.poll(() => loading.state.requested).toBe(true);
    await userEvent.click(grid.getByRole('gridcell', {name: 'milo', exact: true}));
    await userEvent.keyboard('dddd');
    expect(await readSnapshot(host)).toEqual({source: SOURCE, ...SETTINGS});
    expect(loading.state.actual).toBeUndefined();

    loading.gate.resolve();
    await expect
      .poll(() => readSnapshot(host), {timeout: SOURCE_POLL_TIMEOUT_MS})
      .toEqual({
        source: 'name,count\nthird,3',
        ...SETTINGS
      });
    expect(loading.state.actual?.readVimRegister()).toMatchObject({text: 'second\t2\n', isLinewise: true});
    await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
    await userEvent.keyboard('u');
    await expect
      .poll(() => readSnapshot(host), {timeout: SOURCE_POLL_TIMEOUT_MS})
      .toEqual({
        source: 'name,count\nsecond,2\nthird,3',
        ...SETTINGS
      });
    await userEvent.keyboard('u');
    await expect
      .poll(() => readSnapshot(host), {timeout: SOURCE_POLL_TIMEOUT_MS})
      .toEqual({source: SOURCE, ...SETTINGS});
  },
  TIMEOUT_MS
);

async function readSnapshot(host: ReturnType<typeof createMemoryHost>) {
  const saved = await host.store.open('queue');
  if (saved === undefined) {
    throw new Error('The connected notebook disappeared.');
  }
  const cell = readNotebookFile(saved.text).notebook?.cells[0];
  if (cell?.language !== 'data') {
    throw new Error('The connected data cell did not round-trip.');
  }
  return {source: cell.source, key: cell.key, set: cell.set, types: cell.types};
}
