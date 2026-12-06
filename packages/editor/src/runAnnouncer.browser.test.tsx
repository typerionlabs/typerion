import {composeStories} from '@storybook/react-vite';
import axe from 'axe-core';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {commands, page, userEvent} from 'vitest/browser';

import * as editorStories from '#/CellEditor.stories.tsx';
import * as cellStories from '#/CellView.stories.tsx';
import {observeDeferredSpeech, recordLiveSpeech} from '#/liveSpeech.fixture.ts';
import type {LiveSpeech} from '#/liveSpeech.fixture.ts';
import * as readerStories from '#/ReadCell.stories.tsx';
import {pressRunAll, renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {readInspectedValue} from '#/valueInspector.fixture.ts';

/*
 * Constants.
 */

/** The first check loads the checker and the first run the runtime, which outlast the default. */
const LOAD_TIMEOUT_MS = 60_000;

const TEST_TIMEOUT_MS = 120_000;

const {Current, Failed, RunRequested} = composeStories(cellStories);
const {Default: EditorDefault} = composeStories(editorStories);
const {Failed: ReaderFailed} = composeStories(readerStories);

/** `chart` fails, `after` reads it and is skipped, and `first` and `apart` run. */
const ONE_FAILURE = notebookOf([
  ['first', 'export const one = 1;'],
  [
    'chart',
    "import {one} from 'cell:first';\nif (one === 1) {\n  throw new Error('No chart today.');\n}\nexport const two = 2;"
  ],
  ['after', "import {two} from 'cell:chart';\nexport const three = two + 1;"],
  ['apart', 'export const four = 4;']
]);

const NO_FAILURE = notebookOf([
  ['first', 'export const one = 1;'],
  ['second', 'export const two = 2;'],
  ['third', 'export const three = 3;']
]);

const THREE_FAILURES = notebookOf([
  ['first', 'export const one = 1;'],
  ...['chart', 'map', 'table'].map((name): readonly [string, string] => [name, failingSource(name)])
]);

/** A slider whose reader fails past 5, so a move can make it fail. */
const CONTROLLED = notebookOf([
  [
    'measure',
    "import {slider} from 'typerion:input';\nexport const amount = slider({label: 'Amount', min: 0, max: 10, step: 1, value: 5});"
  ],
  [
    'limit',
    "import {amount} from 'cell:measure';\nif (amount.get() > 5) {\n  throw new Error('Too much.');\n}\nexport const kept = amount.get();"
  ]
]);

/** `bad` has a syntax error, and the five cells that read it wait on it. */
const HELD_BY_ONE = notebookOf([
  ['bad', 'export const value: number = ;'],
  ...[1, 2, 3, 4, 5].map((index): readonly [string, string] => [
    `reader-${index}`,
    `import {value} from 'cell:bad';\nexport const copy${index} = value;`
  ])
]);

/*
 * Tests.
 */

beforeEach(() => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
});

afterEach(() => {
  vi.useRealTimers();
});

test(
  'opening failures stay quiet, and a pressed cell announces one polite outcome',
  async () => {
    const opening = recordLiveSpeech();
    await openSettled(ONE_FAILURE, 4);
    expect(await settleSpeech(opening)).toEqual(['No type errors']);

    const run = page.getByRole('button', {name: 'Run cell chart'});
    for (const attempt of [1, 2]) {
      expect(await speakDuring(() => userEvent.click(run)), `run ${attempt}`).toEqual([
        'Cell chart failed: Error: No chart today.'
      ]);
      await expect.element(run).toHaveFocus();
    }
    expect(readPoliteEntries()).toContain('Cell chart failed: Error: No chart today.');
    await expect
      .element(
        page.getByRole('article', {name: 'Cell chart'}).getByRole('group', {name: 'Error of cell chart'})
      )
      .toMatchTextContent(/No chart today\./);
    expect(
      await speakDuring(() => userEvent.click(page.getByRole('button', {name: 'Run cell apart'})))
    ).toEqual(['Cell apart finished: four = 4']);
    // `axe` schedules its audit with the platform's timers.
    vi.useRealTimers();
    expect((await axe.run(document.body)).violations).toEqual([]);
  },
  TEST_TIMEOUT_MS
);

