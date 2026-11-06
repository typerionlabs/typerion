import type {Meta, StoryObj} from '@storybook/react-vite';
import {QueryClient} from '@tanstack/react-query';
import {useState} from 'react';
import {within} from 'storybook/test';

import {AppShell} from '#/AppShell.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';

/*
 * Constants.
 */

/** No sandbox serves here, so a run waits. The story shows the editor and its checks. */
const UNSERVED_SANDBOX = 'http://sandbox.localhost:1';

/** The first check loads the checker's WebAssembly, which takes a while. */
const CHECK_TIMEOUT_MS = 30_000;

const meta = {
  component: DraftPage,
  args: {id: SAMPLE_ID},
  parameters: {layout: 'fullscreen', controls: {disable: true}},
  render: args => <DraftStory id={args.id} />
} satisfies Meta<typeof DraftPage>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A two-cell notebook in its shell, once the real checker has answered. */
export const Draft: Story = {
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText('No type errors', {}, {timeout: CHECK_TIMEOUT_MS});
  }
};

/*
 * Components.
 */

function DraftStory({id}: {id: string}) {
  const [queryClient] = useState(() => new QueryClient());
  const [host] = useState(() => createMemoryHost({sandboxOrigin: UNSERVED_SANDBOX}));
  return (
    <EditorProvider host={host} queryClient={queryClient}>
      <AppShell currentId={id}>
        <DraftPage id={id} />
      </AppShell>
    </EditorProvider>
  );
}
