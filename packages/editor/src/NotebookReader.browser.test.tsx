import '#/index.css';
import type {DependencyResolver} from '@typerionlabs/compiler';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {computePublishedNotebookHash, readNotebookFile} from '@typerionlabs/format';
import type {PublishedNotebookSnapshot} from '@typerionlabs/format';
import {computeTextSha256} from '@typerionlabs/format/hash';
import {RUNTIME_LOAD_MS} from '@typerionlabs/runtime';
import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import type {PageRecorder} from '@typerionlabs/runtime/page-recorder';
import {readRecordedView} from '@typerionlabs/runtime/recording';
import type {RecordedCellSnapshot, RecordedViewSnapshot} from '@typerionlabs/runtime/recording';
import {runtimeEnvelopeSchema} from '@typerionlabs/runtime/schemas';
import * as v from 'valibot';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {commands, page, userEvent} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import {claimPageReload} from '#/lib/pageReload.ts';
import {observeDeferredSpeech, recordLiveSpeech} from '#/liveSpeech.fixture.ts';
import {NotebookHero} from '#/NotebookHero.tsx';
import {NotebookReader} from '#/NotebookReader.tsx';
import type {ReaderBrowser} from '#/NotebookReader.tsx';
import {PageHeading} from '#/PageHeading.tsx';
import {NEWER_PAGE, READER_PAGE_VERSION} from '#/readerPage.ts';
import {prepareNotebookReader} from '#/readerPreparation.ts';
import {computeRecordingCells} from '#/recordingCells.ts';
import {FROZEN_NOTICE} from '#/runningRecord.ts';
import {expectViewFrameText} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import type {NotebookReaderSource} from '#/types/reader.ts';
import {readInspectedValue} from '#/valueInspector.fixture.ts';
import {pageBody} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

const LOAD_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 60_000;
const SANDBOX_ORIGIN = `http://reader.localhost:${SANDBOX_PORT}`;

/** A sandbox origin at a port nothing serves, whose frame never says it's ready. */
const SILENT_SANDBOX_ORIGIN = 'http://silent.localhost:9';

/** Room past the runtime's load time for the page to draw the sentence. */
const LOAD_MARGIN_MS = 5000;

const REPLACEMENT_ORIGIN = `http://replacement-reader.localhost:${SANDBOX_PORT}`;
const NEAR_SCREEN_GAP_PX = 200;
const PAGE_ADDRESS = 'https://milo.example/notebooks/stars';
const PAGE_CELL = '```ts {#a}\nexport const a = 1;\n```';
const WIDE_SCREEN = {width: 1280, height: 900};

/** A cell that finished and showed nothing, for a test to add what it recorded. */
const RECORDED_CELL = {
  status: 'finished',
  logs: [],
  omittedLogs: 0,
  exports: [],
  controls: []
} as const satisfies RecordedCellSnapshot;

const PHONE_SCREEN = {width: 320, height: 640};

/** Phone, tablet, small laptop, desktop and wide desktop widths. */
const HEADING_WIDTHS = [390, 768, 1024, 1440, 2000];
const EDGE_TOLERANCE_PX = 1;
const LONG_TITLE = 'A notebook whose title runs long enough to wrap across more than one line of its column';

/** A comfortable line of prose, in characters of its own font, the range typographers give a measure. */
const READING_LINE_CHARACTERS = {min: 60, max: 100};

/** Every letter and a space, so their average width is a line's character in that font. */
const PANGRAM = 'The quick brown fox jumps over the lazy dog ';
const LONG_PROSE = Array.from({length: 120}, (_, index) => `Paragraph ${index}: the article continues.`).join(
  '\n\n'
);

const COLUMN_NOTEBOOK = [
  '<!-- cell opening -->\n\nThe reading column keeps prose, controls, and tables together.',
  sliderCell(3, 7),
  "```ts {#small}\nimport {slider} from 'typerion:input';\nimport {table} from 'typerion:view';\nconst contribution = slider({label: 'Table amount', min: 1, max: 10, value: 1, step: 1});\ntable([{months: 3, saved: 300 * contribution.get()}]);\n```",
  "```ts {#wide}\nimport {table} from 'typerion:view';\ntable([Object.fromEntries(Array.from({length: 12}, (_, i) => [`Column ${i}`, 'A long measurement']))]);\n```"
].join('\n\n');

/*
 * Tests.
 */

test(
  'a reader holds a previous unfinished run and its readers until Run is pressed',
  async () => {
    const source = await prepare(
      [
        '```ts {#stuck}\nexport const answer = 42;\n```',
        "```ts {#after}\nimport {answer} from 'cell:stuck';\nexport const after = answer + 1;\n```",
        '```ts {#beside}\nexport const beside = 7;\n```'
      ].join('\n\n')
    );
    localStorage.setItem(
      `typerion:running:${encodeURIComponent(location.pathname)}:gone`,
      JSON.stringify({cells: ['stuck'], stamp: 0})
    );
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    await expect.element(screen.getByText(FROZEN_NOTICE, {exact: true})).toBeVisible();
    await waitForValue('beside', 'beside', '7');
    expect(readValue('stuck', 'answer')).toBeUndefined();
    expect(readValue('after', 'after')).toBeUndefined();
    await userEvent.click(screen.getByRole('button', {name: 'Run again cell stuck', exact: true}));
    await waitForValue('after', 'after', '43');
    expect(readValue('stuck', 'answer')).toBe('42');
    await expect.element(screen.getByText(FROZEN_NOTICE, {exact: true})).not.toBeInTheDocument();
  },
  TEST_TIMEOUT_MS
);

test(
  'a provider-free reader reacts in prepared prose and its native iframe, and retains the control on retry',
  async () => {
    const source = await prepare(
      [
        sliderCell(3, 7),
        '<!-- cell result -->\n\nChosen total: ${cell.measure.total}.',
        '```ts {#drawing}\n' +
          "import {total} from 'cell:measure';\n" +
          "import {view} from 'typerion:view';\n" +
          'view.textContent = `Native total: ${total}`;\n' +
          '```',
        '```html {for=drawing}\n<div data-view style="min-height: 80px"></div>\n```',
        '```ts {#failure}\nthrow new Error("Reader retry is available.");\n```'
      ].join('\n\n')
    );
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    await expect.element(screen.getByText('Chosen total: 21.', {exact: true})).toBeVisible();
    await expectViewFrameText(screen.getByTitle('View of cell drawing', {exact: true}), 'Native total: 21');
    await nudgeAmount(2);
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).toHaveValue('5');
    await expect.element(screen.getByText('Chosen total: 35.', {exact: true})).toBeVisible();
    await expectViewFrameText(screen.getByTitle('View of cell drawing', {exact: true}), 'Native total: 35');

    const oldRuntime = screen.getByTitle('Notebook runtime', {exact: true}).element();
    const oldView = screen.getByTitle('View of cell drawing', {exact: true}).element();
    await userEvent.click(screen.getByRole('button', {name: 'Try again', exact: true}));
    await expect.poll(() => oldRuntime.isConnected).toBe(false);
    await expect.poll(() => oldView.isConnected).toBe(false);
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).toHaveValue('5');
    await expect.element(screen.getByText('Chosen total: 35.', {exact: true})).toBeVisible();
    await expectViewFrameText(screen.getByTitle('View of cell drawing', {exact: true}), 'Native total: 35');
    await nudgeAmount(1);
    await expect.element(screen.getByText('Chosen total: 42.', {exact: true})).toBeVisible();
    await expectViewFrameText(screen.getByTitle('View of cell drawing', {exact: true}), 'Native total: 42');
  },
  TEST_TIMEOUT_MS
);

