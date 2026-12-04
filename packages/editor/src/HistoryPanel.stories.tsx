import type {Meta, StoryObj} from '@storybook/react-vite';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import {StatusDot} from '@typerionlabs/ui';
import axe from 'axe-core';
import {useEffect, useState} from 'react';
import {expect, userEvent, waitFor, within} from 'storybook/test';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createHistoryDraft} from '#/history.fixture.ts';
import type {HistoryDraft} from '#/history.fixture.ts';
import {createHistoryCapacityDraft, HISTORY_CAPACITY} from '#/historyCapacity.fixture.ts';
import {HistoryMarkerContents} from '#/HistoryMarkerContents.fixture.tsx';
import {HistoryPanel} from '#/HistoryPanel.tsx';
import type {HistoryVersionSlotProps} from '#/types/draftActions.ts';
import type {NotebookVersion} from '#/types/host.ts';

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
export const Full: Story = {args: {count: HISTORY_CAPACITY}, play: openHistory};
export const DayGroups: Story = {
  render: () => <HistoryStory count={4} decoration="day-groups" />,
  play: openHistory
};
export const ActorAndMarker: Story = {
  render: () => <HistoryStory count={3} decoration="labelled" />,
  play: async () => {
    await openHistory();
    await expect((await within(document.body).findAllByText('Agent'))[0]!).toBeVisible();
    await expect(
      within(document.body).getByRole('button', {name: /^Version,.*Agent Published/})
    ).toBeVisible();
    await expect(within(document.body).getByRole('button', {name: /^Current draft Published/})).toBeVisible();
    await waitFor(() => expect(document.querySelector('[role="tooltip"][data-exiting]')).toBeNull());
    await expect(
      (await axe.run(document.body, {rules: {'label-content-name-mismatch': {enabled: true}}})).violations
    ).toEqual([]);
  }
};
export const Hovered: Story = {
  play: async () => {
    await openHistory();
    await userEvent.hover(within(document.body).getAllByRole('button', {name: /^Version,/})[0]!);
  }
};
export const KeyboardFocused: Story = {
  play: async () => {
    await openHistory();
    await userEvent.tab();
    within(document.body)
      .getAllByRole('button', {name: /^Version,/})[0]!
      .focus();
    await expect(within(document.body).getAllByRole('button', {name: /^Version,/})[0]!).toHaveFocus();
  }
};
export const Previewing: Story = {
  play: async () => {
    await openPreview();
    await expect(await within(document.body).findByRole('heading', {name: 'Sampling, step 3'})).toBeVisible();
  }
};
export const Restoring: Story = {
  render: () => <HistoryStory count={3} restore="pending" />,
  play: async () => {
    const button = await restorePreview();
    await expect(button).toHaveAttribute('aria-busy', 'true');
  }
};
export const RestoreComplete: Story = {
  render: () => <HistoryStory count={3} restore="complete" />,
  play: async () => {
    const button = await restorePreview();
    await waitFor(() => expect(button).toBeDisabled());
  }
};
export const LoadingPreview: Story = {
  render: () => <HistoryStory count={3} source="pending" />,
  play: async () => {
    await openPreview();
    const button = within(document.body).getByRole('button', {name: 'Restore this version'});
    await expect(button).toBeDisabled();
  }
};
export const UnavailablePreview: Story = {
  render: () => <HistoryStory count={3} source="refused" />,
  play: async () => {
    await openPreview();
    await expect(await within(document.body).findByRole('alert')).toBeVisible();
  }
};
export const LongPreview: Story = {
  render: () => <HistoryStory count={3} source="long" />,
  play: async () => {
    await openPreview();
    await expect(await within(document.body).findByRole('heading', {level: 4})).toBeVisible();
  }
};
export const JustReverted: Story = {
  name: 'Saved after restore',
  play: async context => {
    await Previewing.play!(context);
    await userEvent.click(within(document.body).getByRole('button', {name: 'Restore this version'}));
    await expect(await within(document.body).findByRole('button', {name: 'Current draft'})).toBeVisible();
    const row = within(document.body).getAllByRole('button', {name: /^Version,/})[0]!;
    await expect(row).not.toHaveTextContent(/Restored|·/);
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

function HistoryStory({
  count,
  capability = 'present',
  source = 'ready',
  decoration = 'plain',
  restore = 'ready'
}: {
  count: number;
  capability?: 'present' | 'absent';
  source?: 'ready' | 'pending' | 'refused' | 'long';
  decoration?: 'plain' | 'labelled' | 'day-groups';
  restore?: 'ready' | 'pending' | 'complete';
}) {
  const [fixture, setFixture] = useState<HistoryDraft>();
  const [queryClient] = useState(() => new QueryClient());
  useEffect(() => {
    const owned = {isClosed: false, remove: undefined as (() => Promise<void>) | undefined};
    const creating = count === HISTORY_CAPACITY ? createHistoryCapacityDraft() : createHistoryDraft(count);
    void creating.then(next => {
      owned.remove = async () => {
        await next.store.remove(next.id);
      };
      const versions = next.store.versions!;
      if (restore !== 'ready') {
        const progress = {hasSaved: false};
        const store: HistoryDraft['store'] = {
          ...next.store,
          versions: {
            ...versions,
            list: (...args) => (progress.hasSaved ? new Promise(() => {}) : versions.list(...args)),
            revert: async (...args) => {
              if (restore === 'pending') {
                return new Promise(() => {});
              }
              const answer = await versions.revert(...args);
              progress.hasSaved = answer.kind === 'saved';
              return answer;
            }
          }
        };
        next = {...next, store, host: {...next.host, store}};
      }
      if (decoration !== 'plain') {
        const store: HistoryDraft['store'] = {
          ...next.store,
          versions: {
            ...versions,
            list: async (...args) => {
              const answer = await versions.list(...args);
              if (answer.kind !== 'ok') {
                return answer;
              }
              const value =
                decoration === 'day-groups'
                  ? prepareDayGroupVersions(answer.value)
                  : answer.value.map(version => ({...version, displayLabel: 'Agent'}));
              return {kind: 'ok', value};
            }
          }
        };
        next = {
          ...next,
          store,
          host: {
            ...next.host,
            store,
            slots: {
              historyVersionStatus: decoration === 'day-groups' ? DayGroupStatus : StoryMarker,
              historyVersionMarker: {
                checkHasColumn: () => true,
                render: ({versionId}) => {
                  if (decoration === 'day-groups' || versionId === '3') {
                    return (
                      <HistoryMarkerContents
                        label={decoration === 'day-groups' ? 'Cloud' : 'Retained copy'}
                      />
                    );
                  }
                  return undefined;
                }
              }
            }
          }
        };
      }
      if (source !== 'ready') {
        const store: HistoryDraft['store'] = {
          ...next.store,
          versions: {
            ...versions,
            read: async (...args) => {
              if (source === 'pending') {
                return new Promise(() => {});
              }
              if (source === 'refused') {
                return {
                  kind: 'refused',
                  message: 'This version is no longer available. Close History and try again.'
                };
              }
              const answer = await versions.read(...args);
              if (answer.kind !== 'ok' || answer.value === undefined) {
                return answer;
              }
              const notebook = readNotebookFile(answer.value).notebook!;
              return {
                kind: 'ok',
                value: writeNotebookFile({
                  ...notebook,
                  title: 'A notebook title that fills a narrow panel '.repeat(4),
                  cells: notebook.cells.map(cell => ({...cell, name: 'long-cell-name-'.repeat(12)}))
                })
              };
            }
          }
        };
        next = {...next, store, host: {...next.host, store}};
      }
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
  }, [count, capability, source, decoration, restore, queryClient]);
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

function StoryMarker({versionId}: HistoryVersionSlotProps) {
  return versionId === undefined || versionId === '3' ? (
    <StatusDot tone="accent" label="Published. The version readers can open now." />
  ) : undefined;
}

function DayGroupStatus({versionId}: HistoryVersionSlotProps) {
  return versionId === '1' || versionId === '3' ? (
    <StatusDot tone="accent" label="Published. The version readers can open now." />
  ) : undefined;
}

/*
 * Helpers.
 */

/** @sideEffect Reads the clock for same-day and earlier-day History examples. */
function prepareDayGroupVersions(versions: readonly NotebookVersion[]): readonly NotebookVersion[] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const minuteMs = 60_000;
  const earlierDay = now.getDate() - 2;
  const capturedAt = [
    new Date(now.getFullYear(), now.getMonth(), earlierDay, 10, 21).getTime(),
    new Date(now.getFullYear(), now.getMonth(), earlierDay, 22, 21).getTime(),
    Math.max(today, now.getTime() - 16 * minuteMs),
    now.getTime()
  ];
  return versions.map((version, index) => ({
    ...version,
    capturedAt: capturedAt[index]!,
    displayLabel: index % 2 === 0 ? 'Notebook helper' : 'You'
  }));
}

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

async function openPreview() {
  await openHistory();
  await userEvent.click(within(document.body).getAllByRole('button', {name: /^Version,/})[0]!);
}

async function restorePreview() {
  await openPreview();
  const button = within(document.body).getByRole('button', {name: 'Restore this version'});
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  return button;
}
