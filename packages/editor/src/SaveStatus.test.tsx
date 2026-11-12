import '#/index.css';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {emulateTouchScreen, tapFinger} from '@typerionlabs/ui/testing/pointer';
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

type Fold = 'normal' | 'wide';

type Shown = {readonly time: boolean; readonly status: boolean; readonly failureWhole: boolean};

type StatusOptions = {
  readonly saveState: SaveState;
  readonly store?: NotebookStore;
  readonly queryClient?: QueryClient;
  readonly confirmedAt?: number;
  readonly fold?: Fold;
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

const LATER_SENTENCE = `Couldn’t save. ${REFUSAL} Your edits are still on this page, and Typerion tries again shortly.`;

const NEXT_EDIT_SENTENCE = `Couldn’t save. ${REFUSAL} Your edits are still on this page.`;

const CONFLICT_PROBLEM = 'The other version can’t be read.';

const fallbackStore = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}).store;

const fallbackClient = new QueryClient();

const FAILED_LATER: SaveState = {kind: 'failed', message: REFUSAL, retry: 'later'};

/** A bar wide enough for every part of the status, for either count of controls. */
const WIDE_BAR_PX = 900;

/** Bar widths each side of the folds, in pixels at 16 px a rem, with what each shows. */
const FOLDS: readonly {readonly fold: Fold; readonly width: number; readonly shown: Shown}[] = [
  {fold: 'normal', width: 760, shown: {time: true, status: true, failureWhole: true}},
  {fold: 'normal', width: 720, shown: {time: true, status: true, failureWhole: true}},
  {fold: 'normal', width: 500, shown: {time: false, status: true, failureWhole: false}},
  {fold: 'normal', width: 340, shown: {time: false, status: false, failureWhole: false}},
  {fold: 'wide', width: 900, shown: {time: true, status: true, failureWhole: true}},
  {fold: 'wide', width: 860, shown: {time: true, status: true, failureWhole: true}},
  {fold: 'wide', width: 640, shown: {time: false, status: true, failureWhole: false}},
  {fold: 'wide', width: 480, shown: {time: false, status: false, failureWhole: false}}
];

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

test.each([
  {retry: 'later', sentence: LATER_SENTENCE},
  {retry: 'next-edit', sentence: NEXT_EDIT_SENTENCE}
] as const)(
  'a failed save, retried $retry, says the store’s reason in its sentence',
  async ({retry, sentence}) => {
    const screen = await renderStatus({saveState: {kind: 'failed', message: REFUSAL, retry}});

    await vi.waitFor(() => expect(readFailurePart(screen.container, 'whole').textContent).toBe(sentence));
    expect(checkIsShown(readFailurePart(screen.container, 'whole'))).toBe(true);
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

test.each(FOLDS)('a $fold bar $width px wide folds the status as it should', async ({fold, width, shown}) => {
  const settled = await renderStatus({saveState: {kind: 'saved'}, confirmedAt: Date.now(), fold, width});
  expect(checkIsShown(readSettledPart(settled.container, 'label'))).toBe(shown.status);
  expect(checkIsShown(readSettledPart(settled.container, 'time'))).toBe(shown.time);
  await settled.unmount();

  const failed = await renderStatus({saveState: FAILED_LATER, fold, width});
  expect(checkIsShown(readFailurePart(failed.container, 'whole'))).toBe(shown.failureWhole);
  expect(checkIsShown(readFailurePart(failed.container, 'short'))).toBe(!shown.failureWhole);
});

test('a failure is announced once, however often it’s reported, and a save never is', async () => {
  const announced = recordAnnouncements();
  const screen = await renderStatus({saveState: {kind: 'saving'}});
  await screen.rerender(wrapStatus({saveState: {kind: 'saved'}}));
  expect(announced).toEqual([]);

  await screen.rerender(wrapStatus({saveState: FAILED_LATER}));
  await screen.rerender(wrapStatus({saveState: {...FAILED_LATER}}));
  await vi.waitFor(() => expect(announced).toEqual([LATER_SENTENCE]));

  await screen.rerender(wrapStatus({saveState: {kind: 'saving'}}));
  await screen.rerender(wrapStatus({saveState: {kind: 'saved'}}));
  expect(announced).toEqual([LATER_SENTENCE]);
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

test('a folded failure opens its whole sentence on a tap', async () => {
  await emulateTouchScreen();
  const screen = await renderStatus({saveState: FAILED_LATER, fold: 'normal', width: 400});
  const tip = screen.getByRole('button', {name: 'Why it’s not saved'});
  await expect.element(tip).toBeVisible();

  await tapFinger(tip.element());

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toHaveTextContent(LATER_SENTENCE);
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
        if (node instanceof HTMLElement && node.closest(LIVE_REGION) !== null && node.textContent !== '') {
          spoken.push(node.textContent ?? '');
        }
      }
    }
  });
  observer.observe(document.body, {childList: true, subtree: true});
  onTestFinished(() => observer.disconnect());
  return spoken;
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
  fold = 'normal',
  width = WIDE_BAR_PX
}: StatusOptions): ReactNode {
  return (
    <QueryClientProvider client={queryClient}>
      <header
        data-page-bar
        data-fold={fold}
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
  const failure = container.querySelector('[data-save-state="failed"]');
  const found = part === 'whole' ? failure?.firstElementChild : failure?.children[1]?.firstElementChild;
  if (found === null || found === undefined) {
    throw new Error(`The failure has no ${part} part.`);
  }
  return found;
}

/** A settled status's current word, or its edited time, from this render alone. */
function readSettledPart(container: Element, part: 'label' | 'time'): Element {
  const settled = container.querySelector('[data-save-state]:not([data-save-state="failed"])');
  const found =
    part === 'label' ? settled?.querySelector('[aria-hidden="false"]') : settled?.lastElementChild;
  if (found === null || found === undefined) {
    throw new Error(`The status has no ${part}.`);
  }
  return found;
}

function checkIsShown(element: Element): boolean {
  return element.checkVisibility({visibilityProperty: true});
}