test(
  'a recorded reader holds an offscreen shown body, then starts it and its hidden dependency before it enters the viewport',
  async () => {
    const source = await prepare(
      [
        // Class-backed counters observe starts without sharing mutable plain data.
        '```ts {#ledger read=""}\n' +
          'class RunLedger {\n' +
          '  starts = 0;\n' +
          '  sourceStarts = 0;\n' +
          '  start() { this.starts += 1; }\n' +
          '  startSource() { this.sourceStarts += 1; }\n' +
          '}\n' +
          'export const ledger = new RunLedger();\n' +
          '```',
        '```ts {#source-only read="code"}\n' +
          "import {ledger} from 'cell:ledger';\n" +
          'ledger.startSource();\n' +
          '```',
        '```ts {#probe}\n' +
          "import {slider} from 'typerion:input';\n" +
          "import {ledger} from 'cell:ledger';\n" +
          "const amount = slider({label: 'Amount', min: 0, max: 10, step: 1, value: 1});\n" +
          'export const observed = amount.get() + ledger.starts * 100;\n' +
          'export const sourceStarts = ledger.sourceStarts;\n' +
          '```',
        // A cell with controls shows its controls, not its exports, so its values reach the page as prose.
        '<!-- cell said -->\n\nObserved ${cell.probe.observed}, source starts ${cell.probe.sourceStarts}.',
        '<!-- cell distance -->\n\n' + LONG_PROSE,
        '```ts {#dependency read=""}\nexport const answer = 41;\n```',
        '```ts {#later}\n' +
          "import {ledger} from 'cell:ledger';\n" +
          "import {answer} from 'cell:dependency';\n" +
          'ledger.start();\n' +
          'export const reached = answer + ledger.starts;\n' +
          '```',
        '<!-- cell tail -->\n\n' + LONG_PROSE
      ].join('\n\n')
    );
    const record = await recordReader(source);
    const screen = await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} record={record} />
    );
    await expectProse('Observed 1, source starts 0.');
    const later = screen.getByRole('listitem', {name: 'Cell later', exact: true}).element();
    expect(later.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    await nudgeAmount(1);
    await expectProse('Observed 2, source starts 0.');

    const started = waitForStart('later');
    window.scrollBy({
      top: later.getBoundingClientRect().top - window.innerHeight - NEAR_SCREEN_GAP_PX,
      behavior: 'instant'
    });
    await started;
    expect(later.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    screen.getByRole('slider', {name: 'Amount'}).element().scrollIntoView({block: 'center'});
    await nudgeAmount(1);
    await expectProse('Observed 103, source starts 0.');
  },
  TEST_TIMEOUT_MS
);

test(
  'a reader with no record runs its offscreen cells and fills the prose that reads them without a scroll',
  async () => {
    const source = await prepare(
      [
        '<!-- cell distance -->\n\n' + LONG_PROSE,
        '```ts {#later}\nexport const reached = 6 * 7;\n```',
        '<!-- cell said -->\n\nThe answer is ${cell.later.reached}.',
        '<!-- cell tail -->\n\n' + LONG_PROSE
      ].join('\n\n')
    );
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    const later = screen.getByRole('listitem', {name: 'Cell later', exact: true}).element();
    expect(later.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    await expectProse('The answer is 42.');
    await waitForValue('later', 'reached', '42');
    expect(later.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    expect(window.scrollY).toBe(0);
  },
  TEST_TIMEOUT_MS
);

test(
  'a recorded result below the fold says its input changed while it waits to be reached',
  async () => {
    const source = await prepare(
      [
        withTotal(sliderCell(2, 7)),
        '<!-- cell distance -->\n\n' + LONG_PROSE,
        "```ts {#later}\nimport {total} from 'cell:measure';\nexport const doubled = total * 2;\n```",
        '<!-- cell tail -->\n\n' + LONG_PROSE
      ].join('\n\n')
    );
    const record = await recordReader(source);
    const screen = await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} record={record} />
    );
    const later = screen.getByRole('listitem', {name: 'Cell later', exact: true}).element();
    const output = screen.getByRole('region', {name: 'Output of cell later', exact: true});
    const recordedHeight = later.getBoundingClientRect().height;
    await expectProse('Total 14.');
    await expect.element(output).not.toHaveAttribute('aria-describedby');

    await nudgeAmount(1);
    await expectProse('Total 21.');
    await expect
      .element(output)
      .toHaveAccessibleDescription('Input cell measure changed since this output was made.');
    expect(output.element().querySelector('[data-output-label]')).toBeNull();
    expect(readValue('later', 'doubled')).toBe('28');
    expect(later.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    expect(later.getBoundingClientRect().height).toBe(recordedHeight);

    await userEvent.keyboard('{ArrowLeft}');
    await expectProse('Total 14.');
    await expect.element(output).not.toHaveAttribute('aria-describedby');

    await nudgeAmount(2);
    await expectProse('Total 28.');
    later.scrollIntoView();
    await waitForValue('later', 'doubled', '56');
    await expect.element(output).not.toHaveAttribute('aria-describedby');
    expect(later.getBoundingClientRect().height).toBe(recordedHeight);
  },
  TEST_TIMEOUT_MS
);

test(
  'recorded prose below the fold follows reached code without starting unrelated offscreen code',
  async () => {
    const source = await prepare(
      [
        sliderCell(2, 7),
        "```ts {#chart}\nimport {total} from 'cell:measure';\nexport const found = total + 1;\n```",
        '<!-- cell distance -->\n\n' + LONG_PROSE,
        '<!-- cell summary -->\n\n**${cell.chart.found}** found since **${cell.measure.amount}**.',
        "```ts {#unrelated}\nimport {total} from 'cell:measure';\nexport const answer = total * 10;\n```"
      ].join('\n\n')
    );
    const record = await recordReader(source);
    const screen = await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} record={record} />
    );
    const summary = screen.getByRole('listitem', {name: 'Cell summary', exact: true});
    await waitForValue('chart', 'found', '15');
    expect(summary.element().getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    await nudgeAmount(1);
    await waitForValue('chart', 'found', '22');
    await expectProse('22 found since 3.');
    await expect
      .element(screen.getByRole('region', {name: 'Output of cell summary', exact: true}))
      .not.toHaveAttribute('aria-describedby');
    expect(summary.element().getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    expect(readValue('unrelated', 'answer')).toBe('140');
  },
  TEST_TIMEOUT_MS
);

test.each([
  {
    kind: 'SQL',
    cell: '```sql {#query columns="total:number"}\nselect $cell.measure.total as total\n```',
    engineFiles: ['duckdb-eh.wasm', 'duckdb-mvp.wasm'],
    enginePattern: 'duckdb-'
  },
  {
    kind: 'Lua',
    cell:
      '```lua {#query}\nlocal total = require("cell.measure").total\n' +
      'require("typerion.view").table({{total=total}})\nreturn {total=total}\n```',
    engineFiles: [],
    enginePattern: undefined
  }
])(
  'a recorded $kind reader waits for control intent and keeps the first queued move',
  async ({cell, engineFiles, enginePattern}) => {
    const source = await prepare(
      [sliderCell(2, 7), '<!-- cell distance -->\n\n' + LONG_PROSE, cell].join('\n\n')
    );
    const record = await recordReader(source);
    if (enginePattern !== undefined) {
      await commands.watchPythonPrestart(engineFiles);
      onTestFinished(() => commands.stopPythonPrestart());
    }
    const screen = await render(
      <NotebookReader
        source={source}
        sandboxOrigin={SANDBOX_ORIGIN}
        record={record}
        recordingIdentity={{
          notebookHash: record.notebookHash,
          frameCssHash: record.frameCssHash,
          cellNames: new Set(source.page.cells.map(cell => cell.name))
        }}
      />
    );
    await expect.element(screen.getByRole('cell', {name: '14', exact: true})).toBeVisible();
    const query = screen.getByRole('listitem', {name: 'Cell query', exact: true}).element();
    query.scrollIntoView();
    const reached = createDeferred<void>();
    requestAnimationFrame(() => requestAnimationFrame(() => reached.resolve()));
    await reached.promise;
    await expect.element(screen.getByTitle('Notebook runtime')).not.toHaveAttribute('src');
    if (enginePattern !== undefined) {
      expect(await commands.readPythonPrestart()).toEqual([]);
    }
    const amount = screen.getByRole('textbox', {name: 'Amount, typed', exact: true});
    await userEvent.fill(amount, '3');
    await userEvent.keyboard('{Enter}');
    expect(query.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    await expect.element(screen.getByRole('cell', {name: '21', exact: true})).toBeVisible();
    if (enginePattern !== undefined) {
      expect(await commands.readPythonPrestart()).toContainEqual(expect.stringContaining(enginePattern));
    }
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).toHaveValue('3');
  },
  TEST_TIMEOUT_MS
);

test(
  'a control moved below the fold runs its prose readers as well as its own cell',
  async () => {
    const source = await prepare(
      ['<!-- cell distance -->\n\n' + LONG_PROSE, withTotal(sliderCell(2, 7))].join('\n\n')
    );
    const record = await recordReader(source);
    await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} record={record} />);
    const amount = page.getByRole('slider', {name: 'Amount'}).element() as HTMLInputElement;
    await expectProse('Total 14.');
    expect(amount.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight + NEAR_SCREEN_GAP_PX);

    const started = waitForStart('measure');
    amount.focus({preventScroll: true});
    await userEvent.keyboard('{ArrowRight}');

    await started;
    await expectProse('Total 21.');
    await expect
      .element(page.getByRole('region', {name: 'Output of cell said', exact: true}))
      .not.toHaveAttribute('aria-describedby');
    expect(amount.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight + NEAR_SCREEN_GAP_PX);
  },
  TEST_TIMEOUT_MS
);

