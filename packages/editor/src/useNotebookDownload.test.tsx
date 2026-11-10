import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {useState} from 'react';
import {beforeEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {downloadNotebookText} from '#/lib/notebookDownload.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {useNotebookDownload} from '#/useNotebookDownload.tsx';

vi.mock('#/lib/notebookDownload.ts', () => ({downloadNotebookText: vi.fn()}));

beforeEach(() => vi.mocked(downloadNotebookText).mockReset());

test('download reads and serializes the latest notebook when its frame action is chosen', async () => {
  const notebook = readFixture();
  const readNotebook = vi.fn(() => notebook);
  const screen = await render(<DownloadPage readNotebook={readNotebook} />);
  expect(readNotebook).not.toHaveBeenCalled();
  const edited = {...notebook, title: 'The latest title'};
  readNotebook.mockReturnValue(edited);

  await screen.getByRole('button', {name: 'More actions'}).click();
  await screen.getByRole('menuitem', {name: 'Download', exact: true}).click();

  await vi.waitFor(() => expect(downloadNotebookText).toHaveBeenCalledOnce());
  expect(readNotebook).toHaveBeenCalledOnce();
  const [text, title] = vi.mocked(downloadNotebookText).mock.calls[0]!;
  expect(readNotebookFile(text).notebook).toEqual(edited);
  expect(title).toBe(edited.title);
});

test('a refused download keeps its real error dialog and can be retried after closing it', async () => {
  vi.mocked(downloadNotebookText).mockImplementationOnce(() => {
    throw new Error('The browser refused the download.');
  });
  const screen = await render(<DownloadPage readNotebook={() => readFixture()} />);
  const trigger = screen.getByRole('button', {name: 'More actions'});
  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Download', exact: true}).click();

  await expect.element(screen.getByRole('dialog', {name: 'Couldn’t download this notebook'})).toBeVisible();
  await expect.element(screen.getByText('The browser refused the download.')).toBeVisible();
  await screen.getByRole('button', {name: 'Close', exact: true}).click();
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Download', exact: true}).click();
  await vi.waitFor(() => expect(downloadNotebookText).toHaveBeenCalledTimes(2));
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

function DownloadPage({readNotebook}: {readNotebook: () => Notebook}) {
  const [host] = useState(() => createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}));
  const [queryClient] = useState(() => new QueryClient());
  return (
    <EditorProvider host={host} queryClient={queryClient}>
      <DownloadFrame readNotebook={readNotebook} />
    </EditorProvider>
  );
}

function DownloadFrame({readNotebook}: {readNotebook: () => Notebook}) {
  const download = useNotebookDownload(readNotebook);
  return (
    <div style={{width: 420}}>
      <PageFrame title="Notebook" actions={[download.action]}>
        {download.dialog}
      </PageFrame>
    </div>
  );
}

function readFixture(): Notebook {
  const parsed = readNotebookFile(`---
typerion: 1
title: 'Download this'
summary: ''
---

\`\`\`ts {#value}
export const value = 7;
\`\`\`
`);
  if (parsed.notebook === undefined) {
    throw new Error('The download fixture needs a readable notebook.');
  }
  return parsed.notebook;
}