test(
  'a Markdown runtime error is spoken once per press and stays readable in prose and editing modes',
  async () => {
    await openSettled(
      notebookOf([
        ['source', "export function fail(): number { throw new Error('The live expression failed.'); }"]
      ]) + '\n<!-- cell text -->\n\nReadable ${cell.source.fail()}\n',
      2
    );
    const text = page.getByRole('article', {name: 'Cell text'});
    const error = text.getByRole('group', {name: 'Error of cell text'});
    await expect.element(error).toMatchTextContent(/The live expression failed\./);
    expect(await speakDuring(pressRunAll)).toEqual(['2 cells ran, 1 failed. First failure: text.']);
    await userEvent.click(text.getByRole('button', {name: 'Edit text of cell text'}));
    await expect.element(text.getByRole('textbox', {name: 'Source of cell text'})).toBeVisible();
    await expect.element(error).toMatchTextContent(/The live expression failed\./);
    expect(await speakDuring(pressRunAll)).toEqual(['2 cells ran, 1 failed. First failure: text.']);
    await expect.element(error).toMatchTextContent(/The live expression failed\./);
  },
  TEST_TIMEOUT_MS
);

test(
  'Run all says one summary as it ends, counting the cells that ran, failed and were skipped',
  async () => {
    await openSettled(ONE_FAILURE, 4);

    const speech = await speakDuring(pressRunAll);
    expect(speech).toEqual(['3 cells ran, 1 failed. First failure: chart. 1 skipped.']);
    expect(readPoliteEntries()).toContain(speech[0]);
  },
  TEST_TIMEOUT_MS
);

test(
  'automatic opens stay quiet, and Run all summarizes clean and failing batches',
  async () => {
    const opening = recordLiveSpeech();
    const clean = await openSettled(NO_FAILURE, 3);
    expect(await settleSpeech(opening)).toEqual(['No type errors']);
    const speech = await speakDuring(pressRunAll);
    expect(speech).toEqual(['3 cells ran, none failed.']);
    expect(readPoliteEntries()).toContain(speech[0]);
    await clean.unmount();

    const failing = recordLiveSpeech();
    await openSettled(THREE_FAILURES, 4);
    expect(await settleSpeech(failing)).toEqual(['No type errors']);
    expect(await speakDuring(pressRunAll)).toEqual(['4 cells ran, 3 failed. First failure: chart.']);
  },
  TEST_TIMEOUT_MS
);

test(
  'input-driven reruns stay quiet even when they fail',
  async () => {
    await openSettled(CONTROLLED, 2);
    const slider = page.getByRole('slider', {name: 'Amount'});
    expect(
      await speakAfter(() => moveSlider(slider.element(), '{ArrowLeft}'), 'limit', /kept\s*=?\s*4$/)
    ).toEqual([]);
    expect(
      await speakAfter(() => moveSlider(slider.element(), '{ArrowRight}{ArrowRight}'), 'limit', /Too much\./)
    ).toEqual([]);
  },
  TEST_TIMEOUT_MS
);

test(
  'Preview also keeps input-driven reruns quiet without moving focus',
  async () => {
    await openSettled(CONTROLLED, 2);
    await openPreview();
    const slider = page.getByRole('slider', {name: 'Amount'});
    const speech = recordLiveSpeech();
    await moveSlider(slider.element(), '{ArrowRight}');
    await expect.element(page.getByText(/Too much\./)).toBeVisible();
    await commands.waitForRuntimeIdle();
    expect(await settleSpeech(speech)).toEqual([]);
    await expect.element(slider).toHaveFocus();
  },
  TEST_TIMEOUT_MS
);