test.each(['python', 'r'] as const)(
  'a slow reader with no record runs an imported %s notebook and its offscreen caller without a scroll',
  async language => {
    Object.defineProperty(navigator, 'connection', {
      value: {effectiveType: '3g', saveData: false},
      configurable: true
    });
    onTestFinished(() => {
      Reflect.deleteProperty(navigator, 'connection');
    });
    const native = await publish(
      language === 'python'
        ? '```python {#native}\nanswer = 42\n__all__ = ["answer"]\n```'
        : "```r {#native}\n#' @export\nanswer <- 42\n```"
    );
    const source = await prepare(
      [
        withTotal(sliderCell(2, 7)),
        '<!-- cell distance -->\n\n' + LONG_PROSE,
        '```ts {#caller}\n' +
          "import {answer} from 'typerion:lab/native';\n" +
          'export const result = Number(answer) + 1;\n```'
      ].join('\n\n'),
      async () => ({kind: 'notebook', snapshot: native})
    );
    await commands.watchPythonPrestart(['pyodide.mjs', 'webr.mjs']);
    onTestFinished(() => commands.stopPythonPrestart());
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    await expectProse('Total 14.');
    await nudgeAmount(1);
    await expectProse('Total 21.');
    await waitForValue('caller', 'result', '43');
    const caller = screen.getByRole('listitem', {name: 'Cell caller', exact: true}).element();
    expect(caller.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    expect(await commands.readPythonPrestart()).toContainEqual(
      expect.stringContaining(language === 'python' ? 'pyodide.mjs' : 'webr.mjs')
    );
  },
  TEST_TIMEOUT_MS
);

test.each(['source', 'origin'] as const)(
  'replacing the immutable %s discards a same-name cell’s old values and chosen control',
  async replacement => {
    const source = await prepare(withTotal(sliderCell(2, 7)));
    const nextSource = replacement === 'source' ? await prepare(withTotal(sliderCell(4, 11))) : source;
    const nextOrigin = replacement === 'origin' ? REPLACEMENT_ORIGIN : SANDBOX_ORIGIN;
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    await expectProse('Total 14.');
    await nudgeAmount(3);
    await expectProse('Total 35.');
    await expect.element(screen.getByRole('slider', {name: 'Amount'})).toHaveValue('5');
    const retiredRuntime = screen.getByTitle('Notebook runtime', {exact: true}).element();

    await screen.rerender(<NotebookReader source={nextSource} sandboxOrigin={nextOrigin} />);
    await expect.poll(() => retiredRuntime.isConnected).toBe(false);
    await expectProse(replacement === 'source' ? 'Total 44.' : 'Total 14.');
    await expect
      .element(screen.getByRole('slider', {name: 'Amount'}))
      .toHaveValue(replacement === 'source' ? '4' : '2');
    await nudgeAmount(1);
    await expectProse(replacement === 'source' ? 'Total 55.' : 'Total 21.');
  },
  TEST_TIMEOUT_MS
);

test(
  'a reader runs what a notebook imports, an import of an import included, with an imported control in its caller and a failing imported cell named',
  async () => {
    const core = await publish('```ts {#base}\nexport const peak = 500;\n```\n');
    const stars = await publish(
      [
        "```ts {#light}\nexport {peak} from 'typerion:lab/core';\n```",
        "```ts {#exports}\nimport {slider} from 'typerion:input';\nexport {peak} from 'cell:light';\n" +
          'export function amount(value: number) {\n' +
          "  return slider({label: 'Amount', min: 0, max: 10, step: 1, value});\n}\n```",
        `\`\`\`toml {.lock}\n[imports]\n"typerion:lab/core" = "${core.sha256}"\n\`\`\``
      ].join('\n\n')
    );
    const broken = await publish(
      "```ts {#light}\nthrow new Error('The imported cell failed.');\nexport const peak = 1;\n```\n"
    );
    const snapshots = new Map([
      ['typerion:lab/core', core],
      ['typerion:lab/stars', stars],
      ['typerion:lab/broken', broken]
    ]);
    const source = await prepare(
      [
        "```ts {#reader}\nimport {peak, amount} from 'typerion:lab/stars';\nexport const level = amount(5);\n" +
          'export const seen = level.get();\nexport const twice = peak * 2;\n```',
        '<!-- cell result -->\n\nTwice: ${cell.reader.twice}. Seen: ${cell.reader.seen}.',
        "```ts {#failing}\nimport {peak} from 'typerion:lab/broken';\nexport const value = peak;\n```"
      ].join('\n\n'),
      async specifier => {
        const snapshot = snapshots.get(specifier);
        return snapshot === undefined ? {kind: 'missing'} : {kind: 'notebook', snapshot};
      }
    );
    const plain = await prepare(sliderCell(3, 7));

    expect(source.program.imports?.notebooks.map(owner => owner.specifier).toSorted()).toEqual([
      'typerion:lab/broken',
      'typerion:lab/core',
      'typerion:lab/stars'
    ]);
    expect('imports' in plain.program).toBe(false);
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    await expect.element(screen.getByText('Twice: 1000. Seen: 5.', {exact: true})).toBeVisible();
    await nudgeAmount(2);
    await expect.element(screen.getByText('Twice: 1000. Seen: 7.', {exact: true})).toBeVisible();
    await expect
      .element(screen.getByText('Skipped because typerion:lab/broken/light did not finish.'))
      .toBeVisible();
  },
  TEST_TIMEOUT_MS
);

test.each([
  {screenName: 'wide', size: WIDE_SCREEN},
  {screenName: 'phone', size: PHONE_SCREEN}
] as const)(
  'on a $screenName screen readers keep the editor heading lines and start their title where their prose does',
  async ({size}) => {
    await page.viewport(size.width, size.height);
    const prepared = await prepare(`<!-- cell opening -->\n\n${LONG_PROSE.slice(0, 400)}`);
    // Short enough for one line in both measures: the reader's prose column is narrower than Edit's, so a
    // title near a phone's width wraps there alone, and by how much depends on the platform's glyphs.
    const source = {...prepared, page: {...prepared.page, title: 'For readers'}};
    const {title, summary} = source.page;
    const edit = await render(
      <div className={pageBody()}>
        <NotebookHero
          title={title}
          summary={summary}
          onTitleChange={() => undefined}
          onSummaryChange={() => undefined}
        />
      </div>
    );
    const readEdges = (container: Element) =>
      ['h1', 'header > p'].map(selector => {
        const {x, y, width, height} = container.querySelector(selector)!.getBoundingClientRect();
        return {x, y, width, height};
      });
    const expected = readEdges(edit.container);
    await edit.unmount();
    const preview = await render(
      <div className={pageBody()}>
        <PageHeading title={title} lede={summary} lines="fields" ledeWidth="full" />
      </div>
    );
    expect(readEdges(preview.container)).toEqual(expected);
    await preview.unmount();
    for (const region of ['body', 'reader'] as const) {
      const reader = await render(
        <div className={region === 'body' ? pageBody() : pageBody({region: 'reader'})}>
          <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />
        </div>
      );
      const edges = readEdges(reader.container);
      expect(
        edges.map(({y, height}) => ({y, height})),
        region
      ).toEqual(expected.map(({y, height}) => ({y, height})));
      const paragraph = reader.container.querySelector('[data-text-prose] p')!;
      expect(paragraph.getBoundingClientRect().top).toBeGreaterThan(expected[1]!.y + expected[1]!.height);
      expect(
        Math.abs(readTextLeft(reader.container.querySelector('h1')!) - readTextLeft(paragraph)),
        region
      ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
      await reader.unmount();
    }
    const home = await render(
      <div className={pageBody()}>
        <PageHeading title="Typerion" lede="A place for notebooks." layout="listing" />
      </div>
    );
    const [homeTitle, homeSummary] = readEdges(home.container);
    expect(homeTitle!.x).toBe(expected[0]!.x);
    expect(homeTitle!.y).toBe(expected[0]!.y);
    expect(homeSummary!.x).toBe(expected[1]!.x);
  },
  TEST_TIMEOUT_MS
);

test.each(HEADING_WIDTHS)(
  'at %i px a reader sets its title and description in the prose column, with or without text cells',
  async width => {
    await page.viewport(width, WIDE_SCREEN.height);
    const titled = (prepared: NotebookReaderSource) => ({
      ...prepared,
      page: {...prepared.page, title: LONG_TITLE, summary: LONG_PROSE.slice(0, 300)}
    });
    const withProse = titled(await prepare(`<!-- cell opening -->\n\n${LONG_PROSE.slice(0, 400)}`));
    const prose = await render(
      <div className={pageBody({region: 'reader'})}>
        <NotebookReader source={withProse} sandboxOrigin={SANDBOX_ORIGIN} />
      </div>
    );
    const paragraph = prose.container.querySelector('[data-text-prose] p')!;
    const measure = paragraph.closest('[data-text-prose]')!.getBoundingClientRect();
    const heading = prose.container.querySelector('header')!.getBoundingClientRect();
    const titleLeft = readTextLeft(prose.container.querySelector('h1')!);
    expect(Math.abs(titleLeft - readTextLeft(paragraph))).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    expect(
      Math.abs(readTextLeft(prose.container.querySelector('header > p')!) - titleLeft)
    ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    // A long title and description wrap within the prose measure.
    expect(heading.right).toBeLessThanOrEqual(measure.right + EDGE_TOLERANCE_PX);
    await prose.unmount();
    const codeOnly = await render(
      <div className={pageBody({region: 'reader'})}>
        <NotebookReader
          source={titled(await prepare('```ts {#total}\nexport const total = 1;\n```'))}
          sandboxOrigin={SANDBOX_ORIGIN}
        />
      </div>
    );
    expect(readTextLeft(codeOnly.container.querySelector('h1')!)).toBeCloseTo(titleLeft, 0);
    await codeOnly.unmount();
  },
  TEST_TIMEOUT_MS
);

test.each([
  {screenName: 'wide', size: WIDE_SCREEN},
  {screenName: 'phone', size: PHONE_SCREEN}
] as const)(
  'on a $screenName screen controls and a small table start at the card padding and a wide table scrolls in its card',
  async ({size}) => {
    await page.viewport(size.width, size.height);
    const source = await prepare(COLUMN_NOTEBOOK);
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    const small = screen.getByRole('group', {name: 'Table of cell small', exact: true});
    const wide = screen.getByRole('group', {name: 'Table of cell wide', exact: true});
    await expect.element(small).toBeVisible();
    await expect.element(wide).toBeVisible();
    const smallCard = screen.getByRole('listitem', {name: 'Cell small', exact: true}).element();
    // The card's padding, where every section's content starts.
    const section = smallCard.querySelector('[data-card-section]')!;
    const edge =
      section.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(section).paddingLeft);
    const smallEdge = small.element().querySelector('table')!.parentElement!.getBoundingClientRect();
    const controls = screen.getByText('Amount', {exact: true}).element().getBoundingClientRect();
    const tableControls = screen.getByText('Table amount', {exact: true}).element().getBoundingClientRect();
    expect(smallEdge.left).toBeCloseTo(edge, 0);
    expect(controls.left).toBeCloseTo(edge, 0);
    expect(tableControls.left).toBeCloseTo(edge, 0);
    const wideCard = screen
      .getByRole('listitem', {name: 'Cell wide', exact: true})
      .element()
      .getBoundingClientRect();
    const wideEdge = wide.element().getBoundingClientRect();
    expect(wideEdge.left).toBeCloseTo(edge, 0);
    expect(wideEdge.right).toBeLessThan(wideCard.right);
    // A small table is as wide as its columns, and a wide one as the card lets it be.
    expect(smallEdge.width).toBeLessThan(wideEdge.width);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(size.width);
    const scroller = wide.element().querySelector('table')!.parentElement!;
    expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
  },
  TEST_TIMEOUT_MS
);

test(
  "a reader page refuses a file the lock lists in the published page's words, not as a missing file",
  async () => {
    const source = await prepare(
      [
        '```ts {#files}\n' +
          "export const reason = await fetch('data/stars.csv').then(\n" +
          "  () => 'read',\n" +
          '  (error: Error) => error.message\n' +
          ');\n```',
        '<!-- cell result -->\n\nReason: ${cell.files.reason}',
        `\`\`\`toml {.lock}\n[data]\n"data/stars.csv" = "${'a'.repeat(64)}"\n\`\`\``
      ].join('\n\n')
    );
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    await expect
      .element(
        screen.getByText(
          "Reason: `data/stars.csv` couldn't be read. A published page can't read a notebook's files yet.",
          {exact: true}
        ),
        {timeout: LOAD_TIMEOUT_MS}
      )
      .toBeVisible();
  },
  TEST_TIMEOUT_MS
);

test(
  'a view whose input failed says it was skipped, and never that it is still loading',
  async () => {
    const source = await prepare(
      [
        "```ts {#failing}\nexport const answer: number = (() => {\n  throw new Error('No answer.');\n})();\n```",
        '```ts {#drawing}\n' +
          "import {view} from 'typerion:view';\n" +
          "import {answer} from 'cell:failing';\n" +
          'view.textContent = String(answer);\n' +
          '```',
        '```html {for=drawing}\n<div data-view style="min-height: 80px"></div>\n```'
      ].join('\n\n')
    );
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    await expect
      .element(screen.getByText('Skipped because cell failing did not finish.'), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    expect(screen.getByRole('status', {name: 'Loading the view…'}).query()).toBeNull();
  },
  TEST_TIMEOUT_MS
);

test(
  'on a wide screen the prose runs the reading measure, centred on the same line as the views beside it',
  async () => {
    await page.viewport(WIDE_SCREEN.width, WIDE_SCREEN.height);
    const source = await prepare(
      [
        `<!-- cell opening -->\n\n${LONG_PROSE.slice(0, 600)}`,
        '```ts {#drawing}\n' +
          "import {view} from 'typerion:view';\n" +
          "view.textContent = 'A view';\n" +
          '```',
        '```html {for=drawing}\n<div data-view style="min-height: 80px"></div>\n```'
      ].join('\n\n')
    );
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    const view = screen.getByTitle('View of cell drawing', {exact: true});
    await expectViewFrameText(view, 'A view');
    const proseElement = screen.container.querySelector('[data-text-prose]')!;
    const prose = proseElement.getBoundingClientRect();
    const frame = view.element().getBoundingClientRect();
    const lineCharacters = prose.width / readAverageCharacterPx(proseElement);

    expect(prose.width).toBe(readReadingMeasurePx());
    expect(lineCharacters).toBeGreaterThanOrEqual(READING_LINE_CHARACTERS.min);
    expect(lineCharacters).toBeLessThanOrEqual(READING_LINE_CHARACTERS.max);
    expect(prose.left + prose.width / 2).toBeCloseTo(frame.left + frame.width / 2, 0);
  },
  TEST_TIMEOUT_MS
);

test(
  'a view shows its drawing and controls and none of its exports, its controls no wider than the figure, centred under it',
  async () => {
    await page.viewport(WIDE_SCREEN.width, WIDE_SCREEN.height);
    const source = await prepare(
      [
        '```ts {#drawing}\n' +
          "import {slider} from 'typerion:input';\n" +
          "import {view} from 'typerion:view';\n" +
          "export const temperature = slider({label: 'Temperature', min: 0, max: 10, step: 1, value: 5});\n" +
          'export const peak = temperature.get() * 100;\n' +
          'view.textContent = `Peak ${peak}`;\n' +
          '```',
        '```html {for=drawing}\n<div data-view style="min-height: 80px"></div>\n```'
      ].join('\n\n')
    );
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    const frame = screen.getByTitle('View of cell drawing', {exact: true});
    await expectViewFrameText(frame, 'Peak 500');
    const slider = screen.getByRole('slider', {name: 'Temperature'});
    await expect.element(slider).toBeVisible();

    expect(screen.getByLabelText('Values of cell drawing').query()).toBeNull();
    const row = screen.getByLabelText('Controls of cell drawing').element().getBoundingClientRect();
    const drawn = frame.element().getBoundingClientRect();
    expect(row.width).toBeLessThanOrEqual(readSizePx('split-column'));
    expect(row.left + row.width / 2).toBeCloseTo(drawn.left + drawn.width / 2, 0);
  },
  TEST_TIMEOUT_MS
);

test(
  'a cell with controls and no table shows its controls in place of its exports, as a section of its card',
  async () => {
    await page.viewport(WIDE_SCREEN.width, WIDE_SCREEN.height);
    const source = await prepare(
      [`<!-- cell opening -->\n\n${LONG_PROSE.slice(0, 400)}`, sliderCell(3, 7)].join('\n\n')
    );
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    const slider = screen.getByRole('slider', {name: 'Amount'});
    await expect.element(slider).toBeVisible();

    expect(screen.getByLabelText('Values of cell measure').query()).toBeNull();
    const card = screen.container.querySelector('[data-cell="measure"]')!.getBoundingClientRect();
    const controls = screen.getByLabelText('Controls of cell measure').element();
    const section = controls.closest('[data-card-section]')!.getBoundingClientRect();
    expect(section.width).toBeCloseTo(card.width - 2, 0);
    expect(card.width).toBeLessThanOrEqual(readSizePx('split-column'));
  },
  TEST_TIMEOUT_MS
);

test(
  'a data cell shows its table alone, and a plain cell its values',
  async () => {
    const source = await prepare(
      [
        '```csv {#rows}\nname,kelvin\nRigel,12100\nBetelgeuse,3600\n```',
        '```ts {#answer}\nexport const answer = 42;\n```'
      ].join('\n\n')
    );
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);

    await expect.element(screen.getByRole('group', {name: 'Table of cell rows'})).toBeVisible();
    await waitForValue('answer', 'answer', '42');
    expect(screen.getByLabelText('Values of cell rows').query()).toBeNull();
  },
  TEST_TIMEOUT_MS
);

test(
  'reloads once for a page form newer than it knows, rendering nothing from it',
  async () => {
    const source = withPageVersion(await prepare(PAGE_CELL), READER_PAGE_VERSION + 1);
    const reloads: string[] = [];
    const storage = createStorage();

    const screen = await render(
      <NotebookReader
        source={source}
        sandboxOrigin={SANDBOX_ORIGIN}
        browser={fakeBrowser(storage, reloads)}
      />
    );

    await expect.poll(() => reloads.length).toBe(1);
    expect(screen.container.textContent).toBe('');
  },
  TEST_TIMEOUT_MS
);

test(
  "says a newer page can't be shown yet once its one reload is spent, and never reloads again",
  async () => {
    const source = withPageVersion(await prepare(PAGE_CELL), READER_PAGE_VERSION + 1);
    const reloads: string[] = [];
    const storage = createStorage();
    claimPageReload(storage, PAGE_ADDRESS, READER_PAGE_VERSION + 1);

    const screen = await render(
      <NotebookReader
        source={source}
        sandboxOrigin={SANDBOX_ORIGIN}
        browser={fakeBrowser(storage, reloads)}
      />
    );

    await expect.element(screen.getByRole('alert')).toHaveTextContent(NEWER_PAGE);
    expect(reloads).toEqual([]);
  },
  TEST_TIMEOUT_MS
);

test.each([
  ['no session storage', () => undefined],
  ['a session storage that throws', () => createStorage('refusing')]
])(
  "says a newer page can't be shown yet without reloading when it has %s",
  async (_case, readStorage) => {
    const source = withPageVersion(await prepare(PAGE_CELL), READER_PAGE_VERSION + 1);
    const reloads: string[] = [];
    const browser = {...fakeBrowser(createStorage(), reloads), sessionStorage: readStorage};

    const screen = await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} browser={browser} />
    );

    await expect.element(screen.getByRole('alert')).toHaveTextContent(NEWER_PAGE);
    expect(reloads).toEqual([]);
  },
  TEST_TIMEOUT_MS
);

