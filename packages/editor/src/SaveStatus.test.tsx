import '#/index.css';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {announce} from '@typerionlabs/ui';
import axe from 'axe-core';
import type {ReactNode} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import type {SaveState} from '#/draftSaver.ts';
import {createMemoryHost, OTHER_ID} from '#/host.fixture.ts';
import {NOTEBOOKS_QUERY_KEY} from '#/lib/notebookList.ts';
import {SaveStatus, useSaveAnnouncement} from '#/SaveStatus.tsx';
import type {NotebookStore} from '#/types/host.ts';

/*
 * Types.
 */

type StatusOptions = {
  readonly saveState: SaveState;
  readonly store?: NotebookStore;
  readonly queryClient?: QueryClient;
  readonly confirmedAt?: number;
  readonly width?: number;
};

/*
 * Constants.
 */

const SANDBOX_ORIGIN = 'http://sandbox.localhost:1';

/** React Aria's one live region, which `announce` writes each message into as a node of its own. */
const LIVE_REGION = '[data-live-announcer]';

const MINUTE_MS = 60_000;

const REFUSAL = 'Storage is full.';

const CONFLICT_PROBLEM = 'The other version can’t be read.';

const fallbackStore = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}).store;

const fallbackClient = new QueryClient();

const FAILED_LATER: SaveState = {kind: 'failed', message: REFUSAL, retry: 'later'};

/** A bar wide enough for every part of the status. */
const WIDE_BAR_PX = 900;

/** Clear of the slack a status keeps past what fits, either way. */
const ROOM_PX = 4;

/*
 * Tests.
 */

test.each([
  {saveState: {kind: 'saving'}, words: 'Saving… · edited just now'},
  {saveState: {kind: 'saved'}, words: 'Saved · edited just now'},
  {saveState: {kind: 'conflict', current: 'v2', problem: undefined}, words: 'Not saved · edited just now'}
] satisfies readonly {saveState: SaveState; words: string}[])(
  'a $saveState.kind draft says "$words"',
  async ({saveState, words}) => {
    const screen = await renderStatus({saveState, confirmedAt: Date.now()});

    expect(readShownText(screen.container)).toBe(words);
    expect((await axe.run(screen.container)).violations).toEqual([]);
  }
);

test('the edited time is the newer of the listed one and this page’s own last save, told relative to now', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const listedAt = Date.now() - 5 * MINUTE_MS;
  const listed: NotebookStore = {
    ...host.store,
    list: async () =>
      (await host.store.list()).map(summary =>
        summary.id === OTHER_ID ? {...summary, editedAt: listedAt} : summary
      )
  };
  const queryClient = new QueryClient();
  await queryClient.prefetchQuery({queryKey: [...NOTEBOOKS_QUERY_KEY, 'sidebar'], queryFn: listed.list});

  const screen = await renderStatus({
    saveState: {kind: 'saved'},
    store: listed,
    queryClient,
    confirmedAt: Date.now() - 10 * MINUTE_MS
  });

  await expect.element(screen.getByText(/edited 5 minutes ago/)).toBeVisible();
});

test('a notebook no list has a row for, and that this page hasn’t saved, says no edited time', async () => {
  const screen = await renderStatus({saveState: {kind: 'saved'}});

  expect(readShownText(screen.container)).toBe('Saved');
});
test.each(['known', 'unknown'] as const)(
  'a pending save claim shows only its %s edited time and keeps it still when checked',
  async known => {
    const editedAt = known === 'known' ? Date.now() - 5 * MINUTE_MS : undefined;
    const renderLine = (phase: 'pending' | 'checked') => (
      <QueryClientProvider client={fallbackClient}>
        <div style={{display: 'flex', width: WIDE_BAR_PX}}>
          <SaveStatus
            saveState={{kind: 'saved'}}
            notebookId={OTHER_ID}
            store={fallbackStore}
            confirmedAt={editedAt}
            isPending={phase === 'pending'}
          />
        </div>
      </QueryClientProvider>
    );
    const screen = await render(renderLine('pending'));
    const time = screen.container.querySelector('[data-save-time="shown"]');
    expect(time?.checkVisibility({visibilityProperty: true})).toBe(known === 'known');
    await expect.element(screen.getByText('Saved', {exact: true})).not.toBeVisible();
    const box = time?.getBoundingClientRect().toJSON();
    await screen.rerender(renderLine('checked'));
    await expect.element(screen.getByText('Saved', {exact: true})).toBeVisible();
    if (known === 'known') {
      expect(
        screen.container.querySelector('[data-save-time="shown"]')!.getBoundingClientRect().toJSON()
      ).toEqual(box);
    }
  }
);

test('a settled status keeps its word and edited time while both fit, then drops the time, then itself', async () => {
  const measured = await renderStatus({saveState: {kind: 'saved'}, confirmedAt: Date.now()});
  const wordWidth = readSettledPart(measured.container, 'label').getBoundingClientRect().width;
  const timeWidth = readSettledPart(measured.container, 'time').getBoundingClientRect().width;
  await measured.unmount();

  const roomy = await readSettledShown(wordWidth + timeWidth + 2 * ROOM_PX);
  const tight = await readSettledShown(wordWidth + ROOM_PX);
  const tighter = await readSettledShown(wordWidth - ROOM_PX);

  expect([roomy, tight, tighter]).toEqual([
    {label: true, time: true},
    {label: true, time: false},
    {label: false, time: false}
  ]);
});