test(
  'cells held by one erring cell show their wait without each saying it',
  async () => {
    const speech = recordLiveSpeech();
    await renderRunnablePage(HELD_BY_ONE);
    await expect.poll(readLineStatuses, {timeout: LOAD_TIMEOUT_MS}).toContain('1 type error');
    await expect.poll(() => readHeldCount(), {timeout: LOAD_TIMEOUT_MS}).toBe(5);

    expect((await settleSpeech(speech)).filter(said => said.startsWith('Waiting'))).toEqual([]);
  },
  TEST_TIMEOUT_MS
);

test(
  'repeated single-cell runs speak the result once without moving focus',
  async () => {
    await openSettled(
      notebookOf([
        ['answer', 'console.log(7 * 8);'],
        ['total', 'export const total = 56;']
      ]),
      2
    );
    const run = page.getByRole('button', {name: 'Run cell answer'});
    for (const attempt of [1, 2]) {
      const speech = await speakDuring(() => userEvent.click(run));
      expect(speech, `run ${attempt}`).toEqual(['Cell answer finished: 56']);
      expect(readPoliteEntries()).toContain('Cell answer finished: 56');
      await expect.element(run).toHaveFocus();
    }
    expect(
      await speakDuring(() => userEvent.click(page.getByRole('button', {name: 'Run cell total'})))
    ).toEqual(['Cell total finished: total = 56']);
  },
  TEST_TIMEOUT_MS
);

test(
  'each blocked press speaks its type error count once, including repeated presses',
  async () => {
    await renderRunnablePage(notebookOf([['bad', 'export const value: number = ;']]));
    await expect.poll(readLineStatuses, {timeout: LOAD_TIMEOUT_MS}).toContain('1 type error');
    await observeDeferredSpeech();
    for (const attempt of [1, 2]) {
      expect(
        await speakDuring(() => userEvent.click(page.getByRole('button', {name: 'Run cell bad'}))),
        `run ${attempt}`
      ).toEqual(['Run stopped. 1 type error.']);
    }
  },
  TEST_TIMEOUT_MS
);