test.each([READER_PAGE_VERSION, READER_PAGE_VERSION - 1])(
  'renders a page form of version %i, which this reader knows',
  async version => {
    const source = withPageVersion(await prepare(PAGE_CELL), version);
    const reloads: string[] = [];

    const screen = await render(
      <NotebookReader
        source={source}
        sandboxOrigin={SANDBOX_ORIGIN}
        browser={fakeBrowser(createStorage(), reloads)}
      />
    );

    await expect.element(screen.getByRole('heading', {name: 'Standalone reader'})).toBeVisible();
    expect(reloads).toEqual([]);
  },
  TEST_TIMEOUT_MS
);

test(
  'a reader whose runtime never loads says so after 15 s with Try again',
  async () => {
    const source = await prepare('```ts {#value}\nexport const value = 1;\n```');
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SILENT_SANDBOX_ORIGIN} />);

    await expect
      .element(screen.getByText('The notebook couldn’t start.'), {timeout: RUNTIME_LOAD_MS + LOAD_MARGIN_MS})
      .toBeVisible();
    await expect.element(screen.getByRole('button', {name: 'Try again', exact: true})).toBeVisible();
  },
  RUNTIME_LOAD_MS * 2
);

test(
  'a reader keeps automatic outcomes silent and names a requested retry without moving focus',
  async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const source = await prepare(
      [
        sliderCell(5, 1),
        "```ts {#limit}\nimport {amount} from 'cell:measure';\nif (amount.get() > 5 || amount.get() < 2) {\n  throw new Error('Out of range.');\n}\nexport const kept = amount.get();\n```",
        "```ts {#broken}\nthrow new Error('Broken from the start.');\n```"
      ].join('\n\n')
    );
    const opening = recordLiveSpeech();
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    await waitForValue('limit', 'kept', '5');
    await expect
      .element(screen.getByText(/Broken from the start\./), {timeout: LOAD_TIMEOUT_MS})
      .toBeVisible();
    await observeDeferredSpeech();
    expect(opening.read()).toEqual([]);
    opening.stop();

    const moving = recordLiveSpeech();
    await nudgeAmount(1);
    await expect.element(screen.getByText(/Out of range\./), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await commands.waitForRuntimeIdle();
    await observeDeferredSpeech();
    moving.stop();
    expect(moving.read()).toEqual([]);
    await expect.element(page.getByRole('slider', {name: 'Amount'})).toHaveFocus();
    const retry = screen.getByRole('button', {name: 'Run again cell broken', exact: true});
    const requested = recordLiveSpeech();
    onTestFinished(requested.stop);
    await userEvent.click(retry);
    await commands.waitForRuntimeIdle();
    await observeDeferredSpeech();
    expect(requested.read()).toEqual(['Cell broken failed: Error: Broken from the start.']);
    await expect.element(retry).toHaveFocus();
  },
  TEST_TIMEOUT_MS
);