test('a failure shows whole while its sentence fits its room, and folds once it doesn’t', async () => {
  const measured = await renderStatus({saveState: FAILED_LATER});
  const sentenceWidth = readFailurePart(measured.container, 'whole').getBoundingClientRect().width;
  await measured.unmount();

  const roomy = await renderStatus({saveState: FAILED_LATER, width: sentenceWidth + ROOM_PX});
  expect(checkIsShown(readFailurePart(roomy.container, 'whole'))).toBe(true);
  expect(checkIsShown(readFailurePart(roomy.container, 'short'))).toBe(false);
  await roomy.unmount();

  const tight = await renderStatus({saveState: FAILED_LATER, width: sentenceWidth - ROOM_PX});
  expect(checkIsShown(readFailurePart(tight.container, 'whole'))).toBe(false);
  expect(checkIsShown(readFailurePart(tight.container, 'short'))).toBe(true);
});

test('a failure is announced once, however often it’s reported, and a save never is', async () => {
  announce('Ready.');
  await vi.waitFor(() => expect(document.querySelector(LIVE_REGION)?.textContent).toContain('Ready.'));
  const announced = recordAnnouncements();
  const screen = await renderStatus({saveState: {kind: 'saving'}});
  await screen.rerender(wrapStatus({saveState: {kind: 'saved'}}));
  expect(announced).toEqual([]);

  await screen.rerender(wrapStatus({saveState: FAILED_LATER}));
  await screen.rerender(wrapStatus({saveState: {...FAILED_LATER}}));
  await vi.waitFor(() => expect(announced).toHaveLength(1));
  expect(announced[0]).toContain(REFUSAL);
  const firstAnnouncement = announced[0];

  await screen.rerender(wrapStatus({saveState: {kind: 'saving'}}));
  await screen.rerender(wrapStatus({saveState: {kind: 'saved'}}));
  expect(announced).toEqual([firstAnnouncement]);
  expect(screen.container.querySelector('[role="status"]')).toBeNull();
});

test('a conflict is named and tipped with its problem, and left to its own panel to announce', async () => {
  const announced = recordAnnouncements();
  const screen = await renderStatus({
    saveState: {kind: 'conflict', current: 'v2', problem: CONFLICT_PROBLEM},
    confirmedAt: Date.now()
  });

  const tip = screen.getByRole('button', {name: 'Why it’s not saved'});
  await expect.element(tip).toHaveAccessibleDescription(CONFLICT_PROBLEM);
  await expect.element(screen.getByText('Not saved', {exact: true})).toBeVisible();
  expect(announced).toEqual([]);
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

/*
 * Helpers.
 */

/** The status with its announcement beside it, as the page puts them. */
function AnnouncedStatus({
  saveState,
  store,
  confirmedAt
}: {
  saveState: SaveState;
  store: NotebookStore;
  confirmedAt: number | undefined;
}) {
  useSaveAnnouncement(saveState);
  return <SaveStatus saveState={saveState} notebookId={OTHER_ID} store={store} confirmedAt={confirmedAt} />;
}

/**
 * Everything spoken through the page's shared live region from now until the test ends, in order, read
 * from the region itself rather than from a stand-in for `announce`.
 * @sideEffect Watches the document until the test finishes.
 */
function recordAnnouncements(): string[] {
  const spoken: string[] = [];
  const observer = new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (
          node instanceof HTMLElement &&
          node.parentElement?.matches(`${LIVE_REGION} > [role="log"]`) === true &&
          node.textContent !== ''
        ) {
          spoken.push(node.textContent ?? '');
        }
      }
    }
  });
  observer.observe(document.body, {childList: true, subtree: true});
  onTestFinished(() => observer.disconnect());
  return spoken;
}

/** Which of a saved status's word and edited time show in a bar of `width`. */
async function readSettledShown(width: number): Promise<{label: boolean; time: boolean}> {
  const screen = await renderStatus({saveState: {kind: 'saved'}, confirmedAt: Date.now(), width});
  const shown = {
    label: checkIsShown(readSettledPart(screen.container, 'label')),
    time: checkIsShown(readSettledPart(screen.container, 'time'))
  };
  await screen.unmount();
  return shown;
}

async function renderStatus(options: StatusOptions) {
  return render(wrapStatus(options));
}

/** The status in a bar of `width`, which its container queries measure, as the page bar is. */
function wrapStatus({
  saveState,
  store = fallbackStore,
  queryClient = fallbackClient,
  confirmedAt,
  width = WIDE_BAR_PX
}: StatusOptions): ReactNode {
  return (
    <QueryClientProvider client={queryClient}>
      <header
        data-page-bar
        style={{containerName: 'pageBar', containerType: 'inline-size', width, display: 'flex'}}
      >
        <AnnouncedStatus saveState={saveState} store={store} confirmedAt={confirmedAt} />
      </header>
    </QueryClientProvider>
  );
}

/** The text a sighted reader sees, without the words held in place for the other states. */
function readShownText(container: HTMLElement): string {
  return container.innerText.replace(/\s+/g, ' ').trim();
}

/** A failure's whole sentence, or its short "Not saved", from this render alone. */
function readFailurePart(container: Element, part: 'whole' | 'short'): Element {
  const room = container.querySelector('[data-save-state="failed"]')?.firstElementChild;
  const found = part === 'whole' ? room?.firstElementChild : room?.children[1]?.firstElementChild;
  if (found === null || found === undefined) {
    throw new Error(`The failure has no ${part} part.`);
  }
  return found;
}

/** A settled status's shown word, or its shown edited time, each in its room, from this render alone. */
function readSettledPart(container: Element, part: 'label' | 'time'): Element {
  const settled = container.querySelector('[data-save-state]:not([data-save-state="failed"])');
  const room = part === 'label' ? settled?.children[0] : settled?.children[2];
  const found = room?.firstElementChild;
  if (found === null || found === undefined) {
    throw new Error(`The status has no ${part}.`);
  }
  return found;
}

function checkIsShown(element: Element): boolean {
  return element.checkVisibility({visibilityProperty: true});
}