test(
  'Run all on one cell reports its count and answer, with the named output after its source',
  async () => {
    await openSettled(notebookOf([['answer', 'console.log(7 * 8);']]), 1);
    expect(await speakDuring(pressRunAll)).toEqual(['1 cell ran, none failed. Cell answer finished: 56']);
    expect(readPoliteEntries()).toContain('1 cell ran, none failed. Cell answer finished: 56');
    const cell = page.getByRole('article', {name: 'Cell answer'});
    const source = cell.getByRole('textbox', {name: 'Source of cell answer'}).element();
    const output = cell.getByRole('region', {name: 'Output of cell answer'}).element();
    expect(source.compareDocumentPosition(output) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    await expect.element(cell.getByRole('list', {name: 'Console output'})).toHaveTextContent('56');
  },
  TEST_TIMEOUT_MS
);

test(
  'a focused input burst speaks its final readout once through the shared polite announcer',
  async () => {
    await openSettled(
      notebookOf([
        [
          'gauge',
          "import {slider} from 'typerion:input';\nimport {computed} from 'typerion:signal';\nimport {readout} from 'typerion:view';\nexport const amount = slider({label: 'amount', min: 0, max: 100, value: 40});\nreadout(computed(() => `${amount.get()}% in blue`));"
        ]
      ]) + '\n```html {for=gauge}\n<div>A gauge</div>\n```\n',
      1
    );
    const speech = recordLiveSpeech();
    const amount = page.getByRole('textbox', {name: 'amount, typed', exact: true});
    for (const value of ['50', '60']) {
      await userEvent.fill(amount, value);
      await userEvent.keyboard('{Enter}');
      await expect
        .element(page.getByLabelText('Readout of cell gauge'))
        .toHaveTextContent(`${value}% in blue`);
    }
    expect(await settleSpeech(speech)).toEqual(['Cell gauge updated: 60% in blue']);
    expect(readPoliteEntries()).toContain('Cell gauge updated: 60% in blue');
    await expect.element(amount).toHaveFocus();
    vi.useRealTimers();
    expect((await axe.run(document.body)).violations).toEqual([]);
  },
  TEST_TIMEOUT_MS
);

test(
  'slow reactive runs drop queued explicit speech and leave no superseded result in the live region',
  async () => {
    await openSettled(
      notebookOf([
        [
          'a',
          "import {slider} from 'typerion:input';\nexport const amount = slider({label: 'amount', min: 1, max: 5, value: 1});"
        ],
        [
          'b',
          "import {amount} from 'cell:a';\nexport const b = amount.get();\nconst RUN_DELAY_MS = 800;\nawait new Promise<void>(resolve => setTimeout(resolve, RUN_DELAY_MS));"
        ],
        ['x', "import {b} from 'cell:b';\nexport const x = b * 2;"]
      ]),
      3
    );
    const speech = recordLiveSpeech();
    await userEvent.click(page.getByRole('button', {name: 'Run cell b'}));
    await commands.waitForRuntimeIdle();
    const amount = page.getByRole('textbox', {name: 'amount, typed', exact: true});
    await userEvent.fill(amount, '2');
    await userEvent.keyboard('{Enter}');
    await expect.poll(readSettledCount).toBeLessThan(3);
    for (const value of ['3', '4']) {
      await userEvent.fill(amount, value);
      await userEvent.keyboard('{Enter}');
    }
    await commands.waitForRuntimeIdle();
    const output = (name: string) => page.getByRole('region', {name: `Output of cell ${name}`}).element();
    await expect.poll(() => readInspectedValue(output('b'), 'b'), {timeout: LOAD_TIMEOUT_MS}).toBe('4');
    await expect.poll(() => readInspectedValue(output('x'), 'x'), {timeout: LOAD_TIMEOUT_MS}).toBe('8');
    expect(await settleSpeech(speech)).toEqual([]);
    expect(readPoliteEntries().filter(message => /^Cell (b|x) /.test(message))).toEqual([]);
    await expect.element(amount).toHaveFocus();
    expect(await speakDuring(() => userEvent.click(page.getByRole('button', {name: 'Run cell b'})))).toEqual([
      'Cell b finished: b = 4'
    ]);
    await userEvent.fill(amount, '3');
    await userEvent.keyboard('{Enter}');
    expect(readPoliteEntries()).not.toContain('Cell b finished: b = 4');
    await commands.waitForRuntimeIdle();
  },
  TEST_TIMEOUT_MS
);

test('the focused code editor story keeps its exit hint and passes axe', async () => {
  vi.useRealTimers();
  const screen = await render(<EditorDefault />);
  await expect.element(screen.getByRole('textbox')).toBeVisible();
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByText('Escape, then Tab leaves the editor.', {exact: true})).toBeVisible();
  expect((await axe.run(screen.container)).violations).toEqual([]);
});

test.each([Current, Failed, RunRequested, ReaderFailed])(
  'the $storyName cell story passes axe',
  async Story => {
    vi.useRealTimers();
    const screen = await render(<Story />);
    expect((await axe.run(screen.container)).violations).toEqual([]);
  }
);

/*
 * Helpers.
 */

/** @sideEffect Opens `text` and waits until its check and `cellCount` cells have settled. */
/** The page's line statuses, such as the notebook's check line, apart from each cell header's status. */
function readLineStatuses(): readonly string[] {
  return [...document.querySelectorAll('p[role="status"]')].map(line => line.textContent);
}