test(
  'a reader speaks one settled readout through the shared announcer and leaves its input focused',
  async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const source = await prepare(
      "```ts {#gauge}\nimport {slider} from 'typerion:input';\nimport {computed} from 'typerion:signal';\nimport {readout} from 'typerion:view';\nexport const amount = slider({label: 'amount', min: 0, max: 100, value: 40});\nreadout(computed(() => `${amount.get()}% in blue`));\n```\n\n```html {for=gauge}\n<div>A gauge</div>\n```"
    );
    const screen = await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} />);
    const readout = screen.getByLabelText('Readout of cell gauge');
    await expect.element(readout, {timeout: LOAD_TIMEOUT_MS}).toHaveTextContent('40% in blue');
    await commands.waitForRuntimeIdle();
    await observeDeferredSpeech();
    const speech = recordLiveSpeech();
    onTestFinished(speech.stop);
    const amount = screen.getByRole('textbox', {name: 'amount, typed', exact: true});
    for (const value of ['50', '60']) {
      await userEvent.fill(amount, value);
      await userEvent.keyboard('{Enter}');
      await expect.element(readout).toHaveTextContent(`${value}% in blue`);
    }
    await observeDeferredSpeech();
    expect(speech.read()).toEqual(['Cell gauge updated: 60% in blue']);
    expect(document.querySelector('[role="log"][aria-live="polite"]')?.textContent).toContain(
      'Cell gauge updated: 60% in blue'
    );
    await expect.element(amount).toHaveFocus();
  },
  TEST_TIMEOUT_MS
);

