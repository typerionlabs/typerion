import type {Meta, StoryObj} from '@storybook/react-vite';
import {QueryClient} from '@tanstack/react-query';
import {useEffect, useState} from 'react';
import {expect, userEvent, waitFor, within} from 'storybook/test';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createHistoryDraft} from '#/history.fixture.ts';
import type {HistoryDraft} from '#/history.fixture.ts';
import {HistoryPanel} from '#/HistoryPanel.tsx';

/*
 * Constants.
 */

const meta: Meta = {
  title: 'Editor/HistoryPanel',
  component: HistoryPanel,
  parameters: {controls: {disable: true}},
  render: args => <HistoryStory count={args.count as number} />,
  args: {count: 3}
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = {args: {count: 0}, play: openHistory};
export const Few: Story = {play: openHistory};
export const Full: Story = {args: {count: 25}, play: openHistory};
export const Previewing: Story = {
  play: async () => {
    await openHistory();
    await userEvent.click(within(document.body).getAllByRole('button', {name: /^Version,/})[0]!);
    await expect(await within(document.body).findByRole('heading', {name: 'Sampling, step 3'})).toBeVisible();
  }
};
export const JustReverted: Story = {
  play: async context => {
    await Previewing.play!(context);
    await userEvent.click(within(document.body).getByRole('button', {name: 'Revert version'}));
    await expect(
      await within(document.body).findByRole('button', {name: /Version,.*restored/i})
    ).toBeVisible();
  }
};
export const WithoutVersions: Story = {
  render: () => <HistoryStory count={0} capability="absent" />,
  play: async () => {
    await expect(await within(document.body).findByRole('textbox', {name: 'Title'})).toBeVisible();
    await expect(within(document.body).queryByRole('button', {name: 'History'})).toBeNull();
  }
};

/*
 * Components.
 */

function HistoryStory({count, capability = 'present'}: {count: number; capability?: 'present' | 'absent'}) {
  const [fixture, setFixture] = useState<HistoryDraft>();
  const [queryClient] = useState(() => new QueryClient());
  useEffect(() => {
    const owned = {isClosed: false, remove: undefined as (() => Promise<void>) | undefined};
    void createHistoryDraft(count).then(next => {
      owned.remove = async () => {
        await next.store.remove(next.id);
      };
      if (owned.isClosed) {
        void owned.remove?.();
        return;
      }
      if (capability === 'absent') {
        const store = {...next.store, versions: undefined};
        setFixture({...next, store, host: {...next.host, store}});
      } else {
        setFixture(next);
      }
    });
    return () => {
      owned.isClosed = true;
      void owned.remove?.();
      queryClient.clear();
    };
  }, [count, capability, queryClient]);
  if (fixture === undefined) {
    return null;
  }
  return (
    <AppProvider host={fixture.host} queryClient={queryClient}>
      <AppShell currentId={fixture.id}>
        <DraftPage id={fixture.id} />
      </AppShell>
    </AppProvider>
  );
}

/*
 * Helpers.
 */

async function openHistory() {
  const body = within(document.body);
  await body.findByRole('textbox', {name: 'Title'});
  const button = body.queryByRole('button', {name: 'History'});
  if (button !== null) {
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
  } else {
    await userEvent.click(body.getByRole('button', {name: 'More actions'}));
    const item = await body.findByRole('menuitem', {name: 'History'});
    await waitFor(() => expect(item).not.toHaveAttribute('aria-disabled', 'true'));
    await userEvent.click(item);
  }
  await expect(await body.findByRole('heading', {name: 'History'})).toBeVisible();
}