async function openSettled(text: string, cellCount: number): Promise<ReturnType<typeof renderRunnablePage>> {
  const screen = await renderRunnablePage(text);
  await expect
    .element(screen.getByRole('status').filter({hasText: /^No type errors$/}), {
      timeout: LOAD_TIMEOUT_MS
    })
    .toBeVisible();
  await expect.poll(() => readSettledCount(), {timeout: LOAD_TIMEOUT_MS}).toBe(cellCount);
  await commands.waitForRuntimeIdle();
  await observeDeferredSpeech();
  return screen;
}

/** How many cell headers show an outcome, not a wait. */
function readSettledCount(): number {
  return [...document.querySelectorAll('header [role="status"][title]')].filter(status =>
    /^(Ran in|Failed|Skipped)/.test(status.getAttribute('title') ?? '')
  ).length;
}

/** How many cell headers say they wait on `bad`. */
function readHeldCount(): number {
  return [...document.querySelectorAll('header [role="status"][title]')].filter(
    status => status.getAttribute('title') === 'Waiting on bad'
  ).length;
}

/** @sideEffect Records what `act` makes the page speak, until something is said and the page goes quiet. */
async function speakDuring(act: () => Promise<unknown>): Promise<readonly string[]> {
  const speech = recordLiveSpeech();
  await act();
  await expect
    .poll(
      async () => {
        await observeDeferredSpeech();
        return speech.read().some(message => !/^(Running |Updating results)/.test(message));
      },
      {timeout: LOAD_TIMEOUT_MS}
    )
    .toBe(true);
  return settleSpeech(speech);
}

/** @sideEffect Records what `act` makes the page speak until cell `cellName` shows `shown`. */
async function speakAfter(
  act: () => Promise<unknown>,
  cellName: string,
  shown: RegExp
): Promise<readonly string[]> {
  const speech = recordLiveSpeech();
  await act();
  await expect
    .poll(() => document.querySelector(`article[aria-label="Cell ${cellName}"]`)?.textContent ?? '', {
      timeout: LOAD_TIMEOUT_MS
    })
    .toMatch(shown);
  return settleSpeech(speech);
}

/** @sideEffect Listens a little longer, then stops recording. */
async function settleSpeech(speech: LiveSpeech): Promise<readonly string[]> {
  await observeDeferredSpeech();
  speech.stop();
  return speech.read();
}

/** @sideEffect Switches to Preview through the mode switch, or the menu it folds into when narrow. */
async function openPreview(): Promise<void> {
  const radio = page
    .getByRole('radiogroup', {name: 'Mode', exact: true})
    .getByRole('radio', {name: 'Preview'});
  if (radio.query() !== null) {
    await userEvent.click(radio.element());
  } else {
    await userEvent.click(page.getByRole('button', {name: 'More actions', exact: true}));
    await userEvent.click(page.getByRole('menuitemradio', {name: 'Preview', exact: true}));
  }
  await expect.element(page.getByRole('list', {name: 'Notebook cells', exact: true})).toBeVisible();
}

/** @sideEffect Focuses the slider and presses `keys`. */
async function moveSlider(slider: Element, keys: string): Promise<void> {
  if (!(slider instanceof HTMLElement)) {
    throw new Error('The slider is not an element that takes focus.');
  }
  slider.focus();
  await userEvent.keyboard(keys);
}

function failingSource(name: string): string {
  return `import {one} from 'cell:first';\nif (one === 1) {\n  throw new Error('No ${name} today.');\n}\nexport const ${name}Value = 2;`;
}

function notebookOf(cells: readonly (readonly [string, string])[]): string {
  const body = cells.map(([name, source]) => `\`\`\`ts {#${name}}\n${source}\n\`\`\``).join('\n\n');
  return `---\ntyperion: 1\ntitle: 'Speech'\nsummary: ''\n---\n\n${body}\n`;
}

function readPoliteEntries(): readonly string[] {
  return [...document.querySelectorAll('[role="log"][aria-live="polite"] > div')].map(
    entry => entry.textContent ?? ''
  );
}