test(
  'a recorded reader shows its first render with no runtime, and each live result replaces its own',
  async () => {
    const source = await prepare(
      [
        '```ts {#stars}\nexport const count = 42;\n```',
        '<!-- cell tally -->\nThe sky holds ${cell.stars.count} stars.',
        '```ts {#chart}\nimport {svg} from "typerion:view";\nsvg(\'<svg viewBox="0 0 2 1"><desc>Live star chart</desc></svg>\');\n```'
      ].join('\n\n')
    );
    const record = recordOf(
      [
        'stars',
        {
          ...RECORDED_CELL,
          display: {
            kind: 'table',
            columns: [{name: 'star', align: 'start'}],
            rows: [['Vega']],
            rowCount: 1
          }
        }
      ],
      ['tally', {...RECORDED_CELL, text: ['41']}],
      [
        'chart',
        {
          ...RECORDED_CELL,
          display: {
            kind: 'svg',
            markup:
              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><desc>Recorded star chart</desc></svg>'
          },
          sizing: {
            display: [
              {fromWidth: 0, height: 100, slope: 0},
              {fromWidth: 200, height: 100, slope: 0.5}
            ]
          }
        }
      ]
    );

    const silent = await render(
      <NotebookReader source={source} sandboxOrigin={SILENT_SANDBOX_ORIGIN} record={record} />
    );
    await expect.element(silent.getByText('The sky holds 41 stars.')).toBeVisible();
    await expect.element(silent.getByRole('cell', {name: 'Vega', exact: true})).toBeVisible();
    const figure = silent.getByRole('region', {name: 'Output of cell chart'}).getByRole('figure');
    await expect.element(figure).toHaveAttribute('data-pending', 'true');
    await expect.element(figure.getByRole('button')).toBeDisabled();
    // The figure holds its width-specific recorded height before its sandbox can report one.
    const box = figure.element().getBoundingClientRect();
    expect(box.width).toBeGreaterThan(200);
    expect(box.height).toBe(Math.ceil(100 + 0.5 * (box.width - 200)));
    await silent.unmount();

    const live = await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} record={record} />
    );
    await expect.element(live.getByText('The sky holds 42 stars.'), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
    await expect.element(live.getByRole('cell', {name: 'Vega', exact: true})).not.toBeInTheDocument();
    await expect
      .element(live.getByRole('figure', {name: 'Live star chart. Cell chart.'}), {timeout: LOAD_TIMEOUT_MS})
      .toBeInTheDocument();
  },
  TEST_TIMEOUT_MS
);

test(
  'a recorded reader keeps its data and reserved box available while figure bytes are pending',
  async () => {
    const source = await prepare('```ts {#chart}\nexport const drawn = 1;\n```');
    const json = JSON.stringify({
      kind: 'svg',
      markup: '<svg viewBox="0 0 100 100"><desc>Recorded rain</desc><rect width="50" height="80"/></svg>'
    });
    const hash = await computeTextSha256(json);
    const drawing = createDeferred<string | undefined>();
    const record = recordOf([
      'chart',
      {
        ...RECORDED_CELL,
        display: {
          kind: 'figure',
          hash,
          data: {columns: [{name: 'x', align: 'end'}], rows: [['1']], rowCount: 1}
        },
        sizing: {display: [{fromWidth: 0, height: 120, slope: 0}]}
      }
    ]);

    const screen = await render(
      <NotebookReader
        source={source}
        sandboxOrigin={SILENT_SANDBOX_ORIGIN}
        record={record}
        readRecordedFigure={async file => (file === hash ? drawing.promise : undefined)}
      />
    );

    await expect.element(screen.getByRole('button', {name: 'Show data'})).toBeVisible();
    const figure = screen.container.querySelector('[data-display-cell="chart"]');
    expect(figure?.getBoundingClientRect().height).toBe(120);
    await userEvent.click(screen.getByRole('button', {name: 'Show data'}));
    await expect.element(screen.getByRole('cell', {name: '1', exact: true})).toBeVisible();
    drawing.resolve(json);
    await screen.unmount();
  },
  TEST_TIMEOUT_MS
);

test.each([
  ['static prose', '<!-- cell intro -->\nThe complete introduction.'],
  ['code without reader output', '```ts {#setup read=code}\nexport const value = 42;\n```'],
  ['hidden output', '```ts {#hidden read=""}\nexport const value = 42;\n```'],
  ['definitions only', '```ts {#definitions}\nexport const value = 42;\n```'],
  ['clean empty output', '```ts {#empty}\nvoid 0;\n```']
])(
  'a recording with %s has no omitted outputs',
  async (_kind, body) => {
    const source = await prepare(body);
    const identity = {
      notebookHash: 'a'.repeat(64),
      frameCssHash: 'b'.repeat(64),
      ...computeRecordingCells(source)
    };
    const recorder: PageRecorder = {};
    Object.assign(window, {[PAGE_RECORDER]: recorder});
    onTestFinished(() => {
      Reflect.deleteProperty(window, PAGE_RECORDER);
    });
    await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} recordingIdentity={identity} />
    );
    await expect.poll(() => recorder.ran !== undefined, {timeout: LOAD_TIMEOUT_MS}).toBe(true);
    await recorder.ran;
    const finished = await recorder.finish?.([]);
    expect(finished?.manifest.omitted).toEqual([]);
    const {snapshot} = await readRecordedView(finished!.manifest, identity, async () => undefined);
    expect(snapshot.omitted).toEqual([]);
  },
  TEST_TIMEOUT_MS
);

test(
  'a reader a recorder drives runs every cell and hands back a record that reads without a runtime, on other frames too',
  async () => {
    const source = await prepare(
      [
        "```ts {#stars}\nimport {table} from 'typerion:view';\nexport const count = 42;\ntable([{star: 'Vega'}]);\n```",
        LONG_PROSE,
        '<!-- cell tally -->\nThe sky holds ${cell.stars.count} stars.'
      ].join('\n\n')
    );
    const identity = {
      notebookHash: 'a'.repeat(64),
      frameCssHash: 'b'.repeat(64),
      ...computeRecordingCells(source)
    };
    const recorder: PageRecorder = {};
    Object.assign(window, {[PAGE_RECORDER]: recorder});
    onTestFinished(() => {
      Reflect.deleteProperty(window, PAGE_RECORDER);
    });

    const recorded = await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} recordingIdentity={identity} />
    );
    await expect.poll(() => recorder.ran !== undefined, {timeout: LOAD_TIMEOUT_MS}).toBe(true);
    await recorder.ran;
    const finished = await recorder.finish?.([]);
    if (finished === undefined) {
      throw new Error('The reader gave its recorder nothing to finish.');
    }
    await recorded.unmount();
    Reflect.deleteProperty(window, PAGE_RECORDER);

    const assets = new Map(finished.assets);
    // Read as after a deploy that changed the frames, which leaves the record's values standing.
    const {snapshot: record, frames} = await readRecordedView(
      finished.manifest,
      {...identity, frameCssHash: 'c'.repeat(64)},
      async hash => assets.get(hash)
    );
    expect(frames).toBe('other');
    // The tally sits a long article below the fold, where a reader alone would not have run it yet.
    expect([...record.cells.keys()]).toEqual(['stars', 'tally']);
    // The table is kept whole, as a file the record names, for a reader to query before it runs.
    const stars = record.cells.get('stars');
    const whole =
      stars?.status === 'finished' && stars.display?.kind === 'table' ? stars.display.whole : undefined;
    expect(assets.get(whole ?? '')).toBe(
      '{"rowCount":1,"columns":[{"name":"star","align":"start","texts":["Vega"]}]}'
    );
    const screen = await render(
      <NotebookReader source={source} sandboxOrigin={SILENT_SANDBOX_ORIGIN} record={record} />
    );
    await expect.element(screen.getByText('The sky holds 42 stars.')).toBeInTheDocument();
  },
  TEST_TIMEOUT_MS
);

test(
  'a figure draw failure is recorded as a per-cell error rather than a clean execution',
  async () => {
    const source = await prepare(
      "```ts {#broken}\nimport {chart} from 'typerion:view';\nchart({$schema: 'https://vega.github.io/schema/vega-lite/v6.json', mark: 'no-such-mark'} as never);\n```"
    );
    const identity = {
      notebookHash: 'a'.repeat(64),
      frameCssHash: 'b'.repeat(64),
      cellNames: new Set(['broken'])
    };
    const recorder: PageRecorder = {};
    Object.assign(window, {[PAGE_RECORDER]: recorder});
    onTestFinished(() => {
      Reflect.deleteProperty(window, PAGE_RECORDER);
    });
    const screen = await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} recordingIdentity={identity} />
    );
    await expect.element(screen.getByRole('alert')).toBeVisible();
    const finished = await recorder.finish?.([]);
    expect(finished?.manifest.cells).toContainEqual([
      'broken',
      expect.objectContaining({status: 'failed', error: expect.any(String)})
    ]);
  },
  TEST_TIMEOUT_MS
);

test(
  'a recorded reader whose cell never finishes hands back what finished, naming the stuck cell',
  async () => {
    const source = await prepare(
      [
        '```ts {#done}\nexport const count = 42;\n```',
        '```ts {#spin}\nexport const value: number = await new Promise(() => {});\n```',
        "```ts {#waits}\nimport {value} from 'cell:spin';\nexport const doubled = value * 2;\n```"
      ].join('\n\n')
    );
    const identity = {
      notebookHash: 'a'.repeat(64),
      frameCssHash: 'b'.repeat(64),
      ...computeRecordingCells(source)
    };
    const recorder: PageRecorder = {};
    Object.assign(window, {[PAGE_RECORDER]: recorder});
    onTestFinished(() => {
      Reflect.deleteProperty(window, PAGE_RECORDER);
    });

    const spinStarted = waitForStart('spin');

    await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} recordingIdentity={identity} />
    );
    await waitForValue('done', 'count', '42');
    await spinStarted;
    const finished = await recorder.finish?.([]);
    if (finished === undefined) {
      throw new Error('The reader gave its recorder nothing to finish.');
    }

    expect(finished.stuck).toEqual(['spin']);
    expect(finished.manifest.omitted).toEqual(['spin', 'waits']);
    expect(finished.manifest.cells.map(([name]) => name)).toEqual(['done']);
  },
  TEST_TIMEOUT_MS
);

/*
 * Helpers.
 */

/** The average width of a character in `element`'s own font. */
/** Where an element's first line of text starts. */
function readTextLeft(element: Element): number {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: node =>
      (node.textContent ?? '').trim() === '' ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT
  });
  const text = walker.nextNode();
  if (text === null) {
    throw new Error('The element has no text to measure.');
  }
  const range = document.createRange();
  range.selectNodeContents(text);
  return range.getClientRects()[0]!.left;
}

function readAverageCharacterPx(element: Element): number {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = getComputedStyle(element).font;
  return context.measureText(PANGRAM).width / PANGRAM.length;
}

/** The reading measure in pixels, as the design system's token sets it at this page's text size. */
function readReadingMeasurePx(): number {
  return readSizePx('readable-column');
}

/** A design-system size in pixels, at this page's text size. */
function readSizePx(token: string): number {
  const probe = document.createElement('div');
  probe.style.width = `var(--ty-sizes-${token})`;
  document.body.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

async function prepare(
  body: string,
  resolve: DependencyResolver = async () => ({kind: 'missing'})
): Promise<NotebookReaderSource> {
  const parsed = readNotebookFile(
    `---\ntyperion: 1\ntitle: Standalone reader\nsummary: A live article.\n---\n\n${body}\n`
  );
  if (parsed.notebook === undefined) {
    throw new Error(`The reader fixture did not parse: ${JSON.stringify(parsed.problems)}`);
  }
  const notebook = parsed.notebook;
  const checker = createNotebookChecker({resolve});
  try {
    const outcome = await checker.check(notebook);
    if (outcome.kind !== 'checked') {
      throw new Error(outcome.message);
    }
    expect(outcome.result.problems).toEqual([]);
    return await prepareNotebookReader({notebook, build: outcome.result, idPrefix: 'standalone-reader'});
  } finally {
    checker.dispose();
  }
}

function sliderCell(value: number, multiplier: number): string {
  return (
    '```ts {#measure}\n' +
    "import {slider} from 'typerion:input';\n" +
    `export const amount = slider({label: 'Amount', min: 0, max: 10, step: 1, value: ${value}});\n` +
    `export const total = amount.get() * ${multiplier};\n` +
    '```'
  );
}

async function nudgeAmount(steps: number): Promise<void> {
  (page.getByRole('slider', {name: 'Amount'}).element() as HTMLElement).focus();
  await userEvent.keyboard('{ArrowRight}'.repeat(steps));
}

function readValue(cellName: string, exportName: string): string | undefined {
  const values = document.querySelector(`[aria-label="Values of cell ${cellName}"]`);
  return readInspectedValue(values, exportName);
}

/** A slider cell followed by the prose line that says its total. */
function withTotal(cell: string): string {
  return `${cell}\n\n<!-- cell said -->\n\nTotal \${cell.measure.total}.`;
}

async function expectProse(text: string): Promise<void> {
  await expect.element(page.getByText(text, {exact: true}), {timeout: LOAD_TIMEOUT_MS}).toBeVisible();
}

/**
 * Settles once the runtime reports `cellName` started, after every listener on the window has heard it.
 * @sideEffect Listens to the window's messages until then.
 */
function waitForStart(cellName: string): Promise<void> {
  return new Promise(resolve => {
    const hear = (event: MessageEvent<unknown>): void => {
      const parsed = v.safeParse(runtimeEnvelopeSchema, event.data);
      const heard = parsed.success ? parsed.output.event : undefined;
      if (heard?.type === 'cell-started' && heard.name === cellName) {
        window.removeEventListener('message', hear);
        requestAnimationFrame(() => resolve());
      }
    };
    window.addEventListener('message', hear);
  });
}

async function waitForValue(cellName: string, exportName: string, value: string): Promise<void> {
  await expect.poll(() => readValue(cellName, exportName), {timeout: LOAD_TIMEOUT_MS}).toBe(value);
}

async function publish(body: string): Promise<PublishedNotebookSnapshot> {
  const source = `---\ntyperion: 1\n---\n\n${body}`;
  return {source, manifest: [], sha256: await computePublishedNotebookHash(source, [])};
}

function withPageVersion(source: NotebookReaderSource, version: number): NotebookReaderSource {
  return {...source, page: {...source.page, version}};
}

/** A browser whose reloads are recorded, at a fixed address, with `storage` as its session storage. */
function fakeBrowser(storage: Storage, reloads: string[]): ReaderBrowser {
  return {
    reload: () => reloads.push(PAGE_ADDRESS),
    sessionStorage: () => storage,
    address: () => PAGE_ADDRESS
  };
}

/** A session storage of its own, or one that refuses every read and write, as a locked-down browser's. */
function createStorage(behavior: 'keeping' | 'refusing' = 'keeping'): Storage {
  const items = new Map<string, string>();
  const refuse = () => {
    throw new DOMException('Storage is disabled.', 'SecurityError');
  };
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    key: index => [...items.keys()][index] ?? null,
    getItem: key => (behavior === 'refusing' ? refuse() : (items.get(key) ?? null)),
    setItem: (key, value) => (behavior === 'refusing' ? refuse() : void items.set(key, value)),
    removeItem: key => void items.delete(key)
  };
}

/**
 * The record a recorder makes of `source`, every cell run to its first result.
 * @sideEffect Renders the page for a recorder, then unmounts it.
 */
async function recordReader(source: NotebookReaderSource): Promise<RecordedViewSnapshot> {
  const identity = {
    notebookHash: 'a'.repeat(64),
    frameCssHash: 'b'.repeat(64),
    ...computeRecordingCells(source)
  };
  const recorder: PageRecorder = {};
  Object.assign(window, {[PAGE_RECORDER]: recorder});
  try {
    const recording = await render(
      <NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} recordingIdentity={identity} />
    );
    await expect.poll(() => recorder.ran !== undefined, {timeout: LOAD_TIMEOUT_MS}).toBe(true);
    await recorder.ran;
    const finished = await recorder.finish?.([]);
    if (finished === undefined) {
      throw new Error('The reader gave its recorder nothing to finish.');
    }
    await recording.unmount();
    const assets = new Map(finished.assets);
    const {snapshot} = await readRecordedView(finished.manifest, identity, async hash => assets.get(hash));
    return snapshot;
  } finally {
    Reflect.deleteProperty(window, PAGE_RECORDER);
  }
}

function recordOf(...cells: readonly (readonly [string, RecordedCellSnapshot])[]): RecordedViewSnapshot {
  return {version: 2, notebookHash: '', frameCssHash: '', cells: new Map(cells), omitted: []};
}
