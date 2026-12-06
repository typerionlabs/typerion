import {computeTextSha256} from '@typerionlabs/format/hash';
import {PYODIDE_CORE_FILES, PYODIDE_URL} from '@typerionlabs/python/distribution';
import {computeSha256} from '@typerionlabs/python/hash';
import * as v from 'valibot';
import {afterEach, describe, expect, inject, onTestFailed, test, vi} from 'vite-plus/test';
import {commands} from 'vitest/browser';

import {createBarrier} from '#/barrier.fixture.ts';
import {
  checkSandboxOrigin,
  createLatestCheck,
  createRunTracker,
  createRuntimeHost,
  createTableQueries,
  MAX_MESSAGES_PER_SECOND,
  R_QUESTION_BOUND_MS,
  RUNTIME_LOAD_MS
} from '#/createRuntimeHost.ts';
import type {FileAnswer, RuntimeLoad} from '#/createRuntimeHost.ts';
import {listenForFrameHeight} from '#/frameHeight.ts';
import {computeFrameUrl, computeViewFrameName, FRAME_SANDBOX} from '#/frames.ts';
import {prepareCapturedGraph} from '#/lib/capturedGraph.ts';
import {readRecordedTable} from '#/lib/recordedTable.ts';
import {queryTableData} from '#/lib/tableQuery.ts';
import {
  disposers,
  EXPORT_PREVIEW_BARRIER,
  readCellResult,
  readExport,
  readFixture,
  readFixturePackages,
  readShownColumnNames,
  runAndWait,
  runFixture,
  SANDBOX_ORIGIN,
  startRuntime,
  waitForExportPreviewBarrier
} from '#/runtimeHost.fixture.ts';
import type {CellResult, Runtime} from '#/runtimeHost.fixture.ts';
import {LOOP_STOPPED_MESSAGE} from '#/sandbox/loopCheck.ts';
import {PACKAGE_INDEX_URL} from '#/sandbox/r/rPackages.ts';
import {describeUnreadUrl} from '#/sandbox/urlReads.ts';
import type {RunDependencies} from '#/schemas/capturedGraph.ts';
import {RECORDED_TABLE_ID} from '#/schemas/displays.ts';
import {MAX_FRAME_HEIGHT} from '#/schemas/limits.ts';
import {MAX_DROP_CELLS, RUNTIME_CHANNEL, runtimeEnvelopeSchema} from '#/schemas/messages.ts';
import type {FrameTheme, RunCell, RuntimeMessage} from '#/schemas/messages.ts';
import type {TablePage, TableQuery} from '#/schemas/tables.ts';
import {CHART_FONT_FACES, CHART_FONT_FAMILY} from '#/theme.ts';

/*
 * Constants.
 */

/** A resize observer sees the preceding layout before the next two paints finish. */
const VIEW_REPORT_FRAMES = 2;

const REFUSING_SANDBOX_ORIGIN = inject('refusingSandboxOrigin');

/** Rows of a hundred characters each, past what a record keeps of a table. */
const HUGE_TABLE_ROWS = 30_000;

/** Longer than the loop check's budget, which a loop runs through before it's stopped. */
const LOOP_TEST_TIMEOUT_MS = 20_000;

const HOST_SECRET_KEY = 'typerion-host-secret';

/** A version of a package that doesn't exist, which esm.sh answers with an error. */
const MISSING_PACKAGE_URL = 'https://esm.sh/clsx@0.0.0-typerion-missing?target=es2022';

/** Longer than the runtime waits for a view frame to come before it fails the cell. */
const MISSING_VIEW_TEST_TIMEOUT_MS = 10_000;

/** A growing frame would report another height on each of these layout passes. */
const FRAME_SETTLE_FRAMES = 30;

/** A port nothing listens on, so a read of it gets no response at all. */
const UNREACHABLE_HOST = '127.0.0.1:1';

const NOT_FOUND_STATUS = 404;

const DRAWN = {
  dark: 'dark rgb(129, 194, 253) rgb(11, 14, 20)',
  light: 'light rgb(41, 99, 202) rgb(243, 245, 249)'
} as const;

const READER_FILE_NATIVE_TIMEOUT_MS = 120_000;
const PYTHON_TABLE_TIMEOUT_MS = 120_000;
const CHART_PICK_NATIVE_TIMEOUT_MS = 120_000;

const TARGETED_TICK_MS = 10;

/** Real sandbox intervals prove disposal against the browser's queue, outside Vitest's host clock. */
const DISPOSAL_TICK_MS = 10;

const EMPTY_READER_FILE_CELL = {
  name: 'upload',
  javascript: `import {file} from 'typerion:input';
export const picked = file({accept: ['.txt'], label: 'Notes'});
export const fallback = picked.isEmpty ? 7 : (await picked.get().text()).length;`
} satisfies RunCell;

const READER_FILE_CONSUMERS = [
  {
    name: 'reader',
    language: 'python',
    source: `from cell.upload import fallback
answer = fallback + 1
__all__ = ['answer']`
  },
  {
    name: 'reader',
    language: 'r',
    source: `#' @export
answer <- cell.upload::fallback + 1`
  }
] satisfies readonly RunCell[];

const READER_FILE_ORIGINS = [
  {
    language: 'python',
    source: `import os
from pathlib import Path
import typerion.input as ui
picked = ui.file(accept=['.txt'], multiple=True, label='Notes')
if not picked:
    raise ValueError('Choose notes before reading.')
names = [file.name for file in picked]
sizes = [file.size for file in picked]
checksums = [sum(Path(file).read_bytes()) for file in picked]
paths = [os.fspath(file) for file in picked]
__all__ = ['picked', 'names', 'sizes', 'checksums', 'paths']`,
    large: `import os
import typerion.input as ui
picked = ui.file(label='Bytes')
if picked is None:
    raise ValueError('Choose bytes before reading.')
with open(picked, 'rb') as stream:
    first = stream.read(1)[0]
    stream.seek(-1, os.SEEK_END)
    last = stream.read(1)[0]
answer = [os.stat(picked).st_size, first, last]
__all__ = ['answer']`
  },
  {
    language: 'r',
    source: `#' @export
picked <- typerion::file(accept = c(".txt"), multiple = TRUE, label = "Notes")
if (length(picked) == 0) stop("Choose notes before reading.")
#' @export
names <- picked$name
#' @export
sizes <- picked$size
#' @export
checksums <- unname(vapply(as.character(picked), function(path) {
  sum(as.integer(readBin(path, "raw", n = file.info(path)$size)))
}, numeric(1)))
#' @export
paths <- picked$path`,
    large: `picked <- typerion::file(label = "Bytes")
if (is.null(picked)) stop("Choose bytes before reading.")
stream <- file(picked, "rb")
first <- as.integer(readBin(stream, "raw", n = 1))
invisible(seek(stream, where = -1, origin = "end"))
last <- as.integer(readBin(stream, "raw", n = 1))
close(stream)
#' @export
answer <- c(file.info(picked)$size, first, last)`
  }
] satisfies readonly {readonly language: 'python' | 'r'; readonly source: string; readonly large: string}[];

/**
 * A cell in each language reading a CSV, a text and a photo through three file inputs, as an author
 * would: `"none"` for each input with no file, else the CSV's rows, the text's lines, and the photo's
 * size.
 */
const READER_FILE_KINDS = [
  {
    lane: 'TypeScript',
    cell: {
      name: 'reads',
      javascript: `import {file} from 'typerion:input';
const table = file({accept: ['.csv'], label: 'Table'});
const notes = file({accept: ['.txt'], label: 'Notes'});
const photo = file({accept: ['image/png'], label: 'Photo'});
const rows = table.isEmpty
  ? 'none'
  : (await table.get().text()).trim().split('\\n').slice(1).map(line => line.replace(',', '=')).join(';');
const lines = notes.isEmpty ? 'none' : (await notes.get().text()).split('\\n').filter(Boolean).join('|');
const drawn = photo.isEmpty ? undefined : await createImageBitmap(photo.get());
const size = drawn === undefined ? 'none' : \`\${drawn.width}x\${drawn.height}\`;
export const read = \`\${rows} \${lines} \${size}\`;`
    }
  },
  {
    lane: 'Python',
    cell: {
      name: 'reads',
      language: 'python',
      source: `import pandas as pd
from PIL import Image
import typerion.input as ui
table = ui.file(accept=['.csv'], label='Table')
notes = ui.file(accept=['.txt'], label='Notes')
photo = ui.file(accept=['image/png'], label='Photo')
rows = 'none' if table is None else ';'.join(f'{name}={peak}' for name, peak in pd.read_csv(table).itertuples(index=False))
lines = 'none' if notes is None else '|'.join(open(notes).read().splitlines())
size = 'none' if photo is None else 'x'.join(str(side) for side in Image.open(photo).size)
read = f'{rows} {lines} {size}'
__all__ = ['read']`
    }
  },
  {
    lane: 'R',
    cell: {
      name: 'reads',
      language: 'r',
      source: `table <- typerion::file(accept = ".csv", label = "Table")
notes <- typerion::file(accept = ".txt", label = "Notes")
photo <- typerion::file(accept = "image/png", label = "Photo")
rows <- "none"
if (!is.null(table)) {
  frame <- read.csv(table)
  rows <- paste(paste0(frame$name, "=", frame$peak), collapse = ";")
}
lines <- if (is.null(notes)) "none" else paste(readLines(notes, warn = FALSE), collapse = "|")
size <- "none"
if (!is.null(photo)) {
  header <- as.integer(readBin(photo, "raw", n = 24))
  side <- function(at) sum(header[at:(at + 3)] * 256^(3:0))
  size <- paste0(side(17), "x", side(21))
}
#' @export
read <- paste(rows, lines, size)`
    }
  }
] satisfies readonly {readonly lane: string; readonly cell: RunCell}[];

const READER_FILE_LARGE_BLOCK_BYTES = 1_000_000;
const READER_FILE_LARGE_MIDDLE_BLOCKS = 98;

const READER_FILE_NATIVE_LANGUAGES: readonly ('python' | 'r')[] = ['python', 'r'];

/** Long enough to download webR's index of packages from its repository. */
const R_INDEX_TIMEOUT_MS = 60_000;

/** Long enough for webR to start, run a cell and answer the questions after it. */
const R_SESSION_TIMEOUT_MS = 120_000;

/** Where webR's own files come from, which only an R lane that starts fetches. */
const WEBR_ORIGIN = 'https://webr.r-wasm.org/';

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

describe('checkSandboxOrigin', () => {
  test.each([
    ['https://typerion.dev', 'the app’s own origin'],
    ['https://typerion.dev:8443', 'the app’s host at another port'],
    ['https://notebooks.typerion.dev', 'a subdomain of the app’s host'],
    ['https://dev', 'a parent domain of the app’s host']
  ])('refuses %s, %s', sandboxOrigin => {
    expect(() => checkSandboxOrigin(sandboxOrigin, 'https://typerion.dev')).toThrow(
      /the app’s own origin|shares the app’s host/
    );
  });

  test('allows a host of its own, though its name ends in the app’s', () => {
    expect(() => checkSandboxOrigin('https://xtyperion.dev', 'https://typerion.dev', 'host')).not.toThrow();
  });

  test('cookie-free port separation accepts only another port, never shared storage or domain cookies', () => {
    const appOrigin = 'https://mac.tail1234.ts.net:5380';
    expect(() =>
      checkSandboxOrigin('https://mac.tail1234.ts.net:5381', appOrigin, 'cookie-free-port')
    ).not.toThrow();
    expect(() => checkSandboxOrigin(appOrigin, appOrigin, 'cookie-free-port')).toThrow(
      'the app’s own origin'
    );
    expect(() =>
      checkSandboxOrigin('https://sub.mac.tail1234.ts.net:5381', appOrigin, 'cookie-free-port')
    ).toThrow('shares the app’s host');
    expect(() =>
      checkSandboxOrigin('http://mac.tail1234.ts.net:5380', appOrigin, 'cookie-free-port')
    ).toThrow('shares the app’s host');
    expect(() =>
      checkSandboxOrigin('http://mac.tail1234.ts.net', 'https://mac.tail1234.ts.net:80', 'cookie-free-port')
    ).toThrow('shares the app’s host');
  });

  test('cookie-free port separation refuses an app cookie before creating a sandbox', () => {
    document.cookie = 'sandbox-isolation-probe=1; Path=/';
    try {
      expect(() =>
        checkSandboxOrigin(
          'https://mac.tail1234.ts.net:5381',
          'https://mac.tail1234.ts.net:5380',
          'cookie-free-port'
        )
      ).toThrow(/Remove.*cookies/);
    } finally {
      document.cookie = 'sandbox-isolation-probe=; Max-Age=0; Path=/';
    }
  });
});

describe('createRuntimeHost package stores', () => {
  test('refuses a store that is not a base address when the host is created, naming the option', () => {
    const frame = document.createElement('iframe');

    expect(() =>
      createRuntimeHost(frame, SANDBOX_ORIGIN, () => undefined, {
        theme: 'light',
        packageStores: {r: 'http://store.example.test/r'},
        readDataFile: () => Promise.resolve({kind: 'refused', message: 'Not read in this test.'})
      })
    ).toThrow('packageStores');
  });
});

describe('createRunTracker', () => {
  test('keeps an earlier active run and its real owners when an independent run finishes first', () => {
    const runs = createRunTracker();
    runs.track(0, ['slow', 'quick']);
    runs.startCell(0, 'slow');
    runs.track(1, ['slow', 'quick']);
    runs.startCell(1, 'quick');
    runs.finish(1, {currentRunId: 1, queued: []});

    expect(runs.checkIsInRun(0, 'slow')).toBe(true);
    runs.finish(0, {currentRunId: 1, queued: []});
    expect(runs.checkIsInRun(0, 'quick')).toBe(false);
    expect(runs.checkIsInRun(0, 'slow')).toBe(true);

    runs.track(2, ['slow', 'quick']);
    runs.startCell(2, 'slow');
    runs.finish(2, {currentRunId: 2, queued: []});
    expect(runs.checkIsInRun(0, undefined)).toBe(false);
    expect(runs.checkIsInRun(1, 'quick')).toBe(true);
  });

  test('keeps a completed held manifest while its actual start waits behind another lane', () => {
    const runs = createRunTracker();
    const names = ['slow', 'held', 'quick'];
    runs.track(0, names);
    runs.startCell(0, 'slow');
    runs.track(1, names);
    runs.finish(1, {currentRunId: 1, queued: []});
    runs.track(2, names);
    runs.startCell(2, 'quick');
    const completion = {currentRunId: 2, queued: [{runId: 1, names: ['held']}]};
    expect(runs.checkCompletion(completion)).toBe(true);
    expect(runs.checkCompletion({queued: [{runId: 99, names: ['held']}]})).toBe(false);
    expect(runs.checkCompletion({queued: [{runId: 1, names: ['absent']}]})).toBe(false);
    runs.finish(2, completion);
    expect(runs.checkIsInRun(1, 'held')).toBe(true);
    runs.startCell(1, 'held');
    runs.finish(0, {currentRunId: 2, queued: []});
    expect(runs.checkIsInRun(1, 'held')).toBe(true);
    runs.startCell(2, 'held');
    runs.finish(2, {currentRunId: 2, queued: []});
    expect(runs.checkIsInRun(1, undefined)).toBe(false);
  });

  test('accepts an in-flight completion after a drop without reviving the retired queued owner', () => {
    const runs = createRunTracker();
    const names = ['slow', 'held', 'quick'];
    runs.track(0, names);
    runs.startCell(0, 'slow');
    runs.track(1, names);
    runs.finish(1, {currentRunId: 1, queued: []});
    runs.track(2, names);
    runs.startCell(2, 'quick');
    const completion = {currentRunId: 2, queued: [{runId: 1, names: ['held']}]};
    runs.dropCells(new Set(['held']));
    expect(runs.checkCompletion(completion)).toBe(true);
    runs.finish(2, completion);
    expect(runs.checkIsInRun(1, undefined)).toBe(false);
    expect(runs.checkIsInRun(2, 'held')).toBe(false);
    runs.track(3, names);
    expect(runs.checkCompletion({...completion, currentRunId: 3})).toBe(true);
    runs.finish(3, {...completion, currentRunId: 3});
    expect(runs.checkIsInRun(1, 'held')).toBe(false);
    expect(runs.checkIsInRun(3, 'held')).toBe(true);
  });

  test('releases a skipped predecessor while retaining the current held cell and its controls', () => {
    const runs = createRunTracker();
    const controls = [{kind: 'toggle', id: 0, label: undefined, value: false}] as const;
    runs.track(0, ['a']);
    runs.startCell(0, 'a');
    runs.setControls('a', controls);
    runs.finish(0, {currentRunId: 0, queued: []});
    runs.track(1, ['a']);
    runs.skipCell(1, 'a');
    runs.finish(1, {currentRunId: 1, queued: []});
    runs.track(2, ['a']);
    runs.finish(2, {currentRunId: 2, queued: []});

    expect(runs.checkIsInRun(0, undefined)).toBe(false);
    expect(runs.checkIsInRun(1, undefined)).toBe(false);
    expect(runs.checkIsInRun(2, 'a')).toBe(true);
    expect(runs.readControls('a')).toEqual(controls);
  });

  test("forgets a cell's controls once no tracked run holds it", () => {
    const runs = createRunTracker();
    runs.track(0, ['knobs']);
    runs.setControls('knobs', [{kind: 'toggle', id: 0, label: undefined, value: false}]);
    runs.track(1, ['other']);
    runs.finish(0, {currentRunId: 1, queued: []});

    expect(runs.readControls('knobs')).toBeUndefined();
  });

  test('retains an owned private namespace until no current or kept root reaches it', () => {
    const cells = [
      {name: 'root', javascript: "export {value} from 'typerion:milo/library';"},
      {name: 'neighbor', javascript: 'export const value = 42;'}
    ] satisfies readonly RunCell[];
    const dependencies: RunDependencies = {
      imports: {'typerion:milo/library': 'entry'},
      importsByCell: {root: ['typerion:milo/library'], neighbor: []},
      modules: [
        {specifier: 'entry', javascript: "export * from 'private';", imports: ['private']},
        {specifier: 'private', javascript: 'export const value = 1;', imports: []}
      ],
      notebooks: [
        {
          specifier: 'typerion:milo/library',
          sha256: 'a'.repeat(64),
          entryModule: 'entry',
          cells: [{module: 'private', cell: {name: 'result'}}],
          imports: {},
          moduleUrlByPackage: {}
        }
      ]
    };
    const graph = prepareCapturedGraph(cells, dependencies, {});
    const runs = createRunTracker();
    runs.track(0, [...graph.names], graph);
    runs.startCell(0, 'private');
    runs.startCell(0, 'root');
    runs.finish(0, {currentRunId: 0, queued: []});
    runs.setControls('private', [{kind: 'toggle', id: 0, label: undefined, value: false}]);
    runs.track(1, [...graph.names], graph);
    runs.startCell(1, 'neighbor');
    runs.finish(1, {currentRunId: 1, queued: []});

    expect(runs.checkIsInRun(0, 'private')).toBe(true);
    runs.startCell(1, 'root');
    expect(runs.checkIsInRun(0, 'private')).toBe(true);
    expect(runs.readControls('private')).toBeDefined();

    runs.track(2, ['neighbor']);
    runs.finish(2, {currentRunId: 2, queued: []});
    expect(runs.checkIsTracked('private')).toBe(false);
    expect(runs.readControls('private')).toBeUndefined();
  });

  test('drops a name from every old run, without accepting its late result after name reuse', () => {
    const runs = createRunTracker();
    runs.track(0, ['gone', 'kept']);
    runs.track(1, ['gone', 'kept']);
    runs.setControls('gone', [{kind: 'toggle', id: 0, label: undefined, value: false}]);

    runs.dropCells(new Set(['gone', 'unknown']));
    expect(runs.readControls('gone')).toBeUndefined();
    expect(runs.checkIsTracked('gone')).toBe(false);
    runs.track(2, ['gone', 'kept']);

    expect(runs.checkIsInRun(0, 'gone')).toBe(false);
    expect(runs.checkIsInRun(1, 'gone')).toBe(false);
    expect(runs.checkIsInRun(2, 'gone')).toBe(true);
    expect(runs.checkIsInRun(0, 'kept')).toBe(true);
  });
});

describe('createTableQueries', () => {
  test('takes one answer per question, and none for a question never asked', async () => {
    const queries = createTableQueries<TablePage>();
    const first = queries.ask('table');
    const page = {rows: [], rowCount: 0, tableId: 1};

    queries.answer(first.requestId + 1, page);
    queries.answer(first.requestId, page);
    queries.answer(first.requestId, undefined);
    const second = queries.ask('table');
    queries.letGoAll();

    expect([await first.answer, await second.answer]).toEqual([page, undefined]);
  });

  test('lets the oldest question go unanswered past fifty waiting', async () => {
    const queries = createTableQueries<TablePage>();
    const [oldest, next] = Array.from({length: 51}, () => queries.ask('table'));
    const page = {rows: [], rowCount: 0, tableId: 0};

    queries.answer(next?.requestId ?? -1, page);

    expect([await oldest?.answer, await next?.answer]).toEqual([undefined, page]);
  });

  test('releases dropped cells only, and refuses their late table pages', async () => {
    const queries = createTableQueries<TablePage>();
    const gone = queries.ask('gone');
    const kept = queries.ask('kept');
    const page = {rows: [], rowCount: 0, tableId: 0};

    queries.dropCells(new Set(['gone']));
    queries.answer(gone.requestId, page);
    queries.answer(kept.requestId, page);

    expect([await gone.answer, await kept.answer]).toEqual([undefined, page]);
  });
});

describe('createLatestCheck', () => {
  test('answers only the newest question, and lets the rest go unchecked', async () => {
    const checks = createLatestCheck('unchecked');
    const older = checks.ask();
    const newer = checks.ask();

    checks.answer(older.requestId, 'late');
    checks.answer(newer.requestId, 'checked');
    checks.answer(newer.requestId, 'twice');
    const dropped = checks.ask();
    checks.letGo();

    expect([await older.answer, await newer.answer, await dropped.answer]).toEqual([
      'unchecked',
      'checked',
      'unchecked'
    ]);
  });
});

describe('a view frame’s height', () => {
  test('is reported only once the page has given the frame a width, and then at that width', async () => {
    const runtime = startRuntime();
    const frame = await addViewFrame('shown', 'light');
    frame.style.width = '0';
    const reports: number[] = [];
    disposers.push(listenForFrameHeight(frame, SANDBOX_ORIGIN, height => reports.push(height)));

    await runAndWait(runtime, [
      {
        name: 'shown',
        javascript: 'export const shown = 1;',
        viewShell: {html: '<p>A line of text long enough to wrap onto many lines at no width.</p>', css: ''}
      }
    ]);
    await waitForPaintFrames(VIEW_REPORT_FRAMES);
    const beforeWidth = [...reports];
    frame.style.width = '300px';

    await expect.poll(() => reports.at(-1)).toBeGreaterThan(0);
    expect(beforeWidth).toEqual([]);
  });
});

describe('createRuntimeHost', () => {
  test("reports the globals a TypeScript cell's body makes, after its result, and none of a library's own or past the text cap", async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {name: 'leaky', javascript: 'globalThis.sharedTotal = 3;\nexport const kept = 1;'},
      {name: 'library', javascript: 'globalThis.__lib__ = 1;\nexport const kept = 3;'},
      {name: 'long', javascript: `globalThis['${'x'.repeat(1001)}'] = 1;\nexport const kept = 4;`},
      {
        name: 'tidy',
        javascript: "import {table} from 'typerion:view';\ntable([{a: 1}]);\nexport const kept = 2;"
      }
    ]);

    const leaks = runtime.messages.filter(message => message.type === 'cell-leaked-globals');
    expect(leaks).toEqual([expect.objectContaining({name: 'leaky', names: ['sharedTotal']})]);
    const leakyFinished = runtime.messages.findIndex(
      message => message.type === 'cell-finished' && message.name === 'leaky'
    );
    const leaked = runtime.messages.findIndex(message => message.type === 'cell-leaked-globals');
    expect(leaked).toBeGreaterThan(leakyFinished);
  });

  test("never sends a run whose files break the lock's path rule", () => {
    const runtime = startRuntime();
    const cells = [{name: 'root', javascript: 'export const value = 1;'}];
    expect(() => runtime.host.run(cells, undefined, {files: {'data/../secret.csv': 'a'.repeat(64)}})).toThrow(
      "The run's files can't be read: `data/../secret.csv` has an empty"
    );
    expect(runtime.host.run(cells, undefined, {files: {'data/stars.csv': 'a'.repeat(64)}})).toBe(0);
  });

  test('refuses malformed graphs and direct dependency drops without changing the current run', () => {
    const runtime = startRuntime();
    const cells = [
      {name: 'root', javascript: "import {value} from 'typerion:milo/library'; export {value};"}
    ];
    const dependencies: RunDependencies = {
      imports: {'typerion:milo/library': 'entry'},
      importsByCell: {root: ['typerion:milo/library']},
      modules: [
        {specifier: 'entry', javascript: "export * from 'private';", imports: ['private']},
        {specifier: 'private', javascript: 'export const value = 1;', imports: []}
      ],
      notebooks: [
        {
          specifier: 'typerion:milo/library',
          sha256: 'a'.repeat(64),
          entryModule: 'entry',
          cells: [{module: 'private', cell: {name: 'result'}}],
          imports: {},
          moduleUrlByPackage: {}
        }
      ]
    };
    expect(runtime.host.run(cells, undefined, {dependencies, heldCells: ['root']})).toBe(0);
    expect(() => runtime.host.dropCells(['private'])).toThrow('internal dependency');
    expect(() =>
      runtime.host.run(cells, undefined, {
        dependencies: {...dependencies, imports: {'typerion:milo/library': 'private'}}
      })
    ).toThrow("dependencies can't run");
    expect(() =>
      runtime.host.run(cells, undefined, {
        dependencies: {
          ...dependencies,
          notebooks: [{...dependencies.notebooks[0], cranPins: {glue: {version: 'not a version'}}}]
        }
      })
    ).toThrow("`notebooks.0.cranPins.glue.version` isn't a version");
    expect(() =>
      runtime.host.run(
        [{name: 'plot', language: 'r', source: 'x', packages: {glue: {version: 'not a version'}}}],
        undefined,
        {
          dependencies
        }
      )
    ).toThrow("`0.packages.glue.version` isn't a version");
    expect(() => runtime.host.startCells(['root'])).not.toThrow();
    expect(runtime.host.run(cells, undefined, {dependencies})).toBe(1);
    runtime.host.dropCells(['root']);
    expect(() => runtime.host.startCells(['root'])).toThrow('current notebook');
    runtime.host.dispose();
  });

  test('captured review: queued roots retain one captured source instead of later caller mutation', async () => {
    const runtime = startRuntime();
    let source = 'export const value = 1;';
    let reads = 0;
    let nameReads = 0;
    const root = {
      get name() {
        nameReads += 1;
        return 'root';
      },
      get javascript() {
        reads += 1;
        return source;
      }
    };
    const dependencies: RunDependencies = {
      imports: {},
      importsByCell: {root: []},
      modules: [],
      notebooks: []
    };
    const runId = runtime.host.run([root], undefined, {dependencies});
    source = 'export const value = 2;';
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);

    expect(runtime.messages.flatMap(message => readExport(message, 'root', 'value') ?? [])).toEqual(['1']);
    expect(reads).toBe(1);
    expect(nameReads).toBe(1);
  });

  test('a sandbox whose server allows the app starts', async () => {
    const runtime = startRuntime();

    await runtime.waitFor(message => message.type === 'ready');
  });

  test.each([
    ['an editor', {r: 'https://store.example.test/r/'}],
    ['a reader', undefined]
  ] as const)(
    "%s's sandbox checks R packages against webR's index without starting R, and not once disposed",
    async (_host, packageStores) => {
      await commands.watchRequests();
      const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {packageStores});
      expect(await runtime.host.checkRPackages(['glue'])).toEqual({outcome: 'unchecked'});
      await runtime.waitFor(message => message.type === 'ready');

      expect(await runtime.host.checkRPackages(['glue', 'typerionmissing'])).toEqual({
        outcome: 'checked',
        missing: ['typerionmissing']
      });
      expect(runtime.messages.map(message => message.type)).toEqual(['ready']);
      const requested = await commands.readRequests();
      expect(requested).toContain(PACKAGE_INDEX_URL);
      expect(requested.filter(url => url.startsWith(WEBR_ORIGIN))).toEqual([]);
      const pending = runtime.host.checkRPackages(['glue']);
      runtime.host.dispose();
      expect(await pending).toEqual({outcome: 'unchecked'});
      expect(await runtime.host.checkRPackages(['glue'])).toEqual({outcome: 'unchecked'});
    },
    R_INDEX_TIMEOUT_MS
  );

  test(
    'preloads a queued manifest once without releasing or reporting its held Python body',
    async () => {
      await commands.watchRequests();
      const runtime = startRuntime();
      runtime.host.preloadEngine('python');
      const runId = runtime.host.run(
        [{name: 'held', language: 'python', source: "answer = 7\n__all__ = ['answer']"}],
        undefined,
        {heldCells: ['held']}
      );
      runtime.host.preloadEngine('python');
      runtime.host.preloadEngine('python');
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const loader = `${PYODIDE_URL}${PYODIDE_CORE_FILES.loader.name}`;
      await vi.waitFor(async () => expect(await commands.readRequests()).toContain(loader), {
        timeout: PYTHON_TABLE_TIMEOUT_MS
      });
      runtime.host.preloadEngine('python');
      expect((await commands.readRequests()).filter(url => url === loader)).toHaveLength(1);
      expect(runtime.messages.filter(message => 'name' in message && message.name === 'held')).toEqual([]);
      expect(runtime.messages.filter(message => message.type === 'run-finished')).toHaveLength(1);

      runtime.host.startCells(['held']);
      const result = await runtime.waitFor(message => readExport(message, 'held', 'answer') === '7');
      expect(result).toMatchObject({type: 'cell-finished', runId});
    },
    PYTHON_TABLE_TIMEOUT_MS
  );

  test('lazy cells release their input closure once while unrelated live state keeps running', async () => {
    await addViewFrame('delayed', 'light');
    const runtime = startRuntime();
    const runId = runtime.host.run(
      [
        {
          name: 'knobs',
          javascript: `import {slider} from 'typerion:input';
export const level = slider({min: 0, max: 10, value: 2});
export const identity = {};
globalThis.originalKnobs = identity;
export const bodies = globalThis.knobBodies = (globalThis.knobBodies ?? 0) + 1;`
        },
        {
          name: 'live',
          javascript: `import {level} from 'cell:knobs';
export const reading = level.get();`
        },
        {
          name: 'delayed',
          javascript: `import {level, identity} from 'cell:knobs';
export const reading = level.get();
export const retained = identity === globalThis.originalKnobs;
export const bodies = globalThis.delayedBodies = (globalThis.delayedBodies ?? 0) + 1;`,
          viewShell: {html: '', css: ''}
        },
        {
          name: 'child',
          javascript: `import {reading} from 'cell:delayed';
export const answer = reading + 1;`
        },
        {
          name: 'other',
          javascript: 'export const bodies = globalThis.otherBodies = (globalThis.otherBodies ?? 0) + 1;'
        }
      ],
      undefined,
      {heldCells: ['delayed']}
    );
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    expect(runtime.messages.flatMap(message => readCellResult(message)?.name ?? [])).toEqual([
      'knobs',
      'live',
      'other'
    ]);

    runtime.host.remountViews(['delayed']);
    runtime.host.setVisible('delayed', true);
    runtime.host.setControl('knobs', 0, 6);
    await runtime.waitFor(message => readExport(message, 'live', 'reading') === '6');
    expect(runtime.messages.some(message => 'name' in message && message.name === 'delayed')).toBe(false);
    runtime.host.startCells(['child', 'child']);
    const first = await runtime.waitFor(message => readExport(message, 'child', 'answer') === '7');
    expect(first.type === 'cell-finished' && first.runId).toBe(runId);
    expect(runtime.messages.flatMap(message => readExport(message, 'delayed', 'retained') ?? [])).toEqual([
      'true'
    ]);

    runtime.host.startCells(['child']);
    runtime.host.setControl('knobs', 0, 8);
    await runtime.waitFor(message => readExport(message, 'child', 'answer') === '9');
    expect(runtime.messages.flatMap(message => readExport(message, 'delayed', 'bodies') ?? [])).toEqual([
      '1',
      '2'
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'knobs', 'bodies') ?? [])).toEqual(['1']);
    expect(runtime.messages.flatMap(message => readExport(message, 'other', 'bodies') ?? [])).toEqual(['1']);
  });

  test('a cell that throws on its first run keeps the slider it drew, so moving it back runs it again', async () => {
    const runtime = startRuntime();
    const runId = runtime.host.run([
      {
        name: 'guard',
        javascript: `import {slider} from 'typerion:input';
export const speed = slider({min: 0, max: 10, value: 7});
if (speed.get() > 5) {
  throw new Error('too fast');
}`
      }
    ]);
    const failure = await runtime.waitFor(
      message => message.type === 'cell-failed' && message.name === 'guard'
    );
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);

    expect(
      failure.type === 'cell-failed' && failure.controls?.map(control => [control.id, control.kind])
    ).toEqual([[0, 'slider']]);
    runtime.host.setControl('guard', 0, 3);
    await runtime.waitFor(message => message.type === 'cell-finished' && message.name === 'guard');
  });

  test.each(['python', 'r'] as const)(
    'lazy cells defer the real %s body until it is requested',
    async language => {
      const runtime = startRuntime();
      const delayed: RunCell =
        language === 'python'
          ? {name: 'delayed', language, source: "__all__ = ['answer']\nanswer = 8"}
          : {name: 'delayed', language, source: "#' @export\nanswer <- 8"};
      const runId = runtime.host.run(
        [{name: 'ready', javascript: 'export const answer = 7;'}, delayed],
        undefined,
        {heldCells: ['delayed']}
      );
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      expect(runtime.messages.flatMap(message => readExport(message, 'ready', 'answer') ?? [])).toEqual([
        '7'
      ]);
      expect(runtime.messages.some(message => 'name' in message && message.name === 'delayed')).toBe(false);

      runtime.host.startCells(['delayed']);
      const finished = await runtime.waitFor(message => readCellResult(message)?.name === 'delayed');
      expect(finished).toMatchObject({type: 'cell-finished', runId, name: 'delayed'});
      expect(readExport(finished, 'delayed', 'answer')).toBe('8');
    }
  );

  test('lazy cells bind queued starts to the complete manifest and retired incarnation', async () => {
    const runtime = startRuntime();
    const original = runtime.host.run(
      [
        {
          name: 'retired',
          javascript: 'globalThis.retiredBodies = (globalThis.retiredBodies ?? 0) + 1;'
        },
        {name: 'kept', javascript: 'export const value = 1;'}
      ],
      undefined,
      {heldCells: ['retired']}
    );
    runtime.host.startCells(['retired']);
    runtime.host.dropCells(['retired']);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === original);
    expect(runtime.messages.some(message => 'name' in message && message.name === 'retired')).toBe(false);

    const replacement = runtime.host.run(
      [
        {
          name: 'retired',
          javascript: `export const oldBodies = globalThis.retiredBodies ?? 0;
export const bodies = globalThis.replacementBodies = (globalThis.replacementBodies ?? 0) + 1;`
        }
      ],
      undefined,
      {heldCells: ['retired']}
    );
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === replacement);
    expect(runtime.messages.some(message => 'name' in message && message.name === 'retired')).toBe(false);
    runtime.host.startCells(['retired']);
    const finished = await runtime.waitFor(message => readExport(message, 'retired', 'bodies') === '1');
    expect(finished).toMatchObject({type: 'cell-finished', runId: replacement});
    expect(readExport(finished, 'retired', 'oldBodies')).toBe('0');
  });

  test('lazy cells refuse an invalid hold or mixed start atomically before changing admission', async () => {
    const runtime = startRuntime();
    const cells = [
      {name: 'untouched', javascript: "throw new Error('an invalid start partially ran');"},
      {name: 'chosen', javascript: 'export const answer = 7;'}
    ];
    const runId = runtime.host.run(cells, undefined, {heldCells: ['untouched', 'chosen']});
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    expect(() => runtime.host.startCells(['untouched', 'missing'])).toThrow('current notebook');
    expect(() => runtime.host.run(cells, undefined, {heldCells: ['missing']})).toThrow('complete notebook');
    const flooding = Array.from({length: MAX_DROP_CELLS + 1}, () => 'untouched');
    Object.defineProperty(flooding, 0, {
      get() {
        throw new Error('An over-cap hold read its first entry.');
      }
    });
    expect(() => runtime.host.run(cells, undefined, {heldCells: flooding})).toThrow(
      `at most ${MAX_DROP_CELLS}`
    );
    runtime.host.startCells(['chosen']);
    const finished = await runtime.waitFor(message => readCellResult(message)?.name === 'chosen');
    expect(finished).toMatchObject({type: 'cell-finished', runId});
    expect(readExport(finished, 'chosen', 'answer')).toBe('7');
    expect(runtime.messages.some(message => 'name' in message && message.name === 'untouched')).toBe(false);
  });

  test('remounts the queued current manifest once it is ready without rerunning its upstream', async () => {
    await addViewFrame('view', 'light');
    const runtime = startRuntime();
    const runId = runtime.host.run([
      {
        name: 'upstream',
        javascript: 'export const bodies = globalThis.upstreamBodies = (globalThis.upstreamBodies ?? 0) + 1;'
      },
      {
        name: 'view',
        javascript: `import {bodies} from 'cell:upstream';
export const upstream = bodies;
export const paints = globalThis.viewPaints = (globalThis.viewPaints ?? 0) + 1;`,
        viewShell: {html: '', css: ''}
      }
    ]);
    runtime.host.remountViews(['view']);
    const remounted = await runtime.waitFor(message => readExport(message, 'view', 'paints') === '2');
    expect(remounted.type === 'cell-finished' && remounted.runId).toBe(runId);
    expect(readExport(remounted, 'view', 'upstream')).toBe('1');
    expect(runtime.messages.flatMap(message => readExport(message, 'upstream', 'bodies') ?? [])).toEqual([
      '1'
    ]);
  });

  test('keeps unrelated queued work and control invalidations behind a remount', async () => {
    await addViewFrame('view', 'light');
    const runtime = startRuntime();
    const runId = runtime.host.run([
      {
        name: 'knobs',
        javascript: `import {slider} from 'typerion:input';
export const level = slider({min: 0, max: 10, value: 2});`
      },
      {
        name: 'view',
        javascript: 'export const paints = globalThis.viewPaints = (globalThis.viewPaints ?? 0) + 1;',
        viewShell: {html: '', css: ''}
      },
      {
        name: 'reader',
        javascript: `import {level} from 'cell:knobs';
export const reading = level.get();`
      },
      {
        name: 'blocker',
        javascript: `console.log('holding queued work');
await new Promise(() => {});`
      },
      {
        name: 'tail',
        javascript: 'export const bodies = globalThis.tailBodies = (globalThis.tailBodies ?? 0) + 1;'
      }
    ]);
    await runtime.waitFor(message => message.type === 'cell-log' && message.name === 'blocker');
    runtime.host.remountViews(['view']);
    runtime.host.setControl('knobs', 0, 8);
    runtime.host.dropCells(['blocker']);
    await runtime.waitFor(message => readExport(message, 'reader', 'reading') === '8');
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'reading') ?? [])).toEqual([
      '2',
      '8'
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'view', 'paints') ?? [])).toEqual([
      '1',
      '2'
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'tail', 'bodies') ?? [])).toEqual(['1']);
    expect(
      runtime.messages
        .filter(message => message.type === 'cell-finished')
        .every(message => message.runId === runId)
    ).toBe(true);
  });

  test.each(['python', 'r'] as const)(
    'keeps a stopped %s dependent retired across worker recovery and remount until an explicit source run',
    async language => {
      await addViewFrame('view', 'light');
      await addViewFrame('barrier', 'light');
      const runtime = startRuntime();
      const cells: readonly RunCell[] = [
        {
          name: 'view',
          javascript: 'export const value = 2;',
          viewShell: {html: '', css: ''}
        },
        {
          name: 'before',
          language,
          source: language === 'python' ? "base = 20\n__all__ = ['base']" : "#' @export\nbase <- 20"
        },
        {
          name: 'checkpoint',
          javascript: `import {base} from 'cell:before';
export const value = Number(base);`
        },
        {
          name: 'spin',
          language,
          source:
            language === 'python'
              ? 'from cell.view import value\nfrom cell.before import base\nfrom cell.checkpoint import value as checkpoint\nwhile True:\n    pass'
              : 'input <- cell.view::value + cell.before::base + cell.checkpoint::value\nrepeat {}'
        },
        {
          name: 'barrier',
          javascript: 'export const paints = globalThis.barrierPaints = (globalThis.barrierPaints ?? 0) + 1;',
          viewShell: {html: '', css: ''}
        }
      ];
      try {
        const runId = runtime.host.run(cells);
        await runtime.waitFor(message => message.type === 'cell-started' && message.name === 'spin');
        runtime.host.stopCell('spin');
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
        await runtime.waitFor(
          message =>
            readExport(message, 'checkpoint', 'value') === '20' &&
            runtime.messages.filter(
              candidate => candidate.type === 'cell-finished' && candidate.name === 'checkpoint'
            ).length === 2
        );
        expect(
          runtime.messages.filter(message => message.type === 'cell-finished' && message.name === 'before')
        ).toHaveLength(2);
        const since = runtime.messages.length;
        // A regression must fail an assertion, not leave a restarted interpreter loop running.
        void runtime
          .waitFor(
            message =>
              runtime.messages.indexOf(message) >= since &&
              message.type === 'cell-started' &&
              message.name === 'spin' &&
              message.runId === runId
          )
          .then(() => runtime.host.stopCell('spin'));
        runtime.host.remountViews(['view']);
        runtime.host.remountViews(['barrier']);
        await runtime.waitFor(message => readExport(message, 'barrier', 'paints') === '2');
        expect(
          runtime.messages
            .slice(since)
            .filter(message => message.type === 'cell-started' && message.name === 'spin')
        ).toEqual([]);

        const retrySource =
          language === 'python'
            ? "from cell.view import value\nfrom cell.before import base\nresult = value + base\n__all__ = ['result']"
            : "#' @export\nresult <- cell.view::value + cell.before::base";
        await runAndWait(
          runtime,
          cells.map(cell => (cell.name === 'spin' ? {name: 'spin', language, source: retrySource} : cell))
        );
        expect(runtime.messages.flatMap(message => readExport(message, 'spin', 'result') ?? [])).toEqual([
          '22'
        ]);
      } finally {
        runtime.host.stopCell('spin');
        runtime.host.dropCells(['spin']);
        runtime.host.dispose();
        runtime.frame.remove();
      }
    },
    120_000
  );

  test.each(['python', 'r'] as const)(
    'remounts a %s dependent that resumed through ordinary reactivity after Stop recovery',
    async language => {
      await addViewFrame('view', 'light');
      await addViewFrame('barrier', 'light');
      const runtime = startRuntime();
      try {
        const runId = runtime.host.run([
          {
            name: 'knobs',
            javascript: `import {slider} from 'typerion:input';
export const level = slider({min: 0, max: 1, value: 0});`
          },
          {
            name: 'view',
            javascript: `import {level} from 'cell:knobs';
export const input = level.get();
export const paints = globalThis.viewPaints = (globalThis.viewPaints ?? 0) + 1;`,
            viewShell: {html: '', css: ''}
          },
          {
            name: 'before',
            language,
            source: language === 'python' ? "base = 20\n__all__ = ['base']" : "#' @export\nbase <- 20"
          },
          {
            name: 'checkpoint',
            javascript: `import {base} from 'cell:before';
export const value = Number(base);`
          },
          {
            name: 'dependent',
            language,
            source:
              language === 'python'
                ? "from cell.view import input, paints\nfrom cell.before import base\nfrom cell.checkpoint import value as checkpoint\nif input == 0:\n    while True:\n        pass\nresult = paints\n__all__ = ['result']"
                : "prior <- cell.before::base + cell.checkpoint::value\nif (cell.view::input == 0) { repeat {} }\n#' @export\nresult <- cell.view::paints"
          },
          {
            name: 'observer',
            javascript: `import {paints} from 'cell:view';
import {result} from 'cell:dependent';
export const consistency = paints + ':' + Number(result);`
          },
          {
            name: 'barrier',
            javascript:
              'export const paints = globalThis.barrierPaints = (globalThis.barrierPaints ?? 0) + 1;',
            viewShell: {html: '', css: ''}
          }
        ]);
        await runtime.waitFor(message => message.type === 'cell-started' && message.name === 'dependent');
        const recovery = {isPending: true};
        const sinceStop = runtime.messages.length;
        // A recovery regression must not leave another zero-input interpreter loop running.
        void runtime
          .waitFor(
            message =>
              runtime.messages.indexOf(message) >= sinceStop &&
              message.type === 'cell-started' &&
              message.name === 'dependent' &&
              message.runId === runId
          )
          .then(() => {
            if (recovery.isPending) {
              runtime.host.stopCell('dependent');
            }
          });
        runtime.host.stopCell('dependent');
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
        await runtime.waitFor(
          message =>
            readExport(message, 'checkpoint', 'value') === '20' &&
            runtime.messages.filter(
              candidate => candidate.type === 'cell-finished' && candidate.name === 'checkpoint'
            ).length === 2
        );
        recovery.isPending = false;
        runtime.host.setControl('knobs', 0, 1);
        await runtime.waitFor(message => readExport(message, 'observer', 'consistency') === '"2:2"');
        const sinceRemount = runtime.messages.length;
        runtime.host.remountViews(['view']);
        runtime.host.remountViews(['barrier']);
        await runtime.waitFor(message => readExport(message, 'barrier', 'paints') === '2');
        await runtime.waitFor(message => readExport(message, 'observer', 'consistency') === '"3:3"');
        expect(
          runtime.messages.flatMap(message => readExport(message, 'observer', 'consistency') ?? [])
        ).toEqual(['"2:2"', '"3:3"']);
        expect(runtime.messages.flatMap(message => readExport(message, 'dependent', 'result') ?? [])).toEqual(
          ['2', '3']
        );
        expect(
          runtime.messages
            .slice(sinceRemount)
            .filter(
              message =>
                message.type === 'cell-started' && message.name === 'dependent' && message.runId === runId
            )
        ).toHaveLength(1);
      } finally {
        runtime.host.stopCell('dependent');
        runtime.host.dropCells(['dependent']);
        runtime.host.dispose();
        runtime.frame.remove();
      }
    },
    120_000
  );

  test('coalesces queued target and dependent invalidations into one remount cascade while preserving an unrelated reader', async () => {
    await addViewFrame('view', 'light');
    const runtime = startRuntime();
    try {
      runtime.host.run([
        {
          name: 'knobs',
          javascript: `import {slider} from 'typerion:input';
export const level = slider({min: 0, max: 10, value: 2});
export const detail = slider({min: 0, max: 10, value: 3});
export const unrelated = slider({min: 0, max: 10, value: 4});`
        },
        {
          name: 'view',
          javascript: `import {level} from 'cell:knobs';
export const reading = level.get();
export const paints = globalThis.viewPaints = (globalThis.viewPaints ?? 0) + 1;`,
          viewShell: {html: '', css: ''}
        },
        {
          name: 'dependent',
          javascript: `import {reading} from 'cell:view';
import {detail} from 'cell:knobs';
export const value = reading + ':' + detail.get();
export const bodies = globalThis.dependentBodies = (globalThis.dependentBodies ?? 0) + 1;`
        },
        {
          name: 'reader',
          javascript: `import {unrelated} from 'cell:knobs';
import {table} from 'typerion:view';
export const reading = unrelated.get();
table([{reading}]);`
        },
        {name: 'blocker', javascript: "console.log('queued overlap'); await new Promise(() => {});"}
      ]);
      await runtime.waitFor(message => message.type === 'cell-log' && message.name === 'blocker');
      runtime.host.remountViews(['view']);
      runtime.host.setControl('knobs', 0, 8);
      runtime.host.setControl('knobs', 1, 9);
      runtime.host.setControl('knobs', 2, 10);
      expect(
        await runtime.host.queryTable('reader', {
          search: '',
          filters: [],
          sorting: [],
          pageIndex: 0,
          pageSize: 1
        })
      ).toMatchObject({rows: [['4']]});
      runtime.host.dropCells(['blocker']);
      await runtime.waitFor(message => readExport(message, 'reader', 'reading') === '10');
      expect(runtime.messages.flatMap(message => readExport(message, 'view', 'reading') ?? [])).toEqual([
        '2',
        '8'
      ]);
      expect(runtime.messages.flatMap(message => readExport(message, 'view', 'paints') ?? [])).toEqual([
        '1',
        '2'
      ]);
      expect(runtime.messages.flatMap(message => readExport(message, 'dependent', 'value') ?? [])).toEqual([
        '"2:3"',
        '"8:9"'
      ]);
      expect(runtime.messages.flatMap(message => readExport(message, 'dependent', 'bodies') ?? [])).toEqual([
        '1',
        '2'
      ]);
      expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'reading') ?? [])).toEqual([
        '4',
        '10'
      ]);
    } finally {
      runtime.host.dropCells(['blocker']);
      runtime.host.dispose();
      runtime.frame.remove();
    }
  });

  test('preserves input invalidations that arrive during an awaited remount body', async () => {
    await addViewFrame('view', 'light');
    await addViewFrame('barrier', 'light');
    const runtime = startRuntime();
    try {
      await runAndWait(runtime, [
        {
          name: 'knobs',
          javascript: `import {slider} from 'typerion:input';
export const level = slider({min: 0, max: 10, value: 2});
export const release = slider({min: 0, max: 1, value: 0});`
        },
        {
          name: 'view',
          javascript: `import {level, release} from 'cell:knobs';
import {effect} from 'typerion:signal';
export const reading = level.get();
export const paints = globalThis.viewPaints = (globalThis.viewPaints ?? 0) + 1;
if (paints === 2) {
  console.log('remount awaiting input');
  const {promise, resolve} = Promise.withResolvers();
  effect(() => {
    if (release.get() === 1) { resolve(); }
  });
  await promise;
}`,
          viewShell: {html: '', css: ''}
        },
        {
          name: 'dependent',
          javascript: `import {reading, paints} from 'cell:view';
export const value = reading + ':' + paints;`
        },
        {
          name: 'barrier',
          javascript: 'export const paints = globalThis.barrierPaints = (globalThis.barrierPaints ?? 0) + 1;',
          viewShell: {html: '', css: ''}
        }
      ]);
      runtime.host.remountViews(['view']);
      await runtime.waitFor(message => message.type === 'cell-log' && message.name === 'view');
      runtime.host.setControl('knobs', 0, 8);
      runtime.host.setControl('knobs', 1, 1);
      runtime.host.remountViews(['barrier']);
      await runtime.waitFor(message => readExport(message, 'barrier', 'paints') === '2');
      await runtime.waitFor(message => readExport(message, 'dependent', 'value') === '"8:3"');
      expect(runtime.messages.flatMap(message => readExport(message, 'view', 'reading') ?? [])).toEqual([
        '2',
        '2',
        '8'
      ]);
      expect(runtime.messages.flatMap(message => readExport(message, 'view', 'paints') ?? [])).toEqual([
        '1',
        '2',
        '3'
      ]);
      expect(runtime.messages.flatMap(message => readExport(message, 'dependent', 'value') ?? [])).toEqual([
        '"2:1"',
        '"2:2"',
        '"8:3"'
      ]);
    } finally {
      runtime.host.dropCells(['view']);
      runtime.host.dispose();
      runtime.frame.remove();
    }
  });

  test('explicitly remounts a hidden stale view without changing its clock visibility policy', async () => {
    await addViewFrame('view', 'light');
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'clock',
        javascript: `import {play} from 'typerion:input';
export const time = play({duration: 10});`
      },
      {
        name: 'reader',
        javascript: `import {time} from 'cell:clock';
export const seconds = time.get();`
      },
      {
        name: 'view',
        javascript: `import {time} from 'cell:clock';
export const seconds = time.get();
export const paints = globalThis.viewPaints = (globalThis.viewPaints ?? 0) + 1;`,
        viewShell: {html: '', css: ''}
      }
    ]);
    runtime.host.setVisible('view', false);
    runtime.host.setControl('clock', 0, {isPlaying: true});
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.05');
    runtime.host.remountViews(['view']);
    const remounted = await runtime.waitFor(message => readExport(message, 'view', 'paints') === '2');
    expect(readExport(remounted, 'view', 'seconds')).toBe('0.05');
    const since = runtime.messages.length;
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.1');
    expect(
      runtime.messages
        .slice(since)
        .filter(message => message.type === 'cell-started' && message.name === 'view')
    ).toEqual([]);
    runtime.host.setVisible('view', true);
    const reached = await runtime.waitFor(message => readExport(message, 'view', 'paints') === '3');
    expect(readExport(reached, 'view', 'seconds')).toBe('0.1');
  });

  test('a hidden cell completes frame-based initialization on its first run and a remount', async () => {
    await addViewFrame('drawing', 'light');
    const runtime = startRuntime();
    runtime.host.setVisible('drawing', false);
    await runAndWait(runtime, [
      {
        name: 'drawing',
        javascript: `const frame = Promise.withResolvers();
requestAnimationFrame(frame.resolve);
await frame.promise;
export const initialized = globalThis.initializations = (globalThis.initializations ?? 0) + 1;`,
        viewShell: {html: '', css: ''}
      }
    ]);
    const initialized = await runtime.waitFor(
      message => message.type === 'cell-finished' && message.name === 'drawing'
    );
    expect(readExport(initialized, 'drawing', 'initialized')).toBe('1');

    runtime.host.remountViews(['drawing']);
    const remounted = await runtime.waitFor(
      message => message !== initialized && message.type === 'cell-finished' && message.name === 'drawing'
    );
    expect(readExport(remounted, 'drawing', 'initialized')).toBe('2');
  });

  test('a remount can await a shared frame queue owned by an already-hidden cell', async () => {
    await addViewFrame('scheduler', 'light');
    await addViewFrame('consumer', 'light');
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'scheduler',
        javascript: `export const initialized = globalThis.schedulerStarts = (globalThis.schedulerStarts ?? 0) + 1;
const waiting = new Set();
function draw() {
  for (const resolve of waiting) { resolve(); }
  waiting.clear();
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
export function nextFrame() {
  const frame = Promise.withResolvers();
  waiting.add(frame.resolve);
  return frame.promise;
}`,
        viewShell: {html: '', css: ''}
      },
      {
        name: 'consumer',
        javascript: `import {nextFrame, initialized} from 'cell:scheduler';
await nextFrame();
export const completed = globalThis.consumerRuns = (globalThis.consumerRuns ?? 0) + 1;
export const sourceStarts = initialized;`,
        viewShell: {html: '', css: ''}
      }
    ]);
    const first = await runtime.waitFor(
      message => message.type === 'cell-finished' && message.name === 'consumer'
    );
    expect(readExport(first, 'consumer', 'completed')).toBe('1');
    runtime.host.setVisible('scheduler', false);
    runtime.host.remountViews(['consumer']);
    const remounted = await runtime.waitFor(
      message => message !== first && message.type === 'cell-finished' && message.name === 'consumer'
    );
    expect(readExport(remounted, 'consumer', 'completed')).toBe('2');
    expect(readExport(remounted, 'consumer', 'sourceStarts')).toBe('1');
  });

  test.each(['explicit', 'match'] as const)(
    'remounts detached view owners and dependents without restarting live imports, effects, controls or %s picks',
    async pickKind => {
      const runtime = startRuntime();
      const oldFrame = await addViewFrame('drawing', 'light');
      const otherFrame = await addViewFrame('other-view', 'light');
      const tables = readFixture('tables').filter(cell => cell.name !== 'reader');
      const runId = runtime.host.run(
        [
          {
            name: 'upstream',
            javascript: `import {slider} from 'typerion:input';
import {effect} from 'typerion:signal';
// Opaque instrumentation can count callbacks after the producer finishes.
class RemountCounts {
  upstream = 0;
  other = 0;
  paints = 0;
  stops = 0;
  viewStops = 0;
}
globalThis.remountCounts ??= new RemountCounts();
globalThis.remountCounts.upstream += 1;
export const counts = globalThis.remountCounts;
export const identity = {};
globalThis.remountIdentity ??= identity;
export const level = slider({min: 0, max: 10, value: 2});
effect(() => () => { counts.stops += 1; });`
          },
          ...tables,
          ...readFixture('npm-packages').filter(cell => cell.name === 'classes'),
          {
            name: 'other-view',
            javascript: `import {counts} from 'cell:upstream';
import {view} from 'typerion:view';
counts.other += 1;
export const identity = {};
globalThis.otherRemountIdentity ??= identity;
view.textContent = 'unrelated live view';`,
            viewShell: {html: '<div data-view></div>', css: ''}
          },
          {
            name: 'drawing',
            javascript: `import {level, counts, identity} from 'cell:upstream';
import {identity as otherIdentity} from 'cell:other-view';
import {picked} from 'cell:picker';
import {slider} from 'typerion:input';
import {effect} from 'typerion:signal';
import {view} from 'typerion:view';
import {clsx} from 'clsx';
export const local = slider({min: 0, max: 10, value: 3});
export const paint = ++counts.paints;
export const reading = level.get();
export const names = picked.get().map(row => row.name).join(', ');
view.textContent = clsx(reading + ':' + names);
export const drawn = view.textContent;
export const retained = identity === globalThis.remountIdentity && otherIdentity === globalThis.otherRemountIdentity;
effect(() => () => { counts.viewStops += 1; });`,
            viewShell: {html: '<div data-view></div>', css: ''}
          },
          {
            name: 'dependent',
            javascript: `import {local, paint, reading, drawn, retained} from 'cell:drawing';
import {counts} from 'cell:upstream';
export const result = [
  local.get(), paint, reading, drawn, retained,
  counts.upstream, counts.other, counts.stops, counts.viewStops
].join('|');`
          }
        ],
        readFixturePackages('npm-packages')
      );
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      if (pickKind === 'explicit') {
        runtime.host.setTableSelection('picker', ['Mars'], 1);
      } else {
        runtime.host.setTableMatch(
          'picker',
          {search: 'Earth', filters: [], includeRowIds: ['Mars'], exceptRowIds: ['Earth']},
          1
        );
      }
      await runtime.waitFor(message => readExport(message, 'drawing', 'names') === '"Mars"');
      const query = {
        search: '',
        filters: [],
        sorting: [],
        pageIndex: 0,
        pageSize: 3,
        withPicks: true as const
      };
      const before = await runtime.host.queryTable('picker', query);
      expect(before).toMatchObject({pagePicked: [false, false, true], pickedCount: {kept: 1, total: 1}});
      const beforePlanets = await runtime.host.queryTable('planets', query);
      runtime.host.setControl('drawing', 0, 7);
      const since = runtime.messages.length;
      oldFrame.remove();
      runtime.host.setVisible('drawing', false);
      runtime.host.remountViews(['drawing', 'drawing']);
      const replacement = await addViewFrame('drawing', 'light');
      const painted = await runtime.waitFor(
        message =>
          runtime.messages.indexOf(message) >= since &&
          message.type === 'cell-finished' &&
          message.name === 'dependent' &&
          runtime.messages
            .slice(since, runtime.messages.indexOf(message))
            .some(earlier => earlier.type === 'cell-finished' && earlier.name === 'drawing')
      );
      expect(painted.type === 'cell-finished' && painted.runId).toBe(runId);
      expect(readExport(painted, 'dependent', 'result')).toBe('"7|3|2|2:Mars|true|1|1|0|2"');
      const started = runtime.messages
        .slice(since)
        .flatMap(message => (message.type === 'cell-started' ? [message.name] : []));
      expect([...new Set(started)].toSorted()).toEqual(['dependent', 'drawing']);
      expect(started.filter(name => name === 'drawing')).toHaveLength(1);
      expect(replacement).not.toBe(oldFrame);
      expect(otherFrame.isConnected).toBe(true);
      expect(await runtime.host.queryTable('picker', query)).toEqual(before);
      expect(await runtime.host.queryTable('planets', query)).toEqual(beforePlanets);
      runtime.host.setTableSelection('picker', ['Venus'], 1);
      expect(await runtime.host.queryTable('picker', query)).toEqual(before);

      runtime.host.setControl('upstream', 0, 8);
      await runtime.waitFor(message => readExport(message, 'drawing', 'drawn') === '"8:Mars"');
      expect(runtime.messages.filter(message => message.type === 'uncaught')).toEqual([]);
    }
  );

  test('validates current view ownership atomically and makes empty or disposed requests explicit', async () => {
    const runtime = startRuntime();
    expect(() => runtime.host.remountViews([])).not.toThrow();
    expect(() => runtime.host.remountViews(['view'])).toThrow('Run a complete notebook');
    await runAndWait(runtime, []);
    expect(() => runtime.host.remountViews(['view'])).toThrow("isn't a view");
    await addViewFrame('view', 'light');
    await runAndWait(runtime, [
      {name: 'plain', javascript: 'export const value = 1;'},
      {name: 'view', javascript: 'export const value = 2;', viewShell: {html: '', css: ''}}
    ]);
    const since = runtime.messages.length;
    expect(() => runtime.host.remountViews(['view', 'missing'])).toThrow("isn't a view");
    expect(() => runtime.host.remountViews(['plain'])).toThrow("isn't a view");
    expect(() => runtime.host.remountViews([12] as unknown as readonly string[])).toThrow(
      "can't be remounted"
    );
    const flooding = Array.from({length: MAX_DROP_CELLS + 1}, () => 'view');
    Object.defineProperty(flooding, 0, {
      get: () => {
        throw new Error('A flooding request must not read its names.');
      }
    });
    expect(() => runtime.host.remountViews(flooding)).toThrow(`at most ${MAX_DROP_CELLS}`);
    runtime.host.dropCells(['view']);
    expect(() => runtime.host.remountViews(['view'])).toThrow("isn't a view");
    await runAndWait(runtime, [{name: 'plain', javascript: 'export const value = 1;'}]);
    expect(
      runtime.messages
        .slice(since)
        .filter(message => message.type === 'cell-started' && message.name === 'view')
    ).toEqual([]);
    runtime.host.dispose();
    expect(() => runtime.host.remountViews(['view'])).toThrow('disposed host');
    expect(() => runtime.host.remountViews([])).not.toThrow();
  });

  test('buffers a remount against its queued manifest and removes retired targets before readiness', async () => {
    const runtime = startRuntime();
    const runId = runtime.host.run([
      {name: 'view', javascript: "throw new Error('retired view ran');", viewShell: {html: '', css: ''}},
      {name: 'kept', javascript: 'export const value = 1;'}
    ]);
    runtime.host.remountViews(['view']);
    runtime.host.dropCells(['view']);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    await addViewFrame('view', 'light');
    await runAndWait(runtime, [
      {
        name: 'view',
        javascript:
          'export const bodies = globalThis.replacementBodies = (globalThis.replacementBodies ?? 0) + 1;',
        viewShell: {html: '', css: ''}
      }
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'view', 'bodies') ?? [])).toEqual(['1']);
    expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
  });

  test('retires a remount queued behind an awaited body before a removed name is reused', async () => {
    const runtime = startRuntime();
    await addViewFrame('view', 'light');
    await addViewFrame('sibling', 'light');
    const first = runtime.host.run([
      {
        name: 'sibling',
        javascript: 'export const paints = globalThis.siblingPaints = (globalThis.siblingPaints ?? 0) + 1;',
        viewShell: {html: '', css: ''}
      },
      {
        name: 'view',
        javascript: `globalThis.retiredBodies = (globalThis.retiredBodies ?? 0) + 1;
console.log('awaiting retirement');
await new Promise(() => {});`,
        viewShell: {html: '', css: ''}
      },
      {name: 'after', javascript: 'export const value = 1;'}
    ]);
    await runtime.waitFor(message => message.type === 'cell-log' && message.name === 'view');
    runtime.host.remountViews(['view', 'sibling']);
    runtime.host.dropCells(['view']);
    const replacement = runtime.host.run([
      {
        name: 'view',
        javascript: `export const bodies = globalThis.replacementBodies = (globalThis.replacementBodies ?? 0) + 1;
export const retiredBodies = globalThis.retiredBodies;`,
        viewShell: {html: '', css: ''}
      }
    ]);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === replacement);
    expect(runtime.messages.flatMap(message => readExport(message, 'view', 'bodies') ?? [])).toEqual(['1']);
    expect(runtime.messages.flatMap(message => readExport(message, 'view', 'retiredBodies') ?? [])).toEqual([
      '1'
    ]);
    expect(
      runtime.messages.filter(
        message => message.type === 'cell-finished' && message.name === 'view' && message.runId === first
      )
    ).toEqual([]);
    expect(runtime.messages.filter(message => message.type === 'uncaught')).toEqual([]);
  });

  test('a sandbox whose server allows only other apps refuses to start', async () => {
    const runtime = startRuntime(REFUSING_SANDBOX_ORIGIN);

    await new Promise(resolve => runtime.frame.addEventListener('load', resolve, {once: true}));
    expect(runtime.messages).toEqual([]);
  });

  test('a sandbox that never says it is ready reads as unreachable after 15 s, and not a moment before', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    try {
      const loads: RuntimeLoad[] = [];
      startRuntime(REFUSING_SANDBOX_ORIGIN, undefined, {onLoadChange: load => loads.push(load)});

      await vi.advanceTimersByTimeAsync(RUNTIME_LOAD_MS - 1);
      expect(loads).toEqual(['loading']);
      await vi.advanceTimersByTimeAsync(1);

      expect(loads).toEqual(['loading', 'unreachable']);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a sandbox that says it is ready after its load time reads as ready again', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    try {
      const loads: RuntimeLoad[] = [];
      const runtime = startRuntime(SANDBOX_ORIGIN, undefined, {onLoadChange: load => loads.push(load)});
      await vi.advanceTimersByTimeAsync(RUNTIME_LOAD_MS + 1000);
      expect(loads).toEqual(['loading', 'unreachable']);

      await runtime.waitFor(message => message.type === 'ready');

      expect(loads).toEqual(['loading', 'unreachable', 'ready']);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a disposed host never reports its load again', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    try {
      const loads: RuntimeLoad[] = [];
      const runtime = startRuntime(REFUSING_SANDBOX_ORIGIN, undefined, {
        onLoadChange: load => loads.push(load)
      });

      runtime.host.dispose();
      await vi.advanceTimersByTimeAsync(RUNTIME_LOAD_MS);

      expect(loads).toEqual(['loading']);
    } finally {
      vi.useRealTimers();
    }
  });

  test('restores acknowledged control identity and clock time in a fresh frame, then keeps live changes', async () => {
    const source = `import {slider, toggle, play} from 'typerion:input';
export const level = slider({min: 0, max: 10, value: 2});
export const enabled = toggle({value: false, label: 'Pinned'});
export const clock = play({duration: 10});
export const reading = level.get();
export const checked = enabled.get();
export const seconds = clock.get();`;
    const original = startRuntime();
    await runAndWait(original, [{name: 'panel', javascript: source}]);
    original.host.setControl('panel', 0, 8);
    await original.waitFor(message => readExport(message, 'panel', 'reading') === '8');
    original.host.setControl('panel', 1, true);
    await original.waitFor(
      message =>
        readExport(message, 'panel', 'reading') === '8' && readExport(message, 'panel', 'checked') === 'true'
    );
    original.host.setControl('panel', 2, {isPlaying: true});
    await runAndWait(original, [{name: 'panel', javascript: source}]);
    original.host.tick(50);
    const acknowledged = await original.waitFor(
      message =>
        readExport(message, 'panel', 'reading') === '8' &&
        readExport(message, 'panel', 'checked') === 'true' &&
        readExport(message, 'panel', 'seconds') === '0.05'
    );
    if (acknowledged.type !== 'cell-finished' || acknowledged.controlState === undefined) {
      throw new Error('The control run must acknowledge its recoverable state.');
    }
    const restored = startRuntime();
    restored.host.run([{name: 'panel', javascript: source, restoreControls: acknowledged.controlState}]);
    await restored.waitFor(
      message =>
        readExport(message, 'panel', 'reading') === '8' &&
        readExport(message, 'panel', 'checked') === 'true' &&
        readExport(message, 'panel', 'seconds') === '0.05'
    );

    restored.host.setControl('panel', 0, 4);
    await restored.waitFor(message => readExport(message, 'panel', 'reading') === '4');
  });

  test.each(['same-frame', 'fresh-frame'])(
    'restores author-labeled reordered controls before their first read in a %s',
    async mode => {
      const original = startRuntime();
      await runAndWait(original, [
        {
          name: 'panel',
          javascript: `import {text} from 'typerion:input';
export const title = text({value: 'Title', label: 'Title input'});
export const config = text({value: '{"ready":true}', label: 'Config input'});
export const parsed = JSON.parse(config.get());
export const seen = title.get();`
        }
      ]);
      original.host.setControl('panel', 0, 'Reader title');
      const acknowledged = await original.waitFor(
        message => readExport(message, 'panel', 'seen') === '"Reader title"'
      );
      if (acknowledged.type !== 'cell-finished' || acknowledged.controlState === undefined) {
        throw new Error('The original controls must have an acknowledged checkpoint.');
      }
      const target = {runtime: original};
      if (mode === 'fresh-frame') {
        target.runtime = startRuntime();
      }
      const before = target.runtime.messages.length;

      await runAndWait(target.runtime, [
        {
          name: 'panel',
          restoreControls: acknowledged.controlState,
          javascript: `import {text} from 'typerion:input';
export const config = text({value: '{"ready":true}', label: 'Config input'});
export const title = text({value: 'Title', label: 'Title input'});
export const parsed = JSON.parse(config.get());
export const seen = title.get();`
        }
      ]);

      const result = target.runtime.messages.slice(before).flatMap(message => readCellResult(message) ?? []);
      expect(result).toEqual([
        expect.objectContaining({
          type: 'cell-finished',
          name: 'panel',
          exports: expect.arrayContaining([
            {name: 'parsed', preview: '{ready: true}', isExpandable: true},
            {name: 'seen', preview: '"Reader title"'}
          ])
        })
      ]);
    }
  );

  test('retains a checkpoint across repeated dependency skips and forgets it on permanent drop', async () => {
    const runtime = startRuntime();
    const broken = {name: 'dependency', javascript: "throw new Error('blocked for checkpoint recovery');"};
    const panel = {
      name: 'renamed',
      javascript: `import {slider} from 'typerion:input';
import {offset} from 'cell:dependency';
export const level = slider({min: 0, max: 10, value: 2});
export const reading = level.get() + offset;`
    };
    const checkpoint = [{kind: 'slider' as const, id: 0, label: undefined, exportName: 'level', value: 8}];
    await runAndWait(runtime, [broken, {...panel, restoreControls: checkpoint}]);
    await runAndWait(runtime, [broken, panel]);
    const skipped = runtime.messages.filter(
      message => message.type === 'cell-skipped' && message.name === 'renamed'
    );
    expect(skipped).toEqual([
      expect.objectContaining({blockedBy: 'dependency'}),
      expect.objectContaining({blockedBy: 'dependency'})
    ]);

    const dependency = {name: 'dependency', javascript: 'export const offset = 1;'};
    await runAndWait(runtime, [dependency, panel]);
    expect(runtime.messages.flatMap(message => readExport(message, 'renamed', 'reading') ?? [])).toEqual([
      '9'
    ]);
    runtime.host.setControl('renamed', 0, 4);
    await runtime.waitFor(message => readExport(message, 'renamed', 'reading') === '5');

    runtime.host.dropCells(['renamed']);
    await runAndWait(runtime, [dependency, panel]);
    expect(runtime.messages.flatMap(message => readExport(message, 'renamed', 'reading') ?? []).at(-1)).toBe(
      '3'
    );
  });

  test('rejects malformed or flooding restore checkpoints before copying their controls', () => {
    const runtime = startRuntime();
    const saved = {kind: 'toggle' as const, id: 0, label: undefined, exportName: 'flag', value: 'wrong'};
    expect(() => runtime.host.run([{name: 'panel', javascript: '', restoreControls: [saved]}])).toThrow(
      "controls can't be restored"
    );
    const flooding = Array.from({length: 101}, () => ({...saved, value: true}));
    Object.defineProperty(flooding, 0, {
      get: () => {
        throw new Error('A saved control was copied before the cap.');
      }
    });
    expect(() => runtime.host.run([{name: 'panel', javascript: '', restoreControls: flooding}])).toThrow(
      "controls can't be restored"
    );
  });

  test('drops buffered runs, picks and visibility before readiness, and rejects invalid host values', async () => {
    const runtime = startRuntime();
    runtime.host.setVisible('knobs', false);
    runtime.host.setTableSelection('picker', ['Mars'], 1);
    const cells = [
      ...readFixture('controls').filter(cell => cell.name !== 'picker' && cell.name !== 'forger'),
      ...readFixture('tables').filter(cell => cell.name !== 'reader')
    ];
    const first = runtime.host.run(cells);
    runtime.host.dropCells(['knobs', 'picker', 'knobs', 'unknown']);
    runtime.host.dropCells([]);
    expect(() => runtime.host.dropCells([''])).toThrow("These cells can't be dropped");
    expect(() => runtime.host.dropCells('knobs' as unknown as readonly string[])).toThrow(
      "These cells can't be dropped"
    );
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === first);
    expect(
      runtime.messages.some(
        message => message.type === 'cell-started' && (message.name === 'knobs' || message.name === 'picker')
      )
    ).toBe(false);

    await runAndWait(runtime, cells);
    runtime.host.setControl('knobs', 2, {isPlaying: true});
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.05');
    const page = await runtime.host.queryTable('picker', {
      search: '',
      filters: [],
      sorting: [],
      pageIndex: 0,
      pageSize: 3,
      withPicks: true
    });
    expect(page).toMatchObject({pagePicked: [false, false, false], pickedCount: {kept: 0, total: 0}});
  });

  test('permanent disposal stops effects and timers, retains completed DOM and preserves unrelated controls', async () => {
    const runtime = startRuntime();
    await addViewFrame('gone', 'light');
    const keeper = {
      name: 'keeper',
      javascript: `import {slider} from 'typerion:input';
import {effect} from 'typerion:signal';
globalThis.keptTicks = 0;
effect(() => {
  const timer = setInterval(() => { globalThis.keptTicks += 1; }, ${DISPOSAL_TICK_MS});
  return () => clearInterval(timer);
});
export const value = slider({min: 0, max: 100, value: 20});`
    };
    const reader = {
      name: 'survivor',
      javascript: `import {value} from 'cell:keeper'; export const seen = value.get();`
    };
    const gone = {
      name: 'gone',
      javascript: `import {effect} from 'typerion:signal';
import {theme} from 'typerion:view';
const packageStyle = document.createElement('style');
packageStyle.textContent = '[data-view] { border-top: 1px solid rgb(56, 34, 12); }';
document.head.append(packageStyle);
globalThis.dropState = {ticks: 0, stops: 0, finalTicks: -1, themeRuns: 0};
effect(() => {
  theme.get();
  globalThis.dropState.themeRuns += 1;
});
effect(() => {
  const timer = setInterval(() => { globalThis.dropState.ticks += 1; }, ${DISPOSAL_TICK_MS});
  return () => {
    clearInterval(timer);
    globalThis.dropState.stops += 1;
    globalThis.dropState.finalTicks = globalThis.dropState.ticks;
  };
});
export const old = 'old';`,
      viewShell: {html: '<div data-view>old view</div>', css: '[data-view] { color: rgb(12, 34, 56); }'}
    };
    await runAndWait(runtime, [keeper, reader, gone]);
    runtime.host.setControl('keeper', 0, 44);
    await runtime.waitFor(message => readExport(message, 'survivor', 'seen') === '44');

    runtime.host.dropCells(['gone', 'gone', 'unknown']);
    runtime.host.setTheme('dark');
    runtime.host.setControl('keeper', 0, 45);
    await runtime.waitFor(message => readExport(message, 'survivor', 'seen') === '45');
    const viewName = JSON.stringify(computeViewFrameName('gone'));
    await runAndWait(runtime, [
      keeper,
      reader,
      {
        name: 'probe',
        javascript: `const ticksBefore = globalThis.keptTicks;
while (globalThis.keptTicks === ticksBefore) {
  await new Promise(resolve => requestAnimationFrame(() => resolve()));
}
export const stopped = globalThis.dropState.stops === 1 &&
  globalThis.dropState.ticks === globalThis.dropState.finalTicks;
const retired = window.parent[${viewName}];
const element = retired.document.querySelector('[data-view]');
const styles = retired.getComputedStyle(element);
export const retained = element.textContent === 'old view';
export const styled = styles.color === 'rgb(12, 34, 56)' && styles.borderTopColor === 'rgb(56, 34, 12)';
export const themed = retired.document.documentElement.style.colorScheme === 'dark';
export const themeEffectStopped = globalThis.dropState.themeRuns === 1;`
      }
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'probe', 'stopped') ?? [])).toEqual([
      'true'
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'probe', 'retained') ?? [])).toEqual([
      'true'
    ]);
    for (const name of ['styled', 'themed', 'themeEffectStopped']) {
      expect(runtime.messages.flatMap(message => readExport(message, 'probe', name) ?? [])).toEqual(['true']);
    }
  });

  test('a held cell that ran keeps its effects and view through a run that holds it, until a run executes it', async () => {
    const runtime = startRuntime();
    await addViewFrame('kept', 'light');
    const kept = {
      name: 'kept',
      javascript: `import {effect} from 'typerion:signal';
globalThis.keptState ??= {ticks: 0, stops: 0};
effect(() => {
  const timer = setInterval(() => { globalThis.keptState.ticks += 1; }, 10);
  return () => {
    clearInterval(timer);
    globalThis.keptState.stops += 1;
  };
});
export const kept = 'kept';`,
      viewShell: {html: '<div data-view>kept view</div>', css: '[data-view] { color: rgb(12, 34, 56); }'}
    };
    await runAndWait(runtime, [kept]);
    const viewName = JSON.stringify(computeViewFrameName('kept'));
    // The probe completes only when the retained effect actually ticks.
    const probe = {
      name: 'probe',
      javascript: `const before = globalThis.keptState.ticks;
while (globalThis.keptState.ticks === before) {
  const tick = Promise.withResolvers();
  requestAnimationFrame(tick.resolve);
  await tick.promise;
}
export const live = globalThis.keptState.stops === 0 && globalThis.keptState.ticks > before;
export const retained = window.parent[${viewName}].document.querySelector('[data-view]')?.textContent === 'kept view';`
    };

    const heldRun = runtime.host.run([kept, probe], undefined, {heldCells: ['kept']});
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === heldRun);
    runtime.host.startCells(['kept']);
    await runtime.waitFor(
      message => readCellResult(message)?.name === 'kept' && 'runId' in message && message.runId === heldRun
    );
    await runAndWait(runtime, [
      kept,
      {name: 'after', javascript: 'export const stops = globalThis.keptState.stops;'}
    ]);

    for (const name of ['live', 'retained']) {
      expect(runtime.messages.flatMap(message => readExport(message, 'probe', name) ?? [])).toEqual(['true']);
    }
    expect(
      runtime.messages.some(
        message =>
          'runId' in message &&
          message.runId === heldRun &&
          'name' in message &&
          message.name === 'kept' &&
          message.type === 'cell-started'
      )
    ).toBe(true);
    expect(runtime.messages.flatMap(message => readExport(message, 'after', 'stops') ?? [])).toEqual(['2']);
  });

  test('a non-executable owner retains live state through admission, start, signal and remount until repair or removal', async () => {
    const runtime = startRuntime();
    const captureRun = async (cells: readonly RunCell[]) => {
      const boundary = runtime.messages.length;
      await runAndWait(runtime, cells);
      return runtime.messages.slice(boundary);
    };
    const frame = await addViewFrame('kept', 'light');
    const driver = {
      name: 'driver',
      javascript: `import {slider} from 'typerion:input';
export const input = slider({min: 0, max: 10, value: 1});`
    };
    const kept = {
      name: 'kept',
      javascript: `import {input} from 'cell:driver';
import {slider} from 'typerion:input';
import {effect} from 'typerion:signal';
import {view} from 'typerion:view';
globalThis.ownerCounts ??= {bodies: 0, effects: 0, stops: 0};
input.get();
export const paint = ++globalThis.ownerCounts.bodies;
export const local = slider({min: 0, max: 20, value: 5});
local.get();
view.textContent = 'Drawing ' + paint;
effect(() => { local.get(); globalThis.ownerCounts.effects += 1; });
effect(() => () => { globalThis.ownerCounts.stops += 1; });`,
      viewShell: {html: '<div data-view></div>', css: ''}
    };
    const picker = readFixture('tables').find(cell => cell.name === 'picker')!;
    const reader = {
      name: 'reader',
      javascript: `import {local} from 'cell:kept';
import {picked} from 'cell:picker';
export const result = local.get() + ':' + picked.get().map(row => row.name).join(',');`
    };
    await runAndWait(runtime, [driver, kept, picker, reader]);
    runtime.host.setControl('kept', 0, 9);
    runtime.host.setTableSelection('picker', ['Mars'], 1);
    await runtime.waitFor(message => readExport(message, 'reader', 'result') === '"9:Mars"');
    const query = {
      search: '',
      filters: [],
      sorting: [],
      pageIndex: 0,
      pageSize: 3,
      withPicks: true as const
    };
    const pickedBefore = await runtime.host.queryTable('picker', query);
    const owner: RunCell = {name: 'kept', kind: 'held', viewShell: kept.viewShell};
    const heldPicker: RunCell = {name: 'picker', kind: 'held'};
    const viewName = JSON.stringify(computeViewFrameName('kept'));
    const probe = {
      name: 'probe',
      javascript: `export const bodies = globalThis.ownerCounts.bodies;
export const effects = globalThis.ownerCounts.effects;
export const stops = globalThis.ownerCounts.stops;
export const drawing = window.parent[${viewName}].document.querySelector('[data-view]').textContent;`
    };
    const since = runtime.messages.length;
    const held = await captureRun([driver, owner, heldPicker, reader, probe]);
    const bodiesBefore = held.flatMap(message => readExport(message, 'probe', 'bodies') ?? []);
    const effectsBefore = held.flatMap(message => readExport(message, 'probe', 'effects') ?? []);
    runtime.host.startCells(['kept', 'picker', 'reader']);
    runtime.host.remountViews(['kept']);
    runtime.host.setControl('kept', 0, 11);
    const after = await captureRun([driver, owner, heldPicker, reader, probe]);

    expect(await runtime.host.queryTable('picker', query)).toEqual(pickedBefore);
    expect(after.flatMap(message => readExport(message, 'probe', 'bodies') ?? [])).toEqual(bodiesBefore);
    expect(after.flatMap(message => readExport(message, 'probe', 'stops') ?? [])).toEqual(['1']);
    expect(after.flatMap(message => readExport(message, 'probe', 'drawing') ?? [])).toEqual(['"Drawing 2"']);
    expect(Number(after.flatMap(message => readExport(message, 'probe', 'effects') ?? [])[0])).toBe(
      Number(effectsBefore[0]) + 1
    );
    expect(
      runtime.messages
        .slice(since)
        .filter(
          message => message.type === 'cell-started' && ['kept', 'picker', 'reader'].includes(message.name)
        )
    ).toEqual([]);
    expect(frame.isConnected).toBe(true);

    const repaired = await captureRun([driver, kept, picker, reader, probe]);
    expect(repaired.flatMap(message => readExport(message, 'reader', 'result') ?? [])).toEqual(['"11:Mars"']);
    expect(repaired.flatMap(message => readExport(message, 'probe', 'bodies') ?? [])).toEqual(['3']);
    expect(repaired.flatMap(message => readExport(message, 'probe', 'stops') ?? [])).toEqual(['2']);
    expect(repaired.flatMap(message => readExport(message, 'probe', 'drawing') ?? [])).toEqual([
      '"Drawing 3"'
    ]);

    await runAndWait(runtime, [driver, owner, heldPicker, reader]);
    runtime.host.dropCells(['kept', 'picker', 'reader']);
    const reused = await captureRun([driver, kept, picker, reader, probe]);
    expect(reused.flatMap(message => readExport(message, 'reader', 'result') ?? [])).toEqual(['"5:"']);
    expect(reused.flatMap(message => readExport(message, 'probe', 'bodies') ?? [])).toEqual(['4']);
    expect(reused.flatMap(message => readExport(message, 'probe', 'stops') ?? [])).toEqual(['3']);
  });

  test('targeted execution retains unrelated bodies, effects, frames and picks, including an empty selection', async () => {
    const runtime = startRuntime();
    await addViewFrame('apart', 'light');
    const upper = {
      name: 'upper',
      javascript: `globalThis.targetedCounts ??= {upper: 0, lower: 0, apart: 0, stops: 0, ticks: 0};
globalThis.targetedCounts.upper += 1;
export const value = 1;`
    };
    const lower = {
      name: 'lower',
      javascript: `import {value} from 'cell:upper';
globalThis.targetedCounts.lower += 1;
export const reading = value;`
    };
    const apart = {
      name: 'apart',
      javascript: `import {effect} from 'typerion:signal';
import {view} from 'typerion:view';
globalThis.targetedCounts.apart += 1;
view.textContent = 'Drawing ' + globalThis.targetedCounts.apart;
effect(() => {
  const timer = setInterval(() => { globalThis.targetedCounts.ticks += 1; }, ${TARGETED_TICK_MS});
  return () => {
    clearInterval(timer);
    globalThis.targetedCounts.stops += 1;
  };
});`,
      viewShell: {html: '<div data-view></div>', css: ''}
    };
    const picker = readFixture('tables').find(cell => cell.name === 'picker')!;
    const viewName = JSON.stringify(computeViewFrameName('apart'));
    const probe = {
      name: 'probe',
      javascript: `const state = globalThis.targetedCounts;
const before = state.ticks;
while (state.ticks === before) {
  const tick = Promise.withResolvers();
  requestAnimationFrame(tick.resolve);
  await tick.promise;
}
export const ticking = state.ticks > before;
export const counts = [state.upper, state.lower, state.apart, state.stops].join(':');
const drawing = window.parent[${viewName}].document;
globalThis.targetedDrawing ??= drawing;
export const sameDrawing = globalThis.targetedDrawing === drawing;
export const drawn = drawing.body.textContent.includes('Drawing ' + state.apart);`
    };
    const cells = [upper, lower, apart, picker, probe];
    await runAndWait(runtime, cells);
    runtime.host.setTableSelection('picker', ['Mars'], 1);
    const query = {search: '', filters: [], sorting: [], pageIndex: 0, pageSize: 3, withPicks: true as const};
    expect(await runtime.host.queryTable('picker', query)).toMatchObject({pickedCount: {kept: 1, total: 1}});
    expect(() => runtime.host.run(cells, undefined, {execute: ['absent']})).toThrow('absent');

    const empty = await runSelectedCells(runtime, cells, {execute: []});
    expect(empty.filter(message => message.type === 'cell-started')).toEqual([]);
    const unrelated = await runSelectedCells(runtime, cells, {execute: ['probe']});
    for (const [name, value] of [
      ['counts', '"1:1:1:0"'],
      ['ticking', 'true'],
      ['sameDrawing', 'true'],
      ['drawn', 'true']
    ]) {
      expect(unrelated.flatMap(message => readExport(message, 'probe', name) ?? [])).toEqual([value]);
    }
    expect(await runtime.host.queryTable('picker', query)).toMatchObject({pickedCount: {kept: 1, total: 1}});

    const refused = await runSelectedCells(runtime, cells, {execute: ['upper']});
    expect(refused.find(message => message.type === 'cell-failed')).toMatchObject({
      error: expect.stringContaining('cell:lower must execute')
    });
    const edited = [
      {...upper, javascript: upper.javascript.replace('value = 1', 'value = 7')},
      ...cells.slice(1)
    ];
    const changed = await runSelectedCells(runtime, edited, {execute: ['upper', 'lower', 'probe']});
    expect(changed.flatMap(message => readExport(message, 'probe', 'counts') ?? [])).toEqual(['"2:2:1:0"']);
    expect(changed.flatMap(message => readExport(message, 'lower', 'reading') ?? [])).toEqual(['7']);

    const held = [{name: 'upper', kind: 'held' as const}, ...cells.slice(1)];
    const stopped = await runSelectedCells(runtime, held, {execute: ['upper', 'lower', 'probe']});
    expect(stopped.flatMap(message => readExport(message, 'probe', 'counts') ?? [])).toEqual(['"2:2:1:0"']);
    const repaired = await runSelectedCells(runtime, edited, {execute: ['upper', 'lower', 'probe']});
    expect(repaired.flatMap(message => readExport(message, 'probe', 'counts') ?? [])).toEqual(['"3:3:1:0"']);
    const replaced = await runSelectedCells(runtime, edited, {execute: ['apart', 'probe']});
    expect(replaced.flatMap(message => readExport(message, 'probe', 'counts') ?? [])).toEqual(['"3:3:2:1"']);
    expect(replaced.flatMap(message => readExport(message, 'probe', 'drawn') ?? [])).toEqual(['true']);
    expect(replaced.flatMap(message => readExport(message, 'probe', 'ticking') ?? [])).toEqual(['true']);
  });

  test('targeted execution retains checked captured modules and finished private inputs', async () => {
    const runtime = startRuntime();
    const cells = [
      {
        name: 'root',
        javascript: `import {value, entryBodies} from 'typerion:milo/library';
globalThis.rootBodies = (globalThis.rootBodies ?? 0) + 1;
export const result = [value, entryBodies, globalThis.rootBodies].join(':');`
      },
      {name: 'apart', javascript: 'export const value = 2;'}
    ];
    const dependencies: RunDependencies = {
      imports: {'typerion:milo/library': 'entry'},
      importsByCell: {root: ['typerion:milo/library'], apart: []},
      modules: [
        {
          specifier: 'entry',
          javascript: `export {value} from 'private';
globalThis.entryBodies = (globalThis.entryBodies ?? 0) + 1;
export const entryBodies = globalThis.entryBodies;`,
          imports: ['private']
        },
        {
          specifier: 'private',
          javascript: `globalThis.privateBodies = (globalThis.privateBodies ?? 0) + 1;
export const value = globalThis.privateBodies;`,
          imports: []
        }
      ],
      notebooks: [
        {
          specifier: 'typerion:milo/library',
          sha256: 'a'.repeat(64),
          entryModule: 'entry',
          cells: [{module: 'private', cell: {name: 'value'}}],
          imports: {},
          moduleUrlByPackage: {}
        }
      ]
    };
    const first = await runSelectedCells(runtime, cells, {dependencies});
    expect(first.flatMap(message => readExport(message, 'root', 'result') ?? [])).toEqual(['"1:1:1"']);
    const empty = await runSelectedCells(runtime, cells, {dependencies, execute: []});
    expect(empty.filter(message => message.type === 'cell-started')).toEqual([]);
    await runSelectedCells(runtime, cells, {dependencies, execute: ['apart']});
    const targeted = await runSelectedCells(runtime, cells, {dependencies, execute: ['root']});
    expect(targeted.flatMap(message => (message.type === 'cell-started' ? [message.name] : []))).toEqual([
      'root'
    ]);
    expect(targeted.flatMap(message => readExport(message, 'root', 'result') ?? [])).toEqual(['"1:1:2"']);
  });

  test('targeted execution consumes pending signal work once without disposing a kept release effect', async () => {
    const runtime = startRuntime();
    const driver = {
      name: 'driver',
      javascript: `import {slider, toggle} from 'typerion:input';
import {effect} from 'typerion:signal';
export const input = slider({min: 0, max: 10, value: 0});
const release = toggle({value: false});
effect(() => { if (release.get()) { globalThis.releaseTargetedBarrier?.(); } });`
    };
    const value = {
      name: 'value',
      javascript: `import {input} from 'cell:driver';
globalThis.targetedBodies = (globalThis.targetedBodies ?? 0) + 1;
export const seen = input.get();
export const bodies = globalThis.targetedBodies;`
    };
    const reader = {name: 'reader', javascript: "import {seen} from 'cell:value'; export {seen};"};
    const barrier = {
      name: 'barrier',
      javascript: `const waiting = new Promise(resolve => { globalThis.releaseTargetedBarrier = resolve; });
console.log('Barrier ready');
await waiting;`
    };
    const probe = {name: 'probe', javascript: 'export const bodies = globalThis.targetedBodies;'};
    const cells = [driver, value, reader, barrier, probe];
    await runSelectedCells(runtime, cells, {heldCells: ['barrier']});
    runtime.host.run(cells, undefined, {execute: ['barrier']});
    await waitForBodySetup(runtime, 'barrier');
    runtime.host.setControl('driver', 0, 1);
    const newer = runtime.host.run(cells, undefined, {execute: ['value', 'reader'], heldCells: ['barrier']});
    runtime.host.setControl('driver', 1, true);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === newer);
    const settled = await runSelectedCells(runtime, cells, {execute: ['probe'], heldCells: ['barrier']});
    expect(settled.flatMap(message => readExport(message, 'probe', 'bodies') ?? [])).toEqual(['2']);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'seen') ?? [])).toEqual([
      '0',
      '1'
    ]);
  });

  test(
    'a later independent run finishes while Python waits for its pinned file',
    async () => {
      const olderBytes = new TextEncoder().encode('7\n');
      const newerBytes = new TextEncoder().encode('11\n');
      const olderSha256 = await computeSha256(olderBytes, 'hex');
      const newerSha256 = await computeSha256(newerBytes, 'hex');
      const requested = createBarrier<string>();
      const held = createBarrier<FileAnswer>();
      let phase = 'waiting for the original file read';
      const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {
        readDataFile: async sha256 => {
          if (sha256 === olderSha256) {
            requested.resolve(sha256);
            return held.promise;
          }
          if (sha256 === newerSha256) {
            return {kind: 'file', bytes: newerBytes};
          }
          throw new Error(`Unexpected file pin ${sha256}.`);
        }
      });
      onTestFailed(() => {
        console.error('Independent-run boundary:', phase, runtime.messages);
      });
      const cells = [
        {
          name: 'slow',
          language: 'python',
          source: "value = int(open('data/value.txt').read())\n__all__ = ['value']"
        },
        {name: 'quick', javascript: 'export const value = 42;'}
      ] satisfies readonly RunCell[];
      const older = runtime.host.run(cells, undefined, {
        execute: ['slow'],
        files: {'data/value.txt': olderSha256}
      });
      expect(await requested.promise).toBe(olderSha256);
      phase = 'waiting for the independent TypeScript run';
      const newer = runtime.host.run(cells, undefined, {
        execute: ['quick'],
        files: {'data/value.txt': newerSha256}
      });
      try {
        await vi.waitFor(() =>
          expect(
            runtime.messages.some(message => message.type === 'run-finished' && message.runId === newer)
          ).toBe(true)
        );
        expect(runtime.messages.flatMap(message => readExport(message, 'quick', 'value') ?? [])).toEqual([
          '42'
        ]);
        expect(
          runtime.messages.some(message => message.type === 'run-finished' && message.runId === older)
        ).toBe(false);
      } finally {
        held.resolve({kind: 'file', bytes: olderBytes});
      }
      phase = 'waiting for the original Python result';
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === older);
      expect(runtime.messages.flatMap(message => readExport(message, 'slow', 'value') ?? [])).toEqual(['7']);
      expect(
        runtime.messages.filter(message => message.type === 'run-finished').map(message => message.runId)
      ).toEqual([newer, older]);
      expect(
        runtime.messages.filter(message => message.type === 'cell-started' && message.name === 'slow')
      ).toHaveLength(1);
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test(
    'stops the running Python owner after a newer manifest replaces its name with TypeScript',
    async () => {
      const runtime = startRuntime();
      const original: RunCell = {
        name: 'owner',
        language: 'python',
        source: "import asyncio\nprint('Python loop entered')\nwhile True:\n    await asyncio.sleep(0)"
      };
      const cells = [
        {name: 'owner', javascript: 'export const answer = 42;'},
        {name: 'quick', javascript: 'export const answer = 7;'},
        {name: 'later', language: 'python', source: "answer = 21\n__all__ = ['answer']"}
      ] satisfies readonly RunCell[];
      try {
        const older = runtime.host.run([original]);
        await runtime.waitFor(
          message => message.type === 'cell-started' && message.runId === older && message.name === 'owner'
        );
        await runtime.waitFor(
          message =>
            message.type === 'cell-log' &&
            message.name === 'owner' &&
            message.entries.some(entry => entry.text === 'Python loop entered')
        );

        const newer = runtime.host.run(cells, undefined, {execute: ['quick']});
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === newer);
        expect(runtime.messages.some(message => readExport(message, 'quick', 'answer') === '7')).toBe(true);
        expect(
          runtime.messages.some(message => message.type === 'run-finished' && message.runId === older)
        ).toBe(false);
        expect(
          runtime.messages.some(
            message => message.type === 'cell-started' && message.runId === newer && message.name === 'owner'
          )
        ).toBe(false);

        runtime.host.stopCell('owner');
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === older);
        const replacement = runtime.host.run(cells, undefined, {execute: ['owner']});
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === replacement);
        expect(
          runtime.messages.some(
            message =>
              message.type === 'cell-finished' &&
              message.runId === replacement &&
              readExport(message, 'owner', 'answer') === '42'
          )
        ).toBe(true);

        const later = runtime.host.run(cells, undefined, {execute: ['later']});
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === later);
        expect(
          runtime.messages.some(
            message =>
              message.type === 'cell-finished' &&
              message.runId === later &&
              readExport(message, 'later', 'answer') === '21'
          )
        ).toBe(true);
        expect(
          runtime.messages.filter(message => message.type === 'run-finished').map(message => message.runId)
        ).toEqual([newer, older, replacement, later]);
      } finally {
        runtime.host.dispose();
        runtime.frame.remove();
      }
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test(
    'a completed held admission keeps its queued Python start through a newer independent completion',
    async () => {
      const bytes = new TextEncoder().encode('7\n');
      const sha256 = await computeSha256(bytes, 'hex');
      const requested = createBarrier<string>();
      const file = createBarrier<FileAnswer>();
      const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {
        readDataFile: pin => {
          requested.resolve(pin);
          return file.promise;
        }
      });
      const cells = [
        {
          name: 'slow',
          language: 'python',
          source: "value = int(open('data/value.txt').read())\n__all__ = ['value']"
        },
        {name: 'held', language: 'python', source: "value = 11\n__all__ = ['value']"},
        {name: 'quick', javascript: 'export const value = 42;'}
      ] satisfies readonly RunCell[];
      const options = {files: {'data/value.txt': sha256}, heldCells: ['held']};
      const slow = runtime.host.run(cells, undefined, {...options, execute: ['slow']});
      expect(await requested.promise).toBe(sha256);
      try {
        const held = runtime.host.run(cells, undefined, {...options, execute: []});
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === held);
        runtime.host.startCells(['held']);
        const quick = runtime.host.run(cells, undefined, {files: options.files, execute: ['quick']});
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === quick);
        expect(runtime.host.readRetainedRunIds().has(held)).toBe(true);
        expect(
          runtime.messages.some(message => message.type === 'cell-started' && message.name === 'held')
        ).toBe(false);
        expect(runtime.messages.flatMap(message => readExport(message, 'quick', 'value') ?? [])).toEqual([
          '42'
        ]);
        file.resolve({kind: 'file', bytes});
        await runtime.waitFor(message => message.type === 'run-finished' && message.runId === slow);
        const result = await runtime.waitFor(message => readExport(message, 'held', 'value') === '11');
        expect(result).toMatchObject({type: 'cell-finished', runId: held});
        expect(
          runtime.messages.filter(message => message.type === 'cell-started' && message.name === 'held')
        ).toHaveLength(1);
      } finally {
        file.resolve({kind: 'file', bytes});
      }
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test(
    'an older queued reader consumes its values and file before a newer writer replaces them',
    async () => {
      const olderBytes = new TextEncoder().encode('7\n');
      const newerBytes = new TextEncoder().encode('11\n');
      const olderSha256 = await computeSha256(olderBytes, 'hex');
      const newerSha256 = await computeSha256(newerBytes, 'hex');
      const requested = createBarrier<string>();
      const held = createBarrier<FileAnswer>();
      const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {
        readDataFile: async sha256 => {
          if (sha256 === olderSha256) {
            requested.resolve(sha256);
            return held.promise;
          }
          if (sha256 === newerSha256) {
            return {kind: 'file', bytes: newerBytes};
          }
          throw new Error(`Unexpected file pin ${sha256}.`);
        }
      });
      const source = {name: 'source', javascript: 'export const value = 3;'};
      const slow = {
        name: 'slow',
        language: 'python',
        source: "value = int(open('data/value.txt').read())\n__all__ = ['value']"
      } satisfies RunCell;
      const reader = {
        name: 'reader',
        javascript: `import {value as source} from 'cell:source';
import {value as slow} from 'cell:slow';
export const value = source + slow;`
      };
      const free = {name: 'free', javascript: 'export const value = 42;'};
      const older = runtime.host.run([source, slow, reader, free], undefined, {
        execute: ['source', 'slow', 'reader'],
        files: {'data/value.txt': olderSha256}
      });
      await requested.promise;
      await runtime.waitFor(
        message => message.type === 'cell-finished' && message.runId === older && message.name === 'source'
      );
      const newer = runtime.host.run(
        [{...source, javascript: 'export const value = 11;'}, slow, reader, free],
        undefined,
        {
          execute: ['source', 'reader', 'free'],
          files: {'data/value.txt': newerSha256}
        }
      );
      try {
        await runtime.waitFor(
          message => message.type === 'cell-finished' && message.runId === newer && message.name === 'free'
        );
        expect(
          runtime.messages.some(
            message => message.type === 'cell-started' && message.runId === newer && message.name === 'source'
          )
        ).toBe(false);
      } finally {
        held.resolve({kind: 'file', bytes: olderBytes});
      }
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === older);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === newer);
      expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'value') ?? [])).toEqual([
        '10',
        '18'
      ]);
      expect(runtime.messages.flatMap(message => readExport(message, 'slow', 'value') ?? [])).toEqual(['7']);
      expect(
        runtime.messages
          .flatMap(message =>
            message.type === 'cell-started' || message.type === 'cell-finished'
              ? [`${message.type}:${message.runId}:${message.name}`]
              : []
          )
          .filter(
            event => event === `cell-finished:${older}:reader` || event === `cell-started:${newer}:source`
          )
      ).toEqual([`cell-finished:${older}:reader`, `cell-started:${newer}:source`]);
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test('targeted execution orders a newer body after its slow older body instead of cancelling it', async () => {
    const runtime = startRuntime();
    const driver = {
      name: 'driver',
      javascript: `import {toggle} from 'typerion:input';
import {effect} from 'typerion:signal';
export const release = toggle({value: false});
effect(() => { if (release.get()) { globalThis.releaseOlderTarget?.(); } });`
    };
    const older = {
      name: 'value',
      javascript: `globalThis.targetedOrder = ['older started'];
const waiting = new Promise(resolve => { globalThis.releaseOlderTarget = resolve; });
console.log('Older body ready');
await waiting;
globalThis.targetedOrder.push('older finished');
export const value = 'older';`
    };
    runtime.host.run([driver, older]);
    await waitForBodySetup(runtime, 'value');
    const newer = {
      name: 'value',
      javascript: `globalThis.targetedOrder.push('newer');
export const order = globalThis.targetedOrder.join(':');`
    };
    const second = runtime.host.run([driver, newer], undefined, {execute: ['value']});
    runtime.host.setControl('driver', 0, true);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === second);
    expect(runtime.messages.flatMap(message => readExport(message, 'value', 'value') ?? [])).toEqual([
      '"older"'
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'value', 'order') ?? [])).toEqual([
      '"older started:older finished:newer"'
    ]);
  });

  test('retired theme references cannot own a replacement frame or restore its controls and picks', async () => {
    const runtime = startRuntime();
    const oldFrame = await addViewFrame('view', 'light');
    const viewName = JSON.stringify(computeViewFrameName('view'));
    const picker = readFixture('tables').filter(cell => cell.name === 'picker');
    const query = {
      search: '',
      filters: [],
      sorting: [],
      pageIndex: 0,
      pageSize: 3,
      withPicks: true as const
    };
    await runAndWait(runtime, [
      {
        name: 'view',
        javascript: `import {slider} from 'typerion:input';
export const level = slider({min: 0, max: 10, value: 2});
export const reading = level.get();
globalThis.retiredControl = level;
globalThis.retiredWindow = window.parent[${viewName}];
globalThis.retiredDocument = globalThis.retiredWindow.document;`,
        viewShell: {html: '<div data-view>retired output</div>', css: ''}
      },
      ...picker
    ]);
    runtime.host.setControl('view', 0, 5);
    await runtime.waitFor(message => readExport(message, 'view', 'reading') === '5');
    runtime.host.setTableSelection('picker', ['Mars'], 1);
    expect(await runtime.host.queryTable('picker', query)).toMatchObject({
      pagePicked: [false, false, true],
      pickedCount: {kept: 1, total: 1}
    });

    runtime.host.dropCells(['view', 'picker']);
    oldFrame.name = '';
    runtime.host.setTheme('dark');
    runtime.host.setControl('view', 0, 9);
    await runAndWait(runtime, [
      {
        name: 'retired-probe',
        javascript: `export const scheme = globalThis.retiredDocument.documentElement.style.colorScheme;
export const value = globalThis.retiredControl.get();`
      }
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'retired-probe', 'scheme') ?? [])).toEqual(
      ['"dark"']
    );
    expect(runtime.messages.flatMap(message => readExport(message, 'retired-probe', 'value') ?? [])).toEqual([
      '5'
    ]);
    expect(await runtime.host.queryTable('picker', query)).toBeUndefined();

    oldFrame.remove();
    await addViewFrame('view', 'light');
    runtime.host.setTheme('light');
    await runAndWait(runtime, [
      {
        name: 'view',
        javascript: `import {slider} from 'typerion:input';
export const level = slider({min: 0, max: 10, value: 2});`,
        viewShell: {html: '<div data-view>fresh output</div>', css: ''}
      },
      ...picker,
      {
        name: 'replacement-probe',
        javascript: `import {level} from 'cell:view';
const fresh = window.parent[${viewName}];
globalThis.retiredDocument.body.textContent = 'old raw reference changed';
export const isolated = globalThis.retiredDocument !== fresh.document && globalThis.retiredWindow !== fresh;
export const retiredScheme = globalThis.retiredDocument.documentElement.style.colorScheme;
export const currentScheme = fresh.document.documentElement.style.colorScheme;
export const currentText = fresh.document.querySelector('[data-view]').textContent;
export const currentValue = level.get();`
      }
    ]);
    const expected = {
      isolated: 'true',
      retiredScheme: '"dark"',
      currentScheme: '"light"',
      currentText: '"fresh output"',
      currentValue: '2'
    };
    for (const [name, value] of Object.entries(expected)) {
      expect(
        runtime.messages.flatMap(message => readExport(message, 'replacement-probe', name) ?? [])
      ).toEqual([value]);
    }
    expect(await runtime.host.queryTable('picker', query)).toMatchObject({
      pagePicked: [false, false, false],
      pickedCount: {kept: 0, total: 0}
    });
  });

  test('drop during an awaited body releases the queue and never resurrects its exports on completion', async () => {
    const runtime = startRuntime();
    const runId = runtime.host.run([
      {
        name: 'gone',
        javascript: `console.log('waiting');
await new Promise(resolve => { globalThis.finishDroppedBody = resolve; });
console.log('late');
window.parent.postMessage({
  channel: 'typerion-runtime', event: {
    channel: 'typerion-runtime', type: 'cell-finished', runId: 0, name: 'gone',
    durationMs: 0, exports: [{name: 'old', preview: 'forged late result'}], controls: []
  }
}, '*');
export const old = 'old';`
      },
      {name: 'queued', javascript: `export const shouldNotRun = true;`}
    ]);
    await runtime.waitFor(message => message.type === 'cell-log' && message.name === 'gone');
    runtime.host.dropCells(['gone', 'queued']);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    await runAndWait(runtime, [
      {
        name: 'gone',
        javascript: `globalThis.finishDroppedBody(); await Promise.resolve();
export const fresh = 'fresh';`
      }
    ]);

    expect(runtime.messages.flatMap(message => readExport(message, 'gone', 'old') ?? [])).toEqual([]);
    expect(
      runtime.messages.some(message => message.type === 'cell-started' && message.name === 'queued')
    ).toBe(false);
    expect(
      runtime.messages.flatMap(message =>
        message.type === 'cell-log' ? message.entries.map(entry => entry.text) : []
      )
    ).toEqual(['waiting']);
    expect(runtime.messages.flatMap(message => readExport(message, 'gone', 'fresh') ?? [])).toEqual([
      '"fresh"'
    ]);
  });

  test('a dropped name starts with fresh controls, clock visibility and table picks when reused', async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'controls');
    runtime.host.setControl('knobs', 0, 42);
    runtime.host.setVisible('knobs', false);
    await runtime.waitFor(message => readExport(message, 'reader', 'reading') === '42');
    runtime.host.dropCells(['knobs']);
    const runId = runtime.host.run(readFixture('controls'));
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    expect(
      runtime.messages.some(
        message =>
          'runId' in message && message.runId === runId && readExport(message, 'reader', 'reading') === '20'
      )
    ).toBe(true);
    runtime.host.setControl('knobs', 2, {isPlaying: true});
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.05');

    runtime.host.setTableSelection('picker', ['Mars'], 1);
    await runAndWait(runtime, readFixture('tables'));
    const query = {search: '', filters: [], sorting: [], pageIndex: 0, pageSize: 1};
    const droppedPage = runtime.host.queryTable('picker', query);
    const keptPage = runtime.host.queryTable('planets', query);
    runtime.host.dropCells(['picker']);
    expect(await droppedPage).toBeUndefined();
    expect(await keptPage).toMatchObject({rowCount: 12});
    const tablesRun = runtime.host.run(readFixture('tables'));
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === tablesRun);
    expect(
      runtime.messages.some(
        message =>
          'runId' in message && message.runId === tablesRun && readExport(message, 'reader', 'names') === '""'
      )
    ).toBe(true);
  });

  test.each(['python', 'r'])(
    'drops a running %s cell without resurrecting it and restores the surviving lane cells',
    async language => {
      const runtime = startRuntime();
      const runId = runtime.host.run(readFixture(`${language}-stop`));
      let recoveryPhase = 'waiting for spin';
      onTestFailed(() => {
        console.error(
          'LANE_DROP_RECOVERY_DIAGNOSTIC',
          JSON.stringify({language, recoveryPhase, runId, messages: runtime.messages})
        );
      });
      await runtime.waitFor(message => message.type === 'cell-started' && message.name === 'spin');

      runtime.host.dropCells(['spin']);
      recoveryPhase = 'waiting for initial run-finished';
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      recoveryPhase = 'waiting for recovered reader 21';
      await runtime.waitFor(message => readExport(message, 'reader', 'shown') === '21');

      expect(
        runtime.messages.some(
          message =>
            (message.type === 'cell-finished' || message.type === 'cell-failed') && message.name === 'spin'
        )
      ).toBe(false);
    },
    120_000
  );

  test('drops idle Python namespaces without restarting the surviving cell or waiting for another run', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'gone',
        language: 'python',
        source: `import asyncio, __main__
__main__.dropped_task_stopped = False
async def ticking():
    try:
        while True:
            await asyncio.sleep(0.01)
    finally:
        __main__.dropped_task_stopped = True
asyncio.create_task(ticking())
value = 1
__all__ = ['value']`
      },
      {
        name: 'keeper',
        language: 'python',
        source: `import asyncio, sys, __main__
from cell.gone import value
async def observe_drop():
    while ('cell.gone' in __main__._cell_objects or 'cell.gone' in sys.modules
           or not __main__.dropped_task_stopped):
        await asyncio.sleep(0.01)
    print('purged without restart')
asyncio.create_task(observe_drop())`
      }
    ]);

    runtime.host.dropCells(['gone']);

    await runtime.waitFor(
      message =>
        message.type === 'cell-log' &&
        message.name === 'keeper' &&
        message.entries.some(entry => entry.text === 'purged without restart')
    );
  }, 90_000);

  test('rejects a queued old cell log after old → new → old reuse without exposing transport metadata', async () => {
    const held: {
      frame: HTMLIFrameElement | undefined;
      envelope: v.InferOutput<typeof runtimeEnvelopeSchema> | undefined;
    } = {frame: undefined, envelope: undefined};
    const holdOldLog = (event: MessageEvent): void => {
      if (event.source !== held.frame?.contentWindow || event.origin !== SANDBOX_ORIGIN) {
        return;
      }
      const parsed = v.safeParse(runtimeEnvelopeSchema, event.data);
      if (parsed.success && parsed.output.event.type === 'cell-log' && parsed.output.event.name === 'old') {
        held.envelope = parsed.output;
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('message', holdOldLog, true);
    disposers.push(() => window.removeEventListener('message', holdOldLog, true));
    const runtime = startRuntime();
    held.frame = runtime.frame;
    await runAndWait(runtime, [{name: 'old', javascript: "console.log('queued old log');"}]);
    if (held.envelope === undefined) {
      throw new Error('The browser must deliver the original log before its retirement.');
    }
    window.removeEventListener('message', holdOldLog, true);
    runtime.host.dropCells(['old']);
    await runAndWait(runtime, [{name: 'new', javascript: 'export const present = true;'}]);
    runtime.host.dropCells(['new']);

    await runAndWait(runtime, [
      {
        name: 'old',
        javascript: `window.parent.postMessage(${JSON.stringify(held.envelope)}, '*');
console.log('current replacement');`
      }
    ]);

    const logs = runtime.messages.filter(message => message.type === 'cell-log');
    expect(logs).toEqual([
      {
        channel: expect.any(String),
        type: 'cell-log',
        name: 'old',
        entries: [{level: 'log', text: 'current replacement'}],
        omitted: 0
      }
    ]);
  });

  test('keeps unexecuted Python task logs but rejects delayed cancellation output after name reuse', async () => {
    const runtime = startRuntime();
    const ownedCell: RunCell = {
      name: 'old',
      language: 'python',
      source: `import asyncio, __main__
__main__.normal_resume = asyncio.Event()
__main__.normal_seen = asyncio.Event()
__main__.cleanup_started = asyncio.Event()
__main__.cleanup_release = asyncio.Event()
__main__.cleanup_finished = asyncio.Event()
async def owned():
    try:
        await __main__.normal_resume.wait()
        print('valid across rerun')
        __main__.normal_seen.set()
        await asyncio.Event().wait()
    finally:
        __main__.cleanup_started.set()
        await __main__.cleanup_release.wait()
        print('stale cancellation cleanup')
        __main__.cleanup_finished.set()
asyncio.create_task(owned())
await asyncio.sleep(0)`
    };
    await runAndWait(runtime, [ownedCell]);
    const resumedRun = runtime.host.run(
      [
        ownedCell,
        {
          name: 'release',
          language: 'python',
          source: `import __main__
__main__.normal_resume.set()
_ = await __main__.normal_seen.wait()`
        }
      ],
      undefined,
      {execute: ['release']}
    );
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === resumedRun);
    runtime.host.dropCells(['old']);
    await runAndWait(runtime, [
      {
        name: 'new',
        language: 'python',
        source: `import __main__\n_ = await __main__.cleanup_started.wait()`
      }
    ]);
    runtime.host.dropCells(['new']);

    await runAndWait(runtime, [
      {
        name: 'old',
        language: 'python',
        source: `import __main__
__main__.cleanup_release.set()
await __main__.cleanup_finished.wait()
print('current replacement')`
      }
    ]);

    expect(
      runtime.messages.flatMap(message =>
        message.type === 'cell-log' ? message.entries.map(entry => entry.text) : []
      )
    ).toEqual(['valid across rerun', 'current replacement']);
  }, 90_000);

  test('a value one cell exports reaches the cell that imports it', async () => {
    const results = await runFixture(startRuntime(), 'value-flow');

    expect(results).toEqual([
      finished('circle', {radius: '2', unit: '"m"'}),
      finished('area', {area: '12', label: '"12 m²"'})
    ]);
  });

  test.each(READER_FILE_CONSUMERS)(
    'reader-file: $language imports a fallback beside an empty exported file',
    async reader => {
      const runtime = startRuntime();
      const baselineId = runtime.host.run([
        {name: 'upload', javascript: 'export const fallback = 7;'},
        reader
      ]);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === baselineId);
      const baseline = runtime.messages.find(
        message =>
          message.type === 'cell-finished' && message.runId === baselineId && message.name === reader.name
      );
      expect(baseline).toMatchObject({exports: [{name: 'answer', preview: '8'}]});

      const runId = runtime.host.run([EMPTY_READER_FILE_CELL, reader]);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const results = runtime.messages.flatMap(message =>
        'runId' in message && message.runId === runId ? (readCellResult(message) ?? []) : []
      );
      expect(results.find(result => result.name === 'upload')).toMatchObject({
        type: 'cell-finished',
        exports: expect.arrayContaining([{name: 'fallback', preview: '7'}])
      });
      expect(results.find(result => result.name === reader.name)).toMatchObject({
        type: 'cell-finished',
        exports: [{name: 'answer', preview: '8'}]
      });
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test.each(READER_FILE_CONSUMERS)(
    'reader-file: security RF-6 $language imports a scalar beside an unused throwing Proxy',
    async reader => {
      const runtime = startRuntime();
      const baseline = await runReaderFileResults(runtime, [
        {name: 'upload', javascript: 'export const fallback = 7;'},
        reader
      ]);
      expect(readExport(readReaderFileResult(baseline, 'reader'), 'reader', 'answer')).toBe('8');
      const results = await runReaderFileResults(runtime, [
        {
          name: 'upload',
          javascript: `export const fallback = 7;
export const unused = new Proxy({}, {
  ownKeys() {
    throw new Error('The unused Proxy export was inspected.');
  }
});`
        },
        reader
      ]);
      expect(readReaderFileResult(results, 'upload')).toMatchObject({
        type: 'cell-finished',
        exports: expect.arrayContaining([{name: 'fallback', preview: '7'}])
      });
      expect(readReaderFileResult(results, 'reader')).toMatchObject({
        type: 'cell-finished',
        exports: [{name: 'answer', preview: '8'}]
      });
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test('reader-file: an empty choice keeps its slot through another control rerun', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'files',
        javascript: `import {button, file} from 'typerion:input';
export const picked = file({accept: ['.txt'], label: 'Notes'});
const refresh = button({label: 'Refresh'});
export const clicks = refresh.get();
export const fallback = picked.isEmpty ? 7 : (await picked.get().text()).length;`
      }
    ]);
    const result = runtime.messages.find(
      message => message.type === 'cell-finished' && message.name === 'files'
    );
    expect(result).toMatchObject({
      controls: [
        {kind: 'file', id: 0, label: 'Notes', accept: ['.txt'], count: 'one', value: []},
        {kind: 'button', id: 1, label: 'Refresh', value: 0}
      ]
    });

    runtime.host.setControl('files', 1, 1);
    const rerun = await runtime.waitFor(message => readExport(message, 'files', 'clicks') === '1');
    expect(rerun).toMatchObject({
      type: 'cell-finished',
      controls: [
        {kind: 'file', id: 0, label: 'Notes', accept: ['.txt'], count: 'one', value: []},
        {kind: 'button', id: 1, label: 'Refresh', value: 1}
      ],
      exports: expect.arrayContaining([{name: 'fallback', preview: '7'}])
    });
  });

  test('reader-file: invalid peer controls still publish a usable chooser and readable failure', async () => {
    const runtime = startRuntime();
    const runId = runtime.host.run([
      {
        name: 'files',
        javascript: `import {file, slider, toggle} from 'typerion:input';
const level = slider({min: 0, max: 10, value: 5});
export const picked = file({label: 'Notes'});
const enabled = toggle({label: 'Enabled', value: false});
const active = enabled.get();
const empty = picked.isEmpty;
const chosen = empty ? undefined : picked.get();
const snapshot = chosen === undefined ? null : {
  name: chosen.name,
  type: chosen.type,
  size: chosen.size,
  lastModified: chosen.lastModified,
  bytes: [...new Uint8Array(await chosen.arrayBuffer())]
};
level.set(Number.NaN);
throw new Error(JSON.stringify({empty, active, snapshot}));`
      }
    ]);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    const initial = runtime.messages.find(
      message => message.type === 'cell-failed' && message.name === 'files' && message.runId === runId
    );
    expect(initial).toMatchObject({
      type: 'cell-failed',
      name: 'files',
      controls: [
        {kind: 'file', id: 1, label: 'Notes', value: []},
        {kind: 'toggle', id: 2, label: 'Enabled', value: false}
      ]
    });
    if (initial?.type !== 'cell-failed') {
      throw new Error('The completed run did not publish a readable cell failure.');
    }
    expect(initial.error).toContain(JSON.stringify({empty: true, active: false, snapshot: null}));
    const chooser = readReaderFileControl(initial);
    const bytes = [0, 255, 13];
    const chosen = new File([new Uint8Array(bytes)], 'notes.txt', {
      type: 'text/plain',
      lastModified: 17
    });
    const selectionStart = runtime.messages.length;
    runtime.host.setControl('files', chooser.id, {files: [chosen], key: chooser.key, revision: 1});
    await expectReaderFileFailedChoice(runtime, selectionStart, {
      file: chosen,
      key: chooser.key,
      bytes,
      active: false
    });
    const toggleStart = runtime.messages.length;
    runtime.host.setControl('files', 2, true);
    await expectReaderFileFailedChoice(runtime, toggleStart, {
      file: chosen,
      key: chooser.key,
      bytes,
      active: true
    });
  });

  test.each(READER_FILE_NATIVE_LANGUAGES)(
    'reader-file: generic %s imports repeated selected files and same-metadata replacements',
    async language => {
      const runtime = startRuntime();
      const upload: RunCell = {
        name: 'upload',
        javascript: `import {file} from 'typerion:input';
const picked = file({accept: ['.bin'], label: 'Shared bytes'});
const selected = picked.get();
export const payload = {direct: selected, nested: {file: selected}, files: [selected]};`
      };
      const reader: RunCell = {
        name: 'reader',
        language,
        source:
          language === 'python'
            ? `import os
from pathlib import Path
from cell.upload import payload
picked = [payload['direct'], payload['nested']['file'], payload['files'][0]]
names = [file.name for file in picked]
sizes = [file.size for file in picked]
types = [file.type for file in picked]
contents = [list(Path(file).read_bytes()) for file in picked]
assert picked[0] is picked[1] and picked[1] is picked[2]
paths = [os.fspath(file) for file in picked]
__all__ = ['names', 'sizes', 'types', 'contents', 'paths']`
            : `payload <- cell.upload::payload
picked <- list(payload$direct, payload$nested$file, payload$files[[1]])
#' @export
names <- vapply(picked, function(file) file$name, character(1))
#' @export
sizes <- vapply(picked, function(file) file$size, numeric(1))
#' @export
types <- vapply(picked, function(file) file$type, character(1))
#' @export
contents <- lapply(picked, function(file) as.integer(readBin(file$path, "raw", n = file$size)))
#' @export
paths <- vapply(picked, function(file) file$path, character(1))`
      };
      const initialRun = runtime.host.run([upload, reader]);
      const empty = await runtime.waitFor(
        message => message.type === 'cell-failed' && message.runId === initialRun && message.name === 'upload'
      );
      expect(empty).toMatchObject({waitingForFile: 'upload'});
      let chooser = readReaderFileControl(empty);
      const name = 'notes.bin';
      const type = 'application/octet-stream';
      const lastModified = 1;
      const choices = [
        [0, 255, 13],
        [7, 8, 9]
      ] as const;
      for (const bytes of choices) {
        const file = new File([new Uint8Array(bytes)], name, {type, lastModified});
        runtime.host.setControl('upload', chooser.id, {
          key: chooser.key,
          revision: chooser.revision + 1,
          files: [file]
        });
        const expected = {
          names: [name, name, name],
          sizes: [file.size, file.size, file.size],
          types: [type, type, type],
          contents: [bytes, bytes, bytes]
        };
        const verify: RunCell = {
          name: 'verify',
          javascript: `import {names, sizes, types, contents, paths} from 'cell:reader';
export const actual = {names, sizes, types, contents};
export const result = JSON.stringify(actual) === ${JSON.stringify(JSON.stringify(expected))}
  && new Set(paths).size === 1;`
        };
        const runId = runtime.host.run([upload, reader, verify]);
        const verified = await runtime.waitFor(
          message =>
            'runId' in message &&
            message.runId === runId &&
            (message.type === 'cell-failed' || readExport(message, 'verify', 'result') !== undefined)
        );
        expect(verified).toMatchObject({type: 'cell-finished', name: 'verify'});
        expect(readExport(verified, 'verify', 'result'), readExport(verified, 'verify', 'actual')).toBe(
          'true'
        );
        const published = runtime.messages.find(
          message => message.type === 'cell-finished' && message.runId === runId && message.name === 'upload'
        );
        if (published === undefined) {
          throw new Error('The selected file producer did not publish its real control state.');
        }
        chooser = readReaderFileControl(published);
      }
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test(
    'reader-file: security RF-4 an R path alone cannot mint an original browser File',
    async () => {
      const runtime = startRuntime();
      const selectedBytes = [0, 255, 13];
      const owned: RunCell = {
        name: 'owner',
        language: 'r',
        source: `#' @export
chosen <- typerion::file(label = "Private bytes")
if (is.null(chosen)) stop("Choose private bytes before reading.")`
      };
      const initialRun = runtime.host.run([owned]);
      const empty = await runtime.waitFor(
        message => message.type === 'cell-failed' && message.runId === initialRun && message.name === 'owner'
      );
      expect(empty).toMatchObject({waitingForFile: 'owner'});
      const chooser = readReaderFileControl(empty);
      runtime.host.setControl('owner', chooser.id, {
        key: chooser.key,
        revision: chooser.revision + 1,
        files: [new File([new Uint8Array(selectedBytes)], 'private.bin', {type: 'application/octet-stream'})]
      });
      const peer: RunCell = {
        name: 'peer',
        language: 'r',
        source: `#' @export
returned <- cell.owner::chosen`
      };
      const positive: RunCell = {
        name: 'positive',
        javascript: `import {chosen} from 'cell:owner';
import {returned} from 'cell:peer';
const originals = [chosen, returned];
export const result = originals.every(file => file instanceof File)
  && JSON.stringify(await Promise.all(originals.map(async file =>
    Array.from(new Uint8Array(await file.arrayBuffer()))
  ))) === ${JSON.stringify(JSON.stringify([selectedBytes, selectedBytes]))};`
      };
      const ownedRun = runtime.host.run([owned, peer, positive]);
      const original = await runtime.waitFor(
        message =>
          'runId' in message &&
          message.runId === ownedRun &&
          (message.type === 'cell-failed' || readExport(message, 'positive', 'result') !== undefined)
      );
      expect(original).toMatchObject({type: 'cell-finished', name: 'positive'});
      expect(readExport(original, 'positive', 'result')).toBe('true');

      const privateOwner: RunCell = {
        name: 'owner',
        language: 'r',
        source: `chosen <- typerion::file(label = "Private bytes")
if (is.null(chosen)) stop("Choose private bytes before reading.")
stopifnot(identical(as.integer(readBin(chosen$path, "raw", n = chosen$size)), c(0L, 255L, 13L)))
#' @export
path <- chosen$path`
      };
      const pathPeer: RunCell = {
        name: 'pathpeer',
        language: 'r',
        source: `path <- cell.owner::path
#' @export
checksum <- sum(as.integer(readBin(path, "raw", n = file.info(path)$size)))`
      };
      const forger: RunCell = {
        name: 'forger',
        language: 'r',
        source: `exportedPath <- cell.owner::path
#' @export
forged <- structure(exportedPath, class = "typerion_file")`
      };
      const consumer: RunCell = {
        name: 'consumer',
        javascript: `import {forged} from 'cell:forger';
export const originalFile = forged instanceof File;
export const bytes = Array.from(new Uint8Array(await forged.arrayBuffer()));`
      };
      const forgedRun = runtime.host.run([privateOwner, pathPeer, forger, consumer]);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === forgedRun);
      const results = runtime.messages.flatMap(message =>
        'runId' in message && message.runId === forgedRun ? (readCellResult(message) ?? []) : []
      );
      expect(results.find(result => result.name === 'owner')).toMatchObject({
        type: 'cell-finished',
        exports: [{name: 'path'}]
      });
      expect(results.find(result => result.name === 'pathpeer')).toMatchObject({
        type: 'cell-finished',
        exports: [{name: 'checksum', preview: '268'}]
      });
      expect(results.find(result => result.name === 'consumer')).toMatchObject({
        type: expect.stringMatching(/^cell-(failed|skipped)$/)
      });
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test.each(READER_FILE_KINDS)(
    'reader-file: $lane reads a chosen CSV, text and photo the way the language reads files, and Remove gives back no file',
    async ({cell}) => {
      const runtime = startRuntime();
      await runAndWait(runtime, [cell]);
      const empty = runtime.messages.find(message => readCellResult(message)?.name === 'reads');
      if (empty === undefined) {
        throw new Error('The cell gave no result.');
      }
      expect(empty).toMatchObject({type: 'cell-finished'});
      expect(readExport(empty, 'reads', 'read')).toBe('"none none none"');
      const controls = readFileControls(empty);
      const choices = [
        new File(['name,peak\nVega,3\nAltair,5\n'], 'stars.csv', {type: 'text/csv'}),
        new File(['one\ntwo\n'], 'notes.txt', {type: 'text/plain'}),
        await drawPhoto(3, 2)
      ];

      const chosen = runtime.waitFor(
        message => readExport(message, 'reads', 'read') === '"Vega=3;Altair=5 one|two 3x2"'
      );
      for (const [index, control] of controls.entries()) {
        runtime.host.setControl('reads', control.id, {
          key: control.key,
          revision: control.revision + 1,
          files: [choices[index]]
        });
      }
      await chosen;
      const removed = runtime.waitFor(
        message => readExport(message, 'reads', 'read') === '"none one|two 3x2"'
      );
      runtime.host.setControl('reads', controls[0].id, {
        key: controls[0].key,
        revision: controls[0].revision + 2,
        files: []
      });
      await removed;
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test(
    'reader-file: a Python cell that fails with an empty file input waits for a file, then shows its own error once one is chosen',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'waits',
          language: 'python',
          source:
            "import typerion.input as ui\ndata = ui.file(accept=['.csv'], label='Data')\nprint(missing_name)"
        }
      ]);
      const empty = runtime.messages.find(message => readCellResult(message)?.name === 'waits');
      if (empty === undefined) {
        throw new Error('The cell gave no result.');
      }
      expect(empty).toMatchObject({type: 'cell-failed', waitingForFile: 'waits'});
      const [chooser] = readFileControls(empty);

      const boundary = runtime.messages.length;
      const chosen = runtime.waitFor(
        message => runtime.messages.indexOf(message) >= boundary && readCellResult(message)?.name === 'waits'
      );
      runtime.host.setControl('waits', chooser.id, {
        key: chooser.key,
        revision: chooser.revision + 1,
        files: [new File(['name\nVega\n'], 'stars.csv', {type: 'text/csv'})]
      });
      const failed = await chosen;

      expect(failed).toMatchObject({
        type: 'cell-failed',
        error: expect.stringContaining("name 'missing_name' is not defined")
      });
      expect(failed).not.toHaveProperty('waitingForFile');
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test.each(READER_FILE_ORIGINS)(
    'reader-file: $language owns ordered original files and retires unused native paths',
    async ({language, source}) => {
      const runtime = startRuntime();
      const native: RunCell = {name: 'native', language, source};
      const expected = {
        names: ['notes.txt', 'notes.txt', 'notes.txt'],
        sizes: [3, 0, 2],
        checksums: [268, 0, 52],
        uniquePaths: 3,
        genuine: true,
        bytes: [[0, 255, 13], [], [42, 10]]
      };
      const verify: RunCell = {
        name: 'verify',
        javascript: `import {picked, names, sizes, checksums, paths} from 'cell:native';
export const result = JSON.stringify({
  names, sizes, checksums,
  uniquePaths: new Set(paths).size,
  genuine: picked.every(file => file instanceof File),
  bytes: await Promise.all(picked.map(async file => Array.from(new Uint8Array(await file.arrayBuffer()))))
}) === ${JSON.stringify(JSON.stringify(expected))};
export const previousPath = paths[0];`
      };
      const runId = runtime.host.run([native, verify]);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const failed = runtime.messages.find(
        message => message.type === 'cell-failed' && message.name === 'native' && message.runId === runId
      );
      if (failed === undefined) {
        throw new Error('The empty native chooser did not report its body failure.');
      }
      expect(failed).toMatchObject({type: 'cell-failed', waitingForFile: 'native'});
      const chooser = readReaderFileControl(failed);
      expect(chooser.value).toEqual([]);
      runtime.host.setControl('native', chooser.id, {
        key: chooser.key,
        revision: chooser.revision + 1,
        files: [
          new File([new Uint8Array([0, 255, 13])], 'notes.txt', {type: 'text/plain'}),
          new File([], 'notes.txt', {type: 'text/plain'}),
          new File([new Uint8Array([42, 10])], 'notes.txt', {type: 'text/plain'})
        ]
      });
      const verified = await runtime.waitFor(
        message => readExport(message, 'verify', 'result') !== undefined
      );
      expect(readExport(verified, 'verify', 'result')).toBe('true');
      const preview = readExport(verified, 'verify', 'previousPath');
      if (preview === undefined) {
        throw new Error('The native file did not share its actual path.');
      }
      const previousPath: unknown = JSON.parse(preview);
      if (typeof previousPath !== 'string') {
        throw new Error('The native file path was not text.');
      }
      let replacementSource: string;
      let inspectionSource: string;
      if (language === 'python') {
        replacementSource = "answer = 7\n__all__ = ['answer']";
        inspectionSource = `import os
from cell.native import answer
alive = os.path.exists(${JSON.stringify(previousPath)})
__all__ = ['alive']`;
      } else {
        replacementSource = "#' @export\nanswer <- 7";
        inspectionSource = `answer <- cell.native::answer
#' @export
alive <- file.exists(${JSON.stringify(previousPath)})`;
      }
      const retiredRun = runtime.host.run([
        {name: 'native', language, source: replacementSource},
        {name: 'inspection', language, source: inspectionSource}
      ]);
      const inspection = await runtime.waitFor(
        message =>
          message.type === 'cell-finished' && message.runId === retiredRun && message.name === 'inspection'
      );
      expect(readExport(inspection, 'inspection', 'alive')).toBe('false');
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test.each(['explicit drop', 'manifest omission', 'language replacement', 'dependency skip'] as const)(
    'reader-file: R retirement removes owned paths and namespaces at the real drop boundary after %s',
    async retirement => {
      const runtime = startRuntime();
      const prerequisite: RunCell = {name: 'prerequisite', javascript: 'export const value = 1;'};
      const owner: RunCell = {
        name: 'owner',
        language: 'r',
        source: `value <- cell.prerequisite::value
#' @export
chosen <- typerion::file(label = "Owned bytes")
if (is.null(chosen)) stop("Choose owned bytes before reading.")
if (!exists(".readerRetirement", envir = globalenv(), inherits = FALSE)) {
  .readerRetirement <- new.env(parent = emptyenv())
  .readerRetirement$path <- chosen$path
  .readerRetirement$observation <- NULL
  assign(".readerRetirement", .readerRetirement, envir = globalenv())
  .typerion$drop <- local({
    original <- .typerion$drop
    path <- chosen$path
    function(namespace) {
      original(namespace)
      if (identical(namespace, "cell.owner") && is.null(.readerRetirement$observation)) {
        .readerRetirement$observation <- list(
          pathAbsent = !file.exists(path),
          namespaceAbsent = !isNamespaceLoaded(namespace)
        )
      }
    }
  })
}`
      };
      const initialRun = runtime.host.run([prerequisite, owner]);
      const empty = await runtime.waitFor(
        message => message.type === 'cell-failed' && message.runId === initialRun && message.name === 'owner'
      );
      const chooser = readReaderFileControl(empty);
      runtime.host.setControl('owner', chooser.id, {
        key: chooser.key,
        revision: chooser.revision + 1,
        files: [new File([new Uint8Array([7, 0, 255])], 'owned.bin')]
      });
      await runtime.waitFor(message => message.type === 'cell-finished' && message.name === 'owner');
      const proof = await runReaderFileResults(runtime, [
        prerequisite,
        owner,
        {
          name: 'proof',
          language: 'r',
          source: `chosen <- cell.owner::chosen
#' @export
ready <- file.exists(.readerRetirement$path) &&
  isNamespaceLoaded("cell.owner") &&
  identical(as.integer(readBin(chosen$path, "raw", n = chosen$size)), c(7L, 0L, 255L)) &&
  is.null(.readerRetirement$observation)
.typerion$run <- local({
  original <- .typerion$run
  function(code, namespace, ...) {
    if (identical(namespace, "cell.inspection")) {
      .readerRetirement$atInspection <- .readerRetirement$observation
    }
    original(code, namespace, ...)
  }
})`
        }
      ]);
      expect(readReaderFileResult(proof, 'owner')).toMatchObject({type: 'cell-finished'});
      expect(readReaderFileResult(proof, 'proof')).toMatchObject({
        type: 'cell-finished',
        exports: [{name: 'ready', preview: 'true'}]
      });

      const inspection: RunCell = {
        name: 'inspection',
        language: 'r',
        source: `#' @export
pathAbsent <- .readerRetirement$atInspection$pathAbsent
#' @export
namespaceAbsent <- .readerRetirement$atInspection$namespaceAbsent`
      };
      const cells = readRetirementCells(retirement, prerequisite, owner, inspection);
      const heldNames = ['inspection'];
      if (retirement === 'explicit drop') {
        runtime.host.dropCells(['owner']);
      }
      const retiredRun = runtime.host.run(cells, undefined, {heldCells: heldNames});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === retiredRun);
      const results = runtime.messages.flatMap(message =>
        'runId' in message && message.runId === retiredRun ? (readCellResult(message) ?? []) : []
      );
      if (retirement === 'language replacement') {
        expect(readReaderFileResult(results, 'owner')).toMatchObject({
          type: 'cell-finished',
          exports: [{name: 'replacement', preview: 'true'}]
        });
      } else if (retirement === 'dependency skip') {
        expect(readReaderFileResult(results, 'owner')).toMatchObject({
          type: 'cell-skipped',
          blockedBy: 'prerequisite'
        });
      }
      expect(results.some(result => result.name === 'inspection')).toBe(false);
      // Release the existing manifest's inspector without another manifest retirement opportunity.
      // Its delegating run observer snapshots the drop facts before R's namespace pruning.
      runtime.host.startCells(['inspection']);
      const inspected = await runtime.waitFor(
        message =>
          'runId' in message && message.runId === retiredRun && readCellResult(message)?.name === 'inspection'
      );
      expect(readCellResult(inspected)).toMatchObject({
        type: 'cell-finished',
        exports: [
          {name: 'pathAbsent', preview: 'true'},
          {name: 'namespaceAbsent', preview: 'true'}
        ]
      });
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test.each(READER_FILE_ORIGINS)(
    'reader-file: $language stages a genuine single 100 MB file with its first and last bytes intact',
    async ({language, large}) => {
      const runtime = startRuntime();
      const runId = runtime.host.run([{name: 'native', language, source: large}]);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const failed = runtime.messages.find(
        message => message.type === 'cell-failed' && message.runId === runId && message.name === 'native'
      );
      if (failed === undefined) {
        throw new Error('The empty native chooser did not report its body failure.');
      }
      const chooser = readReaderFileControl(failed);
      const zeros = new Blob([new Uint8Array(READER_FILE_LARGE_BLOCK_BYTES)]);
      const first = new Blob([new Uint8Array([7]), new Uint8Array(READER_FILE_LARGE_BLOCK_BYTES - 1)]);
      const last = new Blob([new Uint8Array(READER_FILE_LARGE_BLOCK_BYTES - 1), new Uint8Array([9])]);
      const file = new File(
        [first, ...Array<Blob>(READER_FILE_LARGE_MIDDLE_BLOCKS).fill(zeros), last],
        'large.bin',
        {type: 'application/octet-stream'}
      );
      runtime.host.setControl('native', chooser.id, {
        files: [file],
        key: chooser.key,
        revision: chooser.revision + 1
      });
      const result = await runtime.waitFor(message => readExport(message, 'native', 'answer') !== undefined);
      const preview = readExport(result, 'native', 'answer');
      if (preview === undefined) {
        throw new Error('The native reader did not publish its file observations.');
      }
      expect(JSON.parse(preview)).toEqual([100_000_000, 7, 9]);
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test('reader-file: body acknowledgements retain used bytes while newer and retired choices stay distinct', async () => {
    const runtime = startRuntime();
    const initial: RunCell = {
      name: 'files',
      javascript: `import {button, file} from 'typerion:input';
export const picked = file({label: 'Notes'});
const proceed = button({label: 'Continue'});
export const contents = picked.isEmpty ? 'none' : await picked.get().text();`
    };
    await runAndWait(runtime, [initial]);
    const initialResult = runtime.messages.find(
      message => message.type === 'cell-finished' && message.name === 'files'
    );
    if (initialResult === undefined) {
      throw new Error('The initial chooser did not finish.');
    }
    const chooser = readReaderFileControl(initialResult);
    const before = new File(['before'], 'notes.txt', {type: 'text/plain', lastModified: 1});
    const after = new File(['after!'], 'notes.txt', {type: 'text/plain', lastModified: 1});
    runtime.host.setControl('files', chooser.id, {files: [before], key: chooser.key, revision: 1});
    await runtime.waitFor(message => readExport(message, 'files', 'contents') === '"before"');
    const held: RunCell = {
      name: 'files',
      javascript: `import {button, file} from 'typerion:input';
import {effect} from 'typerion:signal';
export const picked = file({label: 'Notes'});
const proceed = button({label: 'Continue'});
export const contents = await picked.get().text();
console.log('reader-file body held');
const {promise, resolve} = Promise.withResolvers();
effect(() => {
  if (proceed.get() !== 0) {
    resolve();
  }
});
await promise;`
    };
    const heldRun = runtime.host.run([held]);
    await runtime.waitFor(
      message =>
        message.type === 'cell-log' &&
        message.name === 'files' &&
        message.entries.some(entry => entry.text === 'reader-file body held')
    );
    runtime.host.setControl('files', chooser.id, {files: [after], key: chooser.key, revision: 2});
    runtime.host.setControl('files', 1, 1);
    const acknowledged = await runtime.waitFor(
      message => message.type === 'cell-finished' && message.name === 'files' && message.runId === heldRun
    );
    expect(readExport(acknowledged, 'files', 'contents')).toBe('"before"');
    if (acknowledged.type !== 'cell-finished') {
      throw new Error('The held body did not finish.');
    }
    const used = acknowledged.controlState?.find(control => control.kind === 'file')?.value;
    if (typeof used !== 'object' || !('files' in used)) {
      throw new Error('The body did not acknowledge its file bytes.');
    }
    expect(used.revision).toBe(1);
    expect(await used.files[0]?.text()).toBe('before');
    await runtime.waitFor(message => readExport(message, 'files', 'contents') === '"after!"');
    expect(() =>
      runtime.host.setControl('files', chooser.id, {
        files: Array.from({length: 1001}, () => new File([], 'notes.txt', {type: 'text/plain'})),
        key: chooser.key,
        revision: 3
      })
    ).toThrow('Files in one input are limited to 1,000 files.');
    runtime.host.setControl('files', chooser.id, {files: [before], key: chooser.key, revision: 1});
    const barrier = runtime.host.run([held]);
    const current = await runtime.waitFor(
      message => message.type === 'cell-finished' && message.name === 'files' && message.runId === barrier
    );
    expect(readExport(current, 'files', 'contents')).toBe('"after!"');
    const acceptedStart = runtime.messages.length;
    runtime.host.setControl('files', chooser.id, {files: [before], key: chooser.key, revision: 3});
    await runtime.waitFor(
      message =>
        runtime.messages.indexOf(message) >= acceptedStart &&
        readExport(message, 'files', 'contents') === '"before"'
    );
    runtime.host.dropCells(['files']);
    const freshRun = runtime.host.run([initial]);
    const fresh = await runtime.waitFor(
      message => message.type === 'cell-finished' && message.name === 'files' && message.runId === freshRun
    );
    const replacement = readReaderFileControl(fresh);
    expect(replacement.key).not.toBe(chooser.key);
    runtime.host.setControl('files', replacement.id, {files: [before], key: chooser.key, revision: 3});
    const finalRun = runtime.host.run([initial]);
    const final = await runtime.waitFor(
      message => message.type === 'cell-finished' && message.name === 'files' && message.runId === finalRun
    );
    expect(readExport(final, 'files', 'contents')).toBe('"none"');
  });

  test(
    'reader-file: security RF-1 R peers import a fallback and chosen bytes from a retained native namespace',
    async () => {
      const runtime = startRuntime();
      const cells: readonly RunCell[] = [
        {
          name: 'origin',
          language: 'r',
          source: `#' @export
picked <- typerion::file(label = "R notes")
#' @export
fallback <- 7`
        },
        {
          name: 'numeric',
          language: 'r',
          source: `#' @export
answer <- cell.origin::fallback + 1`
        },
        {
          name: 'bytes',
          language: 'r',
          source: `picked <- cell.origin::picked
#' @export
answer <- if (is.null(picked)) {
  "empty"
} else {
  payload <- readBin(picked, "raw", n = picked$size)
  paste0(picked$name, ":", picked$size, ":", sum(as.integer(payload)))
}`
        }
      ];
      const baseline = await runReaderFileResults(runtime, cells);
      expect(readExport(readReaderFileResult(baseline, 'numeric'), 'numeric', 'answer')).toBe('8');
      expect(readExport(readReaderFileResult(baseline, 'bytes'), 'bytes', 'answer')).toBe('"empty"');
      const chooser = readNamedReaderFileControl(readReaderFileResult(baseline, 'origin'), 'R notes');
      runtime.host.setControl('origin', chooser.id, {
        key: chooser.key,
        revision: chooser.revision + 1,
        files: [new File([new Uint8Array([0, 255, 13])], 'r-notes.bin', {type: 'application/octet-stream'})]
      });
      const selected = await runReaderFileResults(runtime, cells);
      expect(
        readReaderFileResult(selected, 'origin').type,
        'The real selected-file origin must finish first.'
      ).toBe('cell-finished');
      expect(selected).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'cell-finished',
            name: 'numeric',
            exports: [{name: 'answer', preview: '8'}]
          }),
          expect.objectContaining({
            type: 'cell-finished',
            name: 'bytes',
            exports: [{name: 'answer', preview: '"r-notes.bin:3:268"'}]
          })
        ])
      );
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test.each(READER_FILE_NATIVE_LANGUAGES)(
    'reader-file: security RF-2 %s insertion keeps new and surviving choices independent',
    async language => {
      const runtime = startRuntime();
      let originalSource: string;
      let insertedSource: string;
      if (language === 'python') {
        const header = `from pathlib import Path
import typerion.input as ui
def describe(chosen):
    if chosen is None:
        return 'empty'
    return f'{chosen.name}:{chosen.size}:{sum(Path(chosen).read_bytes())}'
`;
        originalSource = `${header}a = ui.file()
answer = describe(a)
__all__ = ['a', 'answer']`;
        insertedSource = `${header}b = ui.file()
a = ui.file()
answer = describe(b) + '|' + describe(a)
__all__ = ['a', 'b', 'answer']`;
      } else {
        const header = `describe <- function(chosen) {
  if (is.null(chosen)) return("empty")
  payload <- readBin(chosen, "raw", n = chosen$size)
  paste0(chosen$name, ":", chosen$size, ":", sum(as.integer(payload)))
}
`;
        originalSource = `${header}#' @export
a <- typerion::file()
#' @export
answer <- describe(a)`;
        insertedSource = `${header}#' @export
b <- typerion::file()
#' @export
a <- typerion::file()
#' @export
answer <- paste0(describe(b), "|", describe(a))`;
      }
      const original: RunCell = {name: 'native', language, source: originalSource};
      const baseline = readReaderFileResult(await runReaderFileResults(runtime, [original]), 'native');
      expect(readExport(baseline, 'native', 'answer')).toBe('"empty"');
      const initialA = readNamedReaderFileControl(baseline, 'a');
      const fileA = new File([new Uint8Array([0, 255])], 'notes.bin', {
        type: 'application/octet-stream',
        lastModified: 1
      });
      runtime.host.setControl('native', initialA.id, {
        files: [fileA],
        key: initialA.key,
        revision: initialA.revision + 1
      });
      const selected = readReaderFileResult(await runReaderFileResults(runtime, [original]), 'native');
      expect(readExport(selected, 'native', 'answer')).toBe('"notes.bin:2:255"');
      const selectedA = readNamedReaderFileControl(selected, 'a');
      const inserted: RunCell = {name: 'native', language, source: insertedSource};
      const afterInsertion = readReaderFileResult(await runReaderFileResults(runtime, [inserted]), 'native');
      expect(readExport(afterInsertion, 'native', 'answer')).toBe('"empty|notes.bin:2:255"');
      const newB = readNamedReaderFileControl(afterInsertion, 'b');
      const survivingA = readNamedReaderFileControl(afterInsertion, 'a');
      expect(survivingA.key).toBe(selectedA.key);
      expect(newB.key).not.toBe(survivingA.key);
      expect(newB.value).toEqual([]);
      runtime.host.setControl('native', newB.id, {
        files: [
          new File([new Uint8Array([3, 4])], 'notes.bin', {
            type: 'application/octet-stream',
            lastModified: 1
          })
        ],
        key: newB.key,
        revision: newB.revision + 1
      });
      const both = readReaderFileResult(await runReaderFileResults(runtime, [inserted]), 'native');
      expect(readExport(both, 'native', 'answer')).toBe('"notes.bin:2:7|notes.bin:2:255"');
      const currentA = readNamedReaderFileControl(both, 'a');
      runtime.host.setControl('native', currentA.id, {
        files: [
          new File([new Uint8Array([20, 10])], 'notes.bin', {
            type: 'application/octet-stream',
            lastModified: 1
          })
        ],
        key: currentA.key,
        revision: currentA.revision + 1
      });
      const replacedA = readReaderFileResult(await runReaderFileResults(runtime, [inserted]), 'native');
      expect(readExport(replacedA, 'native', 'answer')).toBe('"notes.bin:2:7|notes.bin:2:30"');
    },
    READER_FILE_NATIVE_TIMEOUT_MS
  );

  test('reader-file: security RF-3 TS reorder keeps published authority recovery and real replacements on their exports', async () => {
    const runtime = startRuntime();
    const original: RunCell = {
      name: 'files',
      javascript: `import {file} from 'typerion:input';
export const a = file();
export const b = file();`
    };
    const reordered: RunCell = {
      name: 'files',
      javascript: `import {file} from 'typerion:input';
export const b = file();
export const a = file();`
    };
    const reader: RunCell = {
      name: 'reader',
      javascript: `import {a, b} from 'cell:files';
export const aText = a.isEmpty ? 'empty' : await a.get().text();
export const bText = b.isEmpty ? 'empty' : await b.get().text();`
    };
    const baseline = await runReaderFileResults(runtime, [original, reader]);
    const baselineReader = readReaderFileResult(baseline, 'reader');
    expect([
      readExport(baselineReader, 'reader', 'aText'),
      readExport(baselineReader, 'reader', 'bText')
    ]).toEqual(['"empty"', '"empty"']);
    const owner = readReaderFileResult(baseline, 'files');
    const initialA = readNamedReaderFileControl(owner, 'a');
    const initialB = readNamedReaderFileControl(owner, 'b');
    runtime.host.setControl('files', initialA.id, {
      files: [new File(['alpha'], 'notes.txt', {type: 'text/plain', lastModified: 1})],
      key: initialA.key,
      revision: initialA.revision + 1
    });
    runtime.host.setControl('files', initialB.id, {
      files: [new File(['bravo'], 'notes.txt', {type: 'text/plain', lastModified: 1})],
      key: initialB.key,
      revision: initialB.revision + 1
    });
    const selected = readReaderFileResult(await runReaderFileResults(runtime, [original, reader]), 'reader');
    expect([readExport(selected, 'reader', 'aText'), readExport(selected, 'reader', 'bText')]).toEqual([
      '"alpha"',
      '"bravo"'
    ]);
    const afterReorder = await runReaderFileResults(runtime, [reordered, reader]);
    const reorderedOwner = readReaderFileResult(afterReorder, 'files');
    const reorderedReader = readReaderFileResult(afterReorder, 'reader');
    expect([
      readExport(reorderedReader, 'reader', 'aText'),
      readExport(reorderedReader, 'reader', 'bText')
    ]).toEqual(['"alpha"', '"bravo"']);
    const publishedB = readNamedReaderFileControl(reorderedOwner, 'b');
    runtime.host.setControl('files', publishedB.id, {
      files: [new File(['cello'], 'notes.txt', {type: 'text/plain', lastModified: 1})],
      key: publishedB.key,
      revision: publishedB.revision + 1
    });
    const afterB = await runReaderFileResults(runtime, [reordered, reader]);
    const readerAfterB = readReaderFileResult(afterB, 'reader');
    expect([
      readExport(readerAfterB, 'reader', 'aText'),
      readExport(readerAfterB, 'reader', 'bText')
    ]).toEqual(['"alpha"', '"cello"']);
    const publishedA = readNamedReaderFileControl(readReaderFileResult(afterB, 'files'), 'a');
    runtime.host.setControl('files', publishedA.id, {
      files: [new File(['aster'], 'notes.txt', {type: 'text/plain', lastModified: 1})],
      key: publishedA.key,
      revision: publishedA.revision + 1
    });
    const afterA = readReaderFileResult(await runReaderFileResults(runtime, [reordered, reader]), 'reader');
    expect([readExport(afterA, 'reader', 'aText'), readExport(afterA, 'reader', 'bText')]).toEqual([
      '"aster"',
      '"cello"'
    ]);
    expect(publishedB.key).toBe(initialB.key);
    expect(readNamedReaderFileControl(reorderedOwner, 'a').key).toBe(initialA.key);
    if (reorderedOwner.type !== 'cell-finished' || reorderedOwner.controlState === undefined) {
      throw new Error('The reordered owner did not publish its real recovery checkpoint.');
    }
    const checkpoint = reorderedOwner.controlState;
    for (const [exportName, key, contents] of [
      ['a', initialA.key, 'alpha'],
      ['b', initialB.key, 'bravo']
    ]) {
      const value = checkpoint.find(snapshot => snapshot.exportName === exportName)?.value;
      if (typeof value !== 'object' || !('files' in value)) {
        throw new Error(`The recovery checkpoint lost the file for ${exportName}.`);
      }
      expect(value.key).toBe(key);
      expect(await value.files[0]?.text()).toBe(contents);
    }
    const restored = startRuntime();
    const recovered = readReaderFileResult(
      await runReaderFileResults(restored, [{...reordered, restoreControls: checkpoint}, reader]),
      'reader'
    );
    expect([readExport(recovered, 'reader', 'aText'), readExport(recovered, 'reader', 'bText')]).toEqual([
      '"alpha"',
      '"bravo"'
    ]);
  });

  test('reader-file: security RF-5 the first reordered body acknowledges the file it actually read', async () => {
    const runtime = startRuntime();
    const original: RunCell = {
      name: 'files',
      javascript: `import {file} from 'typerion:input';
export const a = file();
export const b = file();
export const aRead = a.isEmpty ? 'empty' : await a.get().text();
export const bRead = b.isEmpty ? 'empty' : await b.get().text();`
    };
    const initial = readReaderFileResult(await runReaderFileResults(runtime, [original]), 'files');
    const a = readNamedReaderFileControl(initial, 'a');
    const b = readNamedReaderFileControl(initial, 'b');
    runtime.host.setControl('files', a.id, {
      files: [new File(['alpha'], 'notes.txt', {type: 'text/plain', lastModified: 1})],
      key: a.key,
      revision: a.revision + 1
    });
    runtime.host.setControl('files', b.id, {
      files: [new File(['bravo'], 'notes.txt', {type: 'text/plain', lastModified: 1})],
      key: b.key,
      revision: b.revision + 1
    });
    const selected = readReaderFileResult(await runReaderFileResults(runtime, [original]), 'files');
    expect([readExport(selected, 'files', 'aRead'), readExport(selected, 'files', 'bRead')]).toEqual([
      '"alpha"',
      '"bravo"'
    ]);
    const reordered: RunCell = {
      name: 'files',
      javascript: `import {file} from 'typerion:input';
export const b = file();
export const a = file();
export const aRead = a.isEmpty ? 'empty' : await a.get().text();
export const bRead = b.isEmpty ? 'empty' : await b.get().text();`
    };
    const runId = runtime.host.run([reordered]);
    const first = await runtime.waitFor(
      message => message.type === 'cell-finished' && message.runId === runId && message.name === 'files'
    );
    const preview = readExport(first, 'files', 'aRead');
    if (preview === undefined) {
      throw new Error('The first reordered body did not publish its consumed file text.');
    }
    const consumed: unknown = JSON.parse(preview);
    if (typeof consumed !== 'string') {
      throw new Error('The first reordered body did not read file text.');
    }
    if (first.type !== 'cell-finished' || first.controlState === undefined) {
      throw new Error('The first reordered body did not publish its acknowledgement.');
    }
    const value = first.controlState.find(snapshot => snapshot.exportName === 'a')?.value;
    if (typeof value !== 'object' || !('files' in value) || value.files[0] === undefined) {
      throw new Error('The first reordered acknowledgement lost its actual file.');
    }
    expect(await value.files[0].text()).toBe(consumed);
  });

  test('a cell runs again when a signal it read changes, with the cells that import it', async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'rerun');
    const ranUpTo = runtime.messages.length;

    await runtime.waitFor(
      message =>
        message.type === 'cell-finished' &&
        message.name === 'quadrupled' &&
        message.runId === 0 &&
        runtime.messages.indexOf(message) >= ranUpTo
    );

    const rerun = runtime.messages.slice(ranUpTo).flatMap(message => readCellResult(message) ?? []);
    expect(rerun).toEqual([finished('doubled', {doubled: '10'}), finished('quadrupled', {quadrupled: '20'})]);
  });

  test("an exported signal's preview follows its value after its cell ran, in one batch", async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [...readFixture('signal-previews'), EXPORT_PREVIEW_BARRIER]);

    await runtime.waitFor(message => message.type === 'exports-changed');
    await waitForExportPreviewBarrier(runtime);

    expect(
      runtime.messages.filter(message => message.type === 'exports-changed' && message.name === 'source')
    ).toEqual([
      {
        channel: expect.any(String),
        type: 'exports-changed',
        name: 'source',
        exports: [{name: 'count', preview: 'signal 3'}]
      }
    ]);
  });

  test('an error stays in its cell and the cells that read it', async () => {
    const results = await runFixture(startRuntime(), 'error');

    const [broken, reader, independent] = results;
    expect(broken?.type).toBe('cell-failed');
    expect(broken?.type === 'cell-failed' && broken.error).toMatch(
      /^Error: broken on purpose\n.*cell:broken/
    );
    expect(reader).toEqual({
      channel: expect.any(String),
      type: 'cell-skipped',
      runId: 0,
      name: 'reader',
      blockedBy: 'broken'
    });
    expect(independent).toEqual(finished('independent', {message: '"still runs"'}));
  });

  test(
    'a loop that never ends is stopped, though code built at run time tried to turn the guard off',
    async () => {
      const results = await runFixture(startRuntime(), 'endless-loop');

      expect(results).toEqual([
        finished('disarm', {isGuardKept: 'true'}),
        {...failed('spin'), error: `Error: ${LOOP_STOPPED_MESSAGE}`},
        finished('after', {message: '"runs after the loop"'})
      ]);
    },
    LOOP_TEST_TIMEOUT_MS
  );

  test('a cell that reads and sets one signal stops, and names it', async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'self-loop');

    const stopped = await runtime.waitFor(
      message => message.type === 'cell-failed' && message.name === 'loop'
    );

    expect(stopped.type === 'cell-failed' && stopped.error).toMatch(
      /^This cell sets `count`, which it also reads/
    );
  });

  test('forged messages, huge or for runs and cells the host never started, change nothing', async () => {
    const runtime = startRuntime();
    const results = await runFixture(runtime, 'huge-messages');

    expect(results).toEqual([
      finished('forge', {sent: '1200'}),
      finished('after', {message: '"runs after the forgeries"'})
    ]);
    const forgedTypes = new Set(['cell-log', 'control-changed', 'cell-legend']);
    expect(runtime.messages.filter(message => forgedTypes.has(message.type))).toEqual([]);
  });

  test('drops oversized chart metadata before accepting a real result from the same run', async () => {
    const runtime = startRuntime();
    const runId = runtime.host.run([
      {
        name: 'chart',
        javascript: `
const points = Array.from({length: 300000}, (_, index) => ({series: 0, index}));
window.parent.postMessage({
  channel: 'typerion-runtime',
  event: {
    channel: 'typerion-runtime', type: 'cell-finished', runId: 0, name: 'chart',
    durationMs: 0, exports: [{name: 'forged', preview: 'true'}],
    controls: [{
      kind: 'chartPick', id: 0, label: 'Points', bindingId: 'chart',
      axes: [{kind: 'points', channel: 'points', title: 'Points'}],
      value: [{kind: 'points', points}], rowCount: 300000
    }]
  }
}, '*');
export const real = true;`
      }
    ]);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    const results = runtime.messages.filter(
      message => message.type === 'cell-finished' && message.name === 'chart'
    );
    expect(results).toHaveLength(1);
    expect(readExport(results[0]!, 'chart', 'real')).toBe('true');
  });

  test('forged messages with fields made up each time log a few problems, not one for each', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    disposers.push(() => logged.mockRestore());

    await runFixture(startRuntime(), 'forged-keys');

    const problems = logged.mock.calls.filter(call => String(call[0]).includes("can't read"));
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.length).toBeLessThan(10);
  });

  test('askR answers nothing before R has run a cell, and nothing once the question is let go', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, []);

    expect(await runtime.host.askR('model', {kind: 'hover', name: 'x'})).toBeUndefined();
    expect(
      await runtime.host.askR('model', {kind: 'hover', name: 'x'}, {signal: AbortSignal.abort()})
    ).toBeUndefined();
  });

  test(
    'askR answers about a cell as it last ran, and a rerun replaces what it answers from',
    async () => {
      const runtime = startRuntime();
      const model = {
        name: 'model',
        language: 'r',
        source: 'x <- 42\nf <- function(a, b = 2) a + b\ndf <- data.frame(age = 1:3)'
      } as const;
      await runAndWait(runtime, [model]);

      expect(await runtime.host.askR('model', {kind: 'hover', name: 'x'})).toMatchObject({
        kind: 'hover',
        summary: expect.stringContaining('num 42')
      });
      expect(await runtime.host.askR('model', {kind: 'signature', name: 'f'})).toEqual({
        kind: 'signature',
        parameters: [{name: 'a'}, {name: 'b', default: '2'}]
      });
      expect(await runtime.host.askR('model', {kind: 'complete', token: 'df$a'})).toMatchObject({
        kind: 'complete',
        items: ['df$age']
      });

      await runAndWait(runtime, [{...model, source: 'y <- 1'}]);

      expect(await runtime.host.askR('model', {kind: 'hover', name: 'x'})).toBeUndefined();
      expect(await runtime.host.askR('model', {kind: 'hover', name: 'y'})).toMatchObject({kind: 'hover'});
    },
    R_SESSION_TIMEOUT_MS
  );

  test(
    'askR never loads a package to answer about one of its names',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [{name: 'model', language: 'r', source: 'x <- 1'}]);

      expect(await runtime.host.askR('model', {kind: 'hover', name: 'splines::bs'})).toBeUndefined();

      await runAndWait(runtime, [{name: 'model', language: 'r', source: 'library(splines)'}]);

      expect(await runtime.host.askR('model', {kind: 'hover', name: 'splines::bs'})).toMatchObject({
        kind: 'hover',
        parameters: expect.arrayContaining([{name: 'x'}])
      });
    },
    R_SESSION_TIMEOUT_MS
  );

  test(
    'askR never waits on a run, and a run started under a question is not held up',
    {tags: ['@timing'], timeout: R_SESSION_TIMEOUT_MS},
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [{name: 'model', language: 'r', source: 'x <- 1'}]);
      const slow = runtime.host.run([{name: 'model', language: 'r', source: 'Sys.sleep(3)\nx <- 2'}]);
      await runtime.waitFor(
        message => message.type === 'cell-started' && message.runId === slow && message.name === 'model'
      );

      const askedAt = performance.now();
      expect(await runtime.host.askR('model', {kind: 'hover', name: 'x'})).toBeUndefined();
      expect(performance.now() - askedAt).toBeLessThan(R_QUESTION_BOUND_MS + 500);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === slow);

      const question = runtime.host.askR('model', {kind: 'hover', name: 'x'});
      const startedAt = performance.now();
      await runAndWait(runtime, [{name: 'model', language: 'r', source: 'x <- 3'}]);
      expect(performance.now() - startedAt).toBeLessThan(R_QUESTION_BOUND_MS);
      await question;
    }
  );

  test(
    'a newer question lets the older one go',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [{name: 'model', language: 'r', source: 'x <- 1'}]);

      const older = runtime.host.askR('model', {kind: 'hover', name: 'x'});
      const newer = runtime.host.askR('model', {kind: 'hover', name: 'x'});

      expect(await older).toBeUndefined();
      expect(await newer).toMatchObject({kind: 'hover'});
    },
    R_SESSION_TIMEOUT_MS
  );

  test('a host message the runtime cannot read is told to the host once, by its cause', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    disposers.push(() => logged.mockRestore());
    const runtime = startRuntime();
    await runAndWait(runtime, []);
    const newer = {channel: RUNTIME_CHANNEL, type: 'set-visible', cellName: 'a', isVisible: true, since: 2};

    runtime.frame.contentWindow?.postMessage(newer, SANDBOX_ORIGIN);
    runtime.frame.contentWindow?.postMessage(newer, SANDBOX_ORIGIN);
    await runAndWait(runtime, []);

    const told = runtime.messages.filter(message => message.type === 'uncaught');
    expect(told).toEqual([
      expect.objectContaining({
        cause: 'unreadable-host-message',
        error: "This run couldn't start. Try again. If it still won't start, reload the page."
      })
    ]);
    expect(told[0]?.error).not.toContain('Invalid key');
  });

  test('a flood of messages is cut off at the rate the host reads', async () => {
    const runtime = startRuntime();
    runtime.host.run(readFixture('message-flood'));

    await runtime.waitFor(
      message => message.type === 'uncaught' && message.error.includes('more messages in a second')
    );

    const forged = runtime.messages.filter(
      message => message.type === 'uncaught' && message.error === 'forged'
    );
    expect(forged.length).toBeLessThan(MAX_MESSAGES_PER_SECOND);
  });

  test("the host gets each control a cell makes, named by its author's label or the cell's export", async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'controls');

    const knobs = runtime.messages.find(
      message => message.type === 'cell-finished' && message.name === 'knobs'
    );

    expect(knobs?.type === 'cell-finished' && knobs.controls).toEqual([
      {
        kind: 'slider',
        id: 0,
        label: 'temperature',
        min: 0,
        max: 100,
        step: undefined,
        value: 20,
        defaultValue: 20,
        unit: 'K',
        scale: 'linear',
        isReversed: false
      },
      {
        kind: 'choice',
        id: 1,
        label: 'Mode',
        options: [
          {value: 'a', label: 'a', icon: undefined},
          {value: 'b', label: 'b', icon: undefined}
        ],
        value: 'a'
      },
      {kind: 'play', id: 2, label: 'clock', isPlaying: false}
    ]);
  });

  test("a reader's move runs the cells that read it, and the notebook's next run keeps it", async () => {
    const runtime = startRuntime();
    const cells = readFixture('controls');
    await runFixture(runtime, 'controls');

    runtime.host.setControl('knobs', 0, 42);
    await runtime.waitFor(message => readExport(message, 'reader', 'reading') === '42');
    const nextRunId = runtime.host.run(cells);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === nextRunId);

    const rerun = runtime.messages.filter(message => 'runId' in message && message.runId === nextRunId);
    expect(rerun.map(message => readExport(message, 'reader', 'reading'))).toContain('42');
  });

  test('code that sets a control tells the host, and a forged change no control could hold never reaches it', async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'controls');

    const changed = await runtime.waitFor(message => message.type === 'control-changed');

    expect(changed).toEqual({
      channel: expect.any(String),
      type: 'control-changed',
      name: 'knobs',
      controlId: 1,
      value: 'b'
    });
  });

  test("the host's ticks move a playing clock on, which runs the cells that read it", async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'controls');

    runtime.host.tick(50);
    runtime.host.setControl('knobs', 2, {isPlaying: true});
    runtime.host.tick(50);

    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.05');
  });

  test('a playing clock takes one short step after six hours without frames, then keeps playing', async () => {
    const runtime = startRuntime();
    await runAndWait(runtime, [
      {
        name: 'clock',
        javascript: `import {play} from 'typerion:input';
export const time = play({duration: 600, autoplay: true});`
      },
      {
        name: 'reader',
        javascript: `import {time} from 'cell:clock';
export const seconds = time.get();`
      }
    ]);
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.05');

    // Only the missing frame's delta changes. Module loads and their watchdogs keep real time.
    runtime.host.tick(SIX_HOURS_MS);
    const resumed = await runtime.waitFor(message => {
      const seconds = readExport(message, 'reader', 'seconds');
      return seconds !== undefined && Number(seconds) > 0.05;
    });

    expect(Number(readExport(resumed, 'reader', 'seconds'))).toBe(0.05 + 0.1);
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.2');
  });

  test("a tick never runs a cell off screen, which runs once it's back", async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'controls');
    const ranUpTo = runtime.messages.length;

    runtime.host.setVisible('chart', false);
    runtime.host.setControl('knobs', 2, {isPlaying: true});
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.05');
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.1');
    const hiddenRuns = runtime.messages
      .slice(ranUpTo)
      .filter(message => message.type === 'cell-started' && message.name === 'chart');
    runtime.host.setVisible('chart', true);

    expect(hiddenRuns).toEqual([]);
    await runtime.waitFor(message => readExport(message, 'chart', 'drawnAt') === '0.1');
  });

  test('a cell keeps being off screen when the notebook drops it and brings it back', async () => {
    const runtime = startRuntime();
    const cells = readFixture('controls');
    await runFixture(runtime, 'controls');

    runtime.host.setVisible('knobs', false);
    await runAndWait(runtime, []);
    await runAndWait(runtime, cells);
    runtime.host.setControl('knobs', 2, {isPlaying: true});
    runtime.host.tick(50);
    runtime.host.setVisible('knobs', true);
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.05');

    expect(runtime.messages.some(message => readExport(message, 'reader', 'seconds') === '0.1')).toBe(false);
  });

  test('a clock holds still while its cell is off screen', async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'controls');

    runtime.host.setControl('knobs', 2, {isPlaying: true});
    runtime.host.setVisible('knobs', false);
    runtime.host.tick(50);
    runtime.host.setVisible('knobs', true);
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.05');

    expect(runtime.messages.some(message => readExport(message, 'reader', 'seconds') === '0.1')).toBe(false);
  });

  test('a cell said to be off screen before the runtime is ready starts off screen', async () => {
    const runtime = startRuntime();
    runtime.host.setVisible('knobs', false);
    await runFixture(runtime, 'controls');

    runtime.host.setControl('knobs', 2, {isPlaying: true});
    runtime.host.tick(50);
    runtime.host.setVisible('knobs', true);
    runtime.host.tick(50);
    await runtime.waitFor(message => readExport(message, 'reader', 'seconds') === '0.05');

    expect(runtime.messages.some(message => readExport(message, 'reader', 'seconds') === '0.1')).toBe(false);
  });

  test('a table shows its first page, and the host pages through the whole of it', async () => {
    const runtime = startRuntime();
    const results = await runFixture(runtime, 'tables');

    const planets = results.find(result => result.name === 'planets');
    expect(planets?.type === 'cell-finished' && planets.display).toMatchObject({
      kind: 'table',
      rowCount: 12,
      rows: expect.arrayContaining([['Planet 00', '0']])
    });
    const page = await runtime.host.queryTable('planets', {
      search: '',
      filters: [{column: 'moons', kind: 'range', min: 3}],
      sorting: [{column: 'name', isDescending: true}],
      pageIndex: 1,
      pageSize: 2
    });
    expect(page).toEqual({rows: [['Planet 03', '3']], rowCount: 3, tableId: expect.any(Number)});
    const tooLong = {search: '', filters: [], sorting: [], pageIndex: 0, pageSize: 1000};
    expect(await runtime.host.queryTable('planets', tooLong)).toBeUndefined();
    expect(() => runtime.host.setTableSelection('picker', Array.from({length: 10_001}, String), 1)).toThrow(
      "These picks can't reach the runtime"
    );
    expect(
      await runtime.host.queryTable('reader', {
        search: '',
        filters: [],
        sorting: [],
        pageIndex: 0,
        pageSize: 1
      })
    ).toBeUndefined();
  });

  test('exports a whole table as a record keeps it, and none past the cap or for a cell with no table', async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'tables');
    const query = {
      search: 'planet',
      filters: [{column: 'moons', kind: 'range' as const, min: 3}],
      sorting: [{column: 'name', isDescending: true}],
      pageIndex: 0,
      pageSize: 5
    };

    const json = await runtime.host.exportTable('planets');
    if (json === undefined) {
      throw new Error('The planets table should export.');
    }
    const recorded = await readRecordedTable(await computeTextSha256(json), json);
    expect(queryTableData(recorded, query)).toEqual({
      ...(await runtime.host.queryTable('planets', query)),
      tableId: RECORDED_TABLE_ID
    });
    expect(await runtime.host.exportTable('reader')).toBeUndefined();

    await runAndWait(runtime, [
      {
        name: 'huge',
        javascript: `import {table} from 'typerion:view';
table(Array.from({length: ${HUGE_TABLE_ROWS}}, () => ({text: 'x'.repeat(100)})));`
      }
    ]);
    const huge = runtime.messages.find(
      message => message.type === 'cell-finished' && message.name === 'huge'
    );
    expect(huge?.type === 'cell-finished' && huge.display).toMatchObject({rowCount: HUGE_TABLE_ROWS});
    expect(await runtime.host.exportTable('huge')).toBeUndefined();
  });

  test("opens an export one level at a time from the cell's last run, and says when a path leads nowhere", async () => {
    const runtime = startRuntime();
    expect(await runtime.host.inspectValue('weather', 'forecast', [])).toBeUndefined();
    await runAndWait(runtime, [
      {name: 'weather', javascript: `export const forecast = {city: 'Seattle', hours: [1, 2]};`}
    ]);
    const finished = runtime.messages.find(message => message.type === 'cell-finished');

    expect(finished?.type === 'cell-finished' && finished.exports).toEqual([
      {name: 'forecast', preview: '{city: "Seattle", hours: [1, 2]}', isExpandable: true}
    ]);
    expect(await runtime.host.inspectValue('weather', 'forecast', [1])).toEqual({
      outcome: 'children',
      entries: [
        {label: '0', preview: '1'},
        {label: '1', preview: '2'}
      ],
      totalCount: 2
    });
    expect(
      await runtime.host.inspectValue(
        'weather',
        'forecast',
        Array.from({length: 101}, () => 0)
      )
    ).toBe(undefined);
    expect(await runtime.host.inspectValue('weather', 'missing', [])).toEqual({outcome: 'gone'});
    expect(await runtime.host.inspectValue('elsewhere', 'forecast', [])).toEqual({outcome: 'gone'});

    await runAndWait(runtime, [{name: 'weather', javascript: `export const forecast = {city: 'Oslo'};`}]);
    expect(await runtime.host.inspectValue('weather', 'forecast', [1])).toEqual({outcome: 'gone'});
  });

  test('picks made before the runtime is ready count, and a later pick runs the cells that read it', async () => {
    const runtime = startRuntime();
    runtime.host.setTableSelection('picker', ['Mars', 'Pluto'], 1);
    await runFixture(runtime, 'tables');

    runtime.host.setTableSelection('picker', ['Earth', 'Venus'], 2);

    expect(runtime.messages.find(message => message.type === 'table-selection')).toEqual({
      channel: expect.any(String),
      type: 'table-selection',
      name: 'picker',
      rowIds: ['Mars'],
      droppedCount: 1,
      revision: 1
    });
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'names') ?? [])).toEqual([
      '"Mars"'
    ]);
    await runtime.waitFor(message => readExport(message, 'reader', 'names') === '"Venus, Earth"');
  });

  test.each(['rows', 'match'])(
    'keeps the newest pre-ready %s picks across stale and equal cross-form revisions',
    async kind => {
      const runtime = startRuntime();
      if (kind === 'rows') {
        runtime.host.setTableSelection('picker', ['Venus'], 10);
        runtime.host.setTableMatch('picker', {search: 'Earth', filters: [], exceptRowIds: []}, 9);
        runtime.host.setTableMatch('picker', {search: 'Earth', filters: [], exceptRowIds: []}, 10);
      } else {
        runtime.host.setTableMatch('picker', {search: 'Venus', filters: [], exceptRowIds: []}, 10);
        runtime.host.setTableSelection('picker', ['Earth'], 9);
        runtime.host.setTableSelection('picker', ['Earth'], 10);
      }

      await runFixture(runtime, 'tables');

      expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'names') ?? [])).toEqual([
        '"Venus"'
      ]);
    }
  );

  test.each(['includeRowIds', 'exceptRowIds'])(
    'rejects flooding %s before copying any row identity',
    field => {
      const runtime = startRuntime();
      const rowIds = Array.from({length: 10_001}, String);
      Object.defineProperty(rowIds, 0, {
        get: () => {
          throw new Error('An identity was copied before the cap.');
        }
      });
      const match = {search: '', filters: [], exceptRowIds: [], [field]: rowIds};

      expect(() => runtime.host.setTableMatch('picker', match, 1)).toThrow(
        "These picks can't reach the runtime"
      );
      expect(() => runtime.host.setTableSelection('picker', rowIds, 1)).toThrow(
        "These picks can't reach the runtime"
      );
    }
  );

  test('a match picks every row its filter keeps but those it names, past the cap of row identities, and pages answer which', async () => {
    const runtime = startRuntime();
    const evens = {search: '', filters: [{column: 'parity', kind: 'text', contains: 'even'}] as const};
    const included = ['1', '2', 'missing'];
    runtime.host.setTableMatch(
      'numbers',
      {...evens, filters: [...evens.filters], includeRowIds: included, exceptRowIds: ['0', '2']},
      1
    );
    included[0] = '3';
    await runFixture(runtime, 'table-match');

    expect(runtime.messages.flatMap(message => readExport(message, 'count', 'count') ?? [])).toEqual([
      '9999'
    ]);
    expect(runtime.messages.find(message => message.type === 'table-match')).toMatchObject({
      name: 'numbers',
      match: {...evens, includeRowIds: ['1', '2'], exceptRowIds: ['0', '2']},
      droppedCount: 1,
      revision: 1
    });
    const page = await runtime.host.queryTable('numbers', {
      search: '',
      filters: [],
      sorting: [],
      pageIndex: 0,
      pageSize: 5,
      withPicks: true
    });
    expect(page).toMatchObject({
      pagePicked: [false, true, false, false, true],
      pickedCount: {kept: 9999, total: 9999}
    });
    expect(() =>
      runtime.host.setTableMatch(
        'numbers',
        {search: '', filters: [], exceptRowIds: Array.from({length: 10_001}, String)},
        2
      )
    ).toThrow("These picks can't reach the runtime");
    expect(() =>
      runtime.host.setTableMatch('single', {search: '', filters: [], exceptRowIds: []}, 2)
    ).toThrow("cell:single's table takes one pick");
    runtime.host.setTableSelection('numbers', ['1'], 3);
    await runtime.waitFor(message => readExport(message, 'count', 'count') === '1');
  });

  test("a cell's log reaches the host in batches, before the cell finishes, keeping its newest lines", async () => {
    const runtime = startRuntime();
    const results = await runFixture(runtime, 'logs');
    const later = await runtime.waitFor(
      message => message.type === 'cell-log' && message.entries.some(entry => entry.level === 'debug')
    );

    const finishedAt = runtime.messages.findIndex(
      message => readExport(message, 'chatty', 'isDone') === 'true'
    );
    const batches = runtime.messages
      .slice(0, finishedAt)
      .flatMap(message => (message.type === 'cell-log' ? [message] : []));
    const lines = batches.flatMap(batch => batch.entries.map(entry => entry.text));
    expect(batches.every(batch => batch.name === 'chatty')).toBe(true);
    expect(lines.at(-1)).toBe('line 99999');
    expect(lines.length + batches.reduce((total, batch) => total + batch.omitted, 0)).toBe(100_000);
    expect(later.type === 'cell-log' && later.entries).toEqual([{level: 'debug', text: 'after it finished'}]);
    expect(results.find(result => result.name === 'quiet')).toEqual(finished('quiet', {said: '"to itself"'}));
  });

  test('only a real top-level declaration of `console` keeps the runtime’s from a cell', async () => {
    const runtime = startRuntime();
    await runFixture(runtime, 'logs');

    const quoted = runtime.messages.find(message => message.type === 'cell-log' && message.name === 'quoted');

    expect(quoted?.type === 'cell-log' && quoted.entries).toEqual([
      {level: 'info', text: 'still the cell’s own'}
    ]);
  });

  test("a cell whose result the host couldn't read fails, and says why", async () => {
    const [result, pick] = await runFixture(startRuntime(), 'unshowable');

    expect(pick?.type === 'cell-failed' && pick.error).toMatch(
      /^Error: This cell's controls\.0 holds a value its control can't/
    );
    expect(result?.type === 'cell-failed' && result.error).toMatch(
      /^Error: This cell's controls\.0\.value holds/
    );
  });

  test(
    'chart-table queries keep original points and only chart picks re-run their R consumer',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'chart',
          javascript: `import {chart} from 'typerion:view';
export const picked = chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{x: 1, y: 2}, {x: 2, y: 4}, {x: 3, y: 8}]},
  mark: 'point',
  encoding: {x: {field: 'x', type: 'quantitative'}, y: {field: 'y', type: 'quantitative'}}
}, {pick: 'points', label: 'Samples'});`
        },
        {
          name: 'consumer',
          language: 'r',
          source: `#' @export
total <- sum(cell.chart::picked$rows$x)`
        }
      ]);
      const chart = runtime.messages.find(
        message => message.type === 'cell-finished' && message.name === 'chart'
      );
      if (
        chart?.type !== 'cell-finished' ||
        chart.display?.kind !== 'vega-lite' ||
        chart.display.data === undefined
      ) {
        throw new Error('The chart did not publish its table backing.');
      }
      const control = chart.controls.find(candidate => candidate.kind === 'chartPick');
      if (control?.kind !== 'chartPick') {
        throw new Error('The chart did not publish its pick control.');
      }
      expect(runtime.messages.flatMap(message => readExport(message, 'consumer', 'total') ?? [])).toEqual([
        '0'
      ]);

      const projection = {
        tableId: chart.display.data.tableId,
        controlId: control.id,
        bindingId: control.bindingId
      };
      const query: TableQuery = {
        search: '',
        filters: [],
        sorting: [{column: 'x', isDescending: true}],
        pageIndex: 0,
        pageSize: 1,
        withPicks: true,
        pointProjection: projection
      };
      expect(await runtime.host.queryTable('chart', query)).toMatchObject({
        rows: [['3', '8']],
        rowCount: 3,
        pagePoints: [{series: 0, index: 2}],
        rowPoints: [
          {series: 0, index: 2},
          {series: 0, index: 1},
          {series: 0, index: 0}
        ],
        pagePicked: [false],
        pickedCount: {kept: 0, total: 0}
      });
      const invalidScopes = [
        {...projection, tableId: projection.tableId + 1},
        {...projection, controlId: projection.controlId + 1},
        {...projection, bindingId: 'retired-chart'},
        {...projection, only: [{series: 1, index: 0}]},
        {...projection, only: [{series: 0, index: 3}]}
      ];
      for (const pointProjection of invalidScopes) {
        expect(await runtime.host.queryTable('chart', {...query, pointProjection})).toBeUndefined();
      }

      runtime.host.setControl('chart', control.id, {
        bindingId: control.bindingId,
        pick: [
          {
            kind: 'points',
            points: [
              {series: 0, index: 0},
              {series: 0, index: 2}
            ]
          }
        ]
      });
      await runtime.waitFor(message => readExport(message, 'consumer', 'total') === '4');

      const restricted = {
        ...query,
        pointProjection: {
          ...projection,
          only: [
            {series: 0, index: 0},
            {series: 0, index: 2}
          ]
        }
      };
      expect(await runtime.host.queryTable('chart', {...restricted, pageIndex: 1})).toMatchObject({
        rows: [['1', '2']],
        rowCount: 2,
        pagePoints: [{series: 0, index: 0}],
        rowPoints: [
          {series: 0, index: 2},
          {series: 0, index: 0}
        ],
        pagePicked: [true],
        pickedCount: {kept: 2, total: 2}
      });

      expect(runtime.messages.flatMap(message => readExport(message, 'consumer', 'total') ?? [])).toEqual([
        '0',
        '4'
      ]);
    },
    CHART_PICK_NATIVE_TIMEOUT_MS
  );

  test.each(['display', 'saved pick'] as const)(
    'oversized chart metadata fails explicitly and retains usable file controls: %s',
    async source => {
      const runtime = startRuntime();
      const category = 'a'.repeat(2_200_000);
      const savedPick = [
        {
          kind: 'chartPick' as const,
          id: 1,
          label: 'Category',
          exportName: undefined,
          value: {bindingId: 'saved', pick: [{kind: 'categories' as const, categories: [category]}]}
        }
      ];
      const restores = {display: [], 'saved pick': savedPick};
      await runAndWait(runtime, [
        {
          name: 'chart',
          restoreControls: restores[source],
          javascript: `import {file} from 'typerion:input';
import {chart} from 'typerion:view';
export const upload = file({label: 'Notes'});
export const picked = chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  data: {values: [{category: 'a'.repeat(2200000), value: 1}]},
  mark: 'bar',
  encoding: {x: {field: 'category', type: 'nominal'}, y: {field: 'value', type: 'quantitative'}}
}, {pick: 'x', label: 'Category'});`
        }
      ]);
      const result = runtime.messages.find(
        message => message.type === 'cell-failed' && message.name === 'chart'
      );
      expect(result).toMatchObject({
        type: 'cell-failed',
        error: expect.stringContaining('chart-pick metadata exceeds 4 MiB'),
        controls: expect.arrayContaining([expect.objectContaining({kind: 'file', label: 'Notes'})])
      });
      if (source === 'saved pick' && result?.type === 'cell-failed') {
        expect(result.controls?.some(control => control.kind === 'chartPick')).toBe(false);
        expect(result.controlState?.some(control => control.kind === 'chartPick')).toBe(false);
      }
    }
  );

  test('a view draws in the theme the page opened with, and again in the one it switches to', async () => {
    const runtime = startRuntime(SANDBOX_ORIGIN, 'dark');
    await addViewFrame('sketch', 'dark');
    const [first] = await runFixture(runtime, 'view-canvas');
    const ranUpTo = runtime.messages.length;

    runtime.host.setTheme('light');
    const second = await runtime.waitFor(
      message => message.type === 'cell-finished' && runtime.messages.indexOf(message) >= ranUpTo
    );

    expect(first).toEqual(finished('sketch', {drawn: JSON.stringify(DRAWN.dark)}));
    expect(readExport(second, 'sketch', 'drawn')).toBe(JSON.stringify(DRAWN.light));
    expect(runtime.messages.find(message => message.type === 'cell-legend')).toEqual({
      channel: expect.any(String),
      type: 'cell-legend',
      name: 'sketch',
      entries: [{ink: 'blue', label: 'the water'}]
    });
  });

  test(
    'a view cell whose frame never comes fails, and says why',
    async () => {
      const [result] = await runFixture(startRuntime(), 'view-canvas');

      expect(result?.type === 'cell-failed' && result.error).toMatch(
        /The view for cell:sketch isn't on the page/
      );
    },
    MISSING_VIEW_TEST_TIMEOUT_MS
  );

  test('a theme switched while a view’s frame loads reaches that view', async () => {
    const runtime = startRuntime();
    const runId = runtime.host.run(readFixture('view-canvas'));
    await runtime.waitFor(message => message.type === 'cell-started');
    runtime.host.setTheme('dark');
    await addViewFrame('sketch', 'light');

    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);

    expect(runtime.messages.flatMap(message => readExport(message, 'sketch', 'drawn') ?? [])).toEqual([
      JSON.stringify(DRAWN.dark)
    ]);
  });

  test("a view millions of pixels tall is held to the frame's cap, and no other frame sizes it", async () => {
    const runtime = startRuntime();
    const frame = await addViewFrame('tall', 'light');
    const heights: number[] = [];
    disposers.push(listenForFrameHeight(frame, SANDBOX_ORIGIN, height => heights.push(height)));

    await runFixture(runtime, 'tall-view');
    await vi.waitFor(() => expect(heights.length).toBeGreaterThan(0));

    expect(new Set(heights)).toEqual(new Set([MAX_FRAME_HEIGHT]));
  });

  test('a view sized by its frame is held to the screen, not grown forever', async () => {
    const runtime = startRuntime();
    const frame = await addViewFrame('screen', 'light');
    const heights: number[] = [];
    disposers.push(
      listenForFrameHeight(frame, SANDBOX_ORIGIN, height => {
        heights.push(height);
        frame.style.height = `${height}px`;
      })
    );

    await runFixture(runtime, 'screen-view');
    await vi.waitFor(() => expect(heights.at(-1)).toBe(window.innerHeight));
    await waitForPaintFrames(FRAME_SETTLE_FRAMES);

    expect(Math.max(...heights)).toBe(window.innerHeight);
  });

  test('a view frame paints in the theme its URL names before any shell is written', async () => {
    const runtime = startRuntime();
    await addViewFrame('unwritten', 'dark');
    const frameName = computeViewFrameName('unwritten');
    const javascript = `export const scheme = window.parent[${JSON.stringify(frameName)}].document.documentElement.style.colorScheme;`;

    await runAndWait(runtime, [{name: 'probe', javascript}]);

    expect(runtime.messages.flatMap(message => readExport(message, 'probe', 'scheme') ?? [])).toEqual([
      '"dark"'
    ]);
  });

  test('the sandbox answers a path with a malformed escape with not found', async () => {
    const runtime = startRuntime();
    const javascript = "export const status = (await fetch('/%E0%A4%A')).status;";

    await runAndWait(runtime, [{name: 'probe', javascript}]);

    expect(runtime.messages.flatMap(message => readExport(message, 'probe', 'status') ?? [])).toEqual([
      '404'
    ]);
  });

  test("the sandbox serves the chart font's faces from the design system's files", async () => {
    const runtime = startRuntime();
    const javascript = `const loaded = await Promise.all(${JSON.stringify(CHART_FONT_FACES)}.map(async face => {
  const response = await fetch(face.path);
  const font = new FontFace(${JSON.stringify(CHART_FONT_FAMILY)}, await response.arrayBuffer(), {weight: face.weight});
  await font.load();
  return face.weight + ' ' + font.status;
}));
export const faces = loaded.join(', ');`;

    await runAndWait(runtime, [{name: 'font', javascript}]);

    expect(runtime.messages.flatMap(message => readExport(message, 'font', 'faces') ?? [])).toEqual([
      '"400 loaded, 600 loaded"'
    ]);
  });

  test('cells import npm packages at their pinned versions from esm.sh, live', async () => {
    const results = await runFixture(startRuntime(), 'npm-packages');

    expect(results).toEqual([
      finished('classes', {classes: '"card active"'}),
      finished('greeting', {greeting: '"card active ready"'}),
      {
        ...(finished('badge', {}) as object),
        exports: [{name: 'badge', preview: expect.any(String), isExpandable: true}]
      }
    ]);
  });

  test('a package that fails to load fails its cell by name, and the cells that read it skip, live on esm.sh', async () => {
    const runtime = startRuntime();
    const runId = runtime.host.run(
      readFixture('npm-packages'),
      new Map([...readFixturePackages('npm-packages'), ['clsx', MISSING_PACKAGE_URL]])
    );
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);

    expect(
      runtime.messages.find(message => message.type === 'cell-failed' && message.name === 'classes')
    ).toMatchObject({type: 'cell-failed', name: 'classes', cause: 'package-load'});
    expect(runtime.messages).toContainEqual(
      expect.objectContaining({type: 'cell-skipped', name: 'greeting', blockedBy: 'classes'})
    );
  });

  test('refuses a package module off esm.sh, which the runtime page would never load, or past the cap', () => {
    const runtime = startRuntime();

    expect(() =>
      runtime.host.run(readFixture('npm-packages'), new Map([['clsx', 'https://cdn.example/clsx.js']]))
    ).toThrow("A package's module URL is on https://esm.sh");
    const tooMany = new Map(
      Array.from({length: 1001}, (_, index) => [`package-${index}`, `https://esm.sh/package-${index}@1.0.0`])
    );
    expect(() => runtime.host.run(readFixture('npm-packages'), tooMany)).toThrow(
      'A run names at most 1000 package modules.'
    );
  });

  test("a cell can't reach the host page's document or storage", async () => {
    localStorage.setItem(HOST_SECRET_KEY, 'host');
    document.cookie = `${HOST_SECRET_KEY}=host`;
    disposers.push(() => {
      localStorage.removeItem(HOST_SECRET_KEY);
      document.cookie = `${HOST_SECRET_KEY}=; max-age=0`;
    });

    const results = await runFixture(startRuntime(), 'reach-host');

    expect(results).toEqual([
      finished('reach', {
        cookies: '""',
        parentTitle: '"SecurityError"',
        storedSecret: '"null"',
        topTitle: '"SecurityError"'
      })
    ]);
  });
});

describe('native Python table', () => {
  const query = {search: '', filters: [], sorting: [], pageIndex: 0, pageSize: 10};

  test(
    'draws without selection and returns native None',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'drawn',
          language: 'python',
          source: `from typerion.view import table
result = table([{'name': 'Earth', 'moons': 1}])
assert result is None
answer = 'none'
__all__ = ['answer']`
        }
      ]);

      const result = runtime.messages.find(message => readExport(message, 'drawn', 'answer') === '"none"');
      expect(result).toMatchObject({
        type: 'cell-finished',
        display: {kind: 'table', rows: [['Earth', '1']], rowCount: 1}
      });
      if (result?.type !== 'cell-finished') {
        throw new Error('The native table did not finish.');
      }
      expect(result.display).not.toHaveProperty('selection');
      expect(await runtime.host.queryTable('drawn', query)).toMatchObject({
        rows: [['Earth', '1']],
        rowCount: 1
      });
    },
    PYTHON_TABLE_TIMEOUT_MS
  );

  test(
    'returns original many rows in table order, resolves matches, and prunes changed data by key',
    async () => {
      const runtime = startRuntime();
      const rows = [
        {id: 'a', name: 'first', group: 'even', amount: 10},
        {id: 'b', name: 'second', group: 'odd', amount: 20},
        {id: 'c', name: 'third', group: 'even', amount: 30}
      ];
      const picker = (data: typeof rows): RunCell => ({
        name: 'many',
        language: 'python',
        source: `import json
from typerion.view import table
rows = ${JSON.stringify(data)}
picked = table(rows, select='many', key='id')
assert type(picked) is list
assert all(any(selected is row for row in rows) for selected in picked)
assert all(type(row['amount']) is int for row in picked)
answer = json.dumps([row['id'] for row in picked], separators=(',', ':'))
__all__ = ['answer']`
      });
      await runAndWait(runtime, [picker(rows)]);
      expect(runtime.messages.some(message => readExport(message, 'many', 'answer') === '"[]"')).toBe(true);
      const page = await runtime.host.queryTable('many', {
        ...query,
        withRowIds: {key: 'id'},
        withPicks: true
      });
      expect(page).toMatchObject({pagePicked: [false, false, false], pickedCount: {kept: 0, total: 0}});
      const rowIds = page?.pageRowIds;
      if (rowIds === undefined || rowIds.length !== rows.length) {
        throw new Error('The native table did not publish its row identities.');
      }

      runtime.host.setTableSelection('many', [rowIds[2]!, rowIds[0]!], 1);
      await runtime.waitFor(
        message => readExport(message, 'many', 'answer') === JSON.stringify(JSON.stringify(['a', 'c']))
      );
      expect(await runtime.host.queryTable('many', {...query, withPicks: true})).toMatchObject({
        pagePicked: [true, false, true],
        pickedCount: {kept: 2, total: 2}
      });

      runtime.host.setTableMatch(
        'many',
        {
          search: '',
          filters: [{column: 'group', kind: 'text', contains: 'even'}],
          includeRowIds: [rowIds[1]!, rowIds[2]!],
          exceptRowIds: [rowIds[2]!]
        },
        2
      );
      await runtime.waitFor(
        message => readExport(message, 'many', 'answer') === JSON.stringify(JSON.stringify(['a', 'b']))
      );
      expect(await runtime.host.queryTable('many', {...query, withPicks: true})).toMatchObject({
        pagePicked: [true, true, false],
        pickedCount: {kept: 2, total: 2}
      });

      const changed = [{...rows[0]!, name: 'updated', amount: 11}, rows[2]!];
      const since = runtime.messages.length;
      await runAndWait(runtime, [picker(changed)]);
      expect(
        runtime.messages
          .slice(since)
          .some(message => readExport(message, 'many', 'answer') === JSON.stringify(JSON.stringify(['a'])))
      ).toBe(true);
      expect(await runtime.host.queryTable('many', {...query, withPicks: true})).toMatchObject({
        rows: [
          ['a', 'updated', 'even', '11'],
          ['c', 'third', 'even', '30']
        ],
        pagePicked: [true, false],
        pickedCount: {kept: 1, total: 1}
      });
    },
    PYTHON_TABLE_TIMEOUT_MS
  );

  test(
    'returns native None then the original dict for one whole-row pick',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'one',
          language: 'python',
          source: `import json
from typerion.view import table
rows = [{'name': 'Earth', 'moons': 1}, {'name': 'Mars', 'moons': 2}]
picked = table(rows, select='one')
if picked is not None:
    assert type(picked) is dict
    assert picked is rows[1]
    assert type(picked['moons']) is int
answer = json.dumps(picked, separators=(',', ':'))
__all__ = ['answer']`
        }
      ]);
      expect(runtime.messages.some(message => readExport(message, 'one', 'answer') === '"null"')).toBe(true);
      const page = await runtime.host.queryTable('one', {...query, withRowIds: {}});
      const rowId = page?.pageRowIds?.[1];
      if (rowId === undefined) {
        throw new Error('The native table did not publish its whole-row identity.');
      }

      runtime.host.setTableSelection('one', [rowId], 1);
      await runtime.waitFor(
        message =>
          readExport(message, 'one', 'answer') === JSON.stringify(JSON.stringify({name: 'Mars', moons: 2}))
      );
      expect(await runtime.host.queryTable('one', {...query, withPicks: true})).toMatchObject({
        pagePicked: [false, true],
        pickedCount: {kept: 1, total: 1}
      });
    },
    PYTHON_TABLE_TIMEOUT_MS
  );

  test(
    'refuses invalid native modes and missing, duplicate, or absent key identities',
    async () => {
      const runtime = startRuntime();
      const cases = [
        {name: 'mode', call: "table([{'id': 'a'}], select='invalid')"},
        {name: 'column', call: "table([{'id': 'a'}], select='many', key='missing')"},
        {
          name: 'duplicate',
          call: "table([{'id': 'a'}, {'id': 'a'}], select='many', key='id')"
        },
        {
          name: 'absent',
          call: "table([{'id': 'a'}, {'id': None}], select='many', key='id')"
        }
      ];
      await runAndWait(runtime, [
        {
          name: 'valid',
          language: 'python',
          source: "from typerion.view import table\ntable([{'id': 'a'}], select='many', key='id')"
        },
        ...cases.map(({name, call}) => ({
          name,
          language: 'python' as const,
          source: `from typerion.view import table\n${call}`
        }))
      ]);
      expect(
        runtime.messages.find(message => message.type === 'cell-finished' && message.name === 'valid')
      ).toMatchObject({
        type: 'cell-finished',
        display: {kind: 'table', selection: {mode: 'many', key: 'id'}}
      });

      for (const {name} of cases) {
        const result = runtime.messages.find(
          message => message.type === 'cell-failed' && message.name === name
        );
        expect(result).toMatchObject({type: 'cell-failed', name});
      }
    },
    PYTHON_TABLE_TIMEOUT_MS
  );

  test(
    'keeps real pandas and Polars frame kinds, schemas, and native row shapes after picks',
    async () => {
      const runtime = startRuntime();
      const cells: RunCell[] = [
        {
          name: 'pandas',
          language: 'python',
          source: `import json
import pandas as pd
from typerion.view import table
data = pd.DataFrame({'id': ['a', 'b', 'c'], 'amount': [10, 20, 30]}, index=[7, 9, 11])
picked = table(data, select='many', key='id')
assert isinstance(picked, pd.DataFrame)
assert picked.dtypes.equals(data.dtypes)
assert list(picked.columns) == list(data.columns)
assert picked.index.tolist() == ([7, 11] if len(picked) else [])
assert picked.equals(data.iloc[[0, 2]] if len(picked) else data.iloc[0:0])
answer = json.dumps(picked.to_dict(orient='records'), separators=(',', ':'))
__all__ = ['answer']`
        },
        {
          name: 'polars',
          language: 'python',
          source: `import json
import polars as pl
from typerion.view import table
data = pl.DataFrame({'id': ['a', 'b', 'c'], 'amount': [10, 20, 30]})
picked = table(data, select='many', key='id')
assert isinstance(picked, pl.DataFrame)
assert picked.schema == data.schema
assert picked.equals(data.filter(pl.col('id').is_in(['a', 'c'])) if len(picked) else data.head(0))
answer = json.dumps(picked.to_dicts(), separators=(',', ':'))
__all__ = ['answer']`
        }
      ];
      await runAndWait(runtime, cells);

      for (const {name} of cells) {
        expect(runtime.messages.some(message => readExport(message, name, 'answer') === '"[]"')).toBe(true);
        const page = await runtime.host.queryTable(name, {...query, withRowIds: {key: 'id'}});
        const rowIds = page?.pageRowIds;
        if (rowIds === undefined || rowIds.length !== 3) {
          throw new Error(`The ${name} table did not publish its native frame's row identities.`);
        }
        runtime.host.setTableSelection(name, [rowIds[2]!, rowIds[0]!], 1);
        await runtime.waitFor(
          message =>
            readExport(message, name, 'answer') ===
            JSON.stringify(
              JSON.stringify([
                {id: 'a', amount: 10},
                {id: 'c', amount: 30}
              ])
            )
        );
        const rows = [
          ['a', '10'],
          ['b', '20'],
          ['c', '30']
        ];
        // The pandas frame's index is not the default range, so its labels lead.
        const labels = name === 'pandas' ? ['7', '9', '11'] : undefined;
        expect(await runtime.host.queryTable(name, {...query, withPicks: true})).toMatchObject({
          rows: labels === undefined ? rows : rows.map((row, position) => [labels[position], ...row]),
          pagePicked: [true, false, true]
        });
      }
    },
    PYTHON_TABLE_TIMEOUT_MS
  );

  test(
    'keeps the PoC face after caught table errors and refuses another table or chart',
    async () => {
      const runtime = startRuntime();
      const rejectedCalls = [
        {name: 'caught_mode', call: "table([{'id': 'a'}], select='all')"},
        {name: 'caught_key', call: "table([{'id': 'a'}], select='many', key='missing')"}
      ];
      await runAndWait(runtime, [
        ...rejectedCalls.map(({name, call}): RunCell => ({
          name,
          language: 'python',
          source: `from matplotlib.figure import Figure
from typerion.view import chart
from typerion.view import table
try:
    ${call}
except ValueError:
    pass
second_refused = False
chart_refused = False
try:
    table([{'id': 'b'}])
except RuntimeError:
    second_refused = True
try:
    chart(Figure())
except RuntimeError:
    chart_refused = True
assert second_refused and chart_refused
answer = 'retained'
__all__ = ['answer']`
        })),
        {
          name: 'chart_first',
          language: 'python',
          source: `from matplotlib.figure import Figure
from typerion.view import chart
from typerion.view import table
figure = Figure()
figure.subplots().plot([0, 1], [0, 1])
chart(figure)
refused = False
try:
    table([{'id': 'a'}])
except RuntimeError:
    refused = True
assert refused
answer = 'chart'
__all__ = ['answer']`
        }
      ]);
      for (const {name} of rejectedCalls) {
        const result = runtime.messages.find(message => readExport(message, name, 'answer') === '"retained"');
        expect(result).toMatchObject({type: 'cell-finished', display: {kind: 'table', rows: [['a']]}});
        if (result?.type !== 'cell-finished') {
          throw new Error('Expected the caught-validation cell to finish with its first table.');
        }
        expect(result.display).not.toHaveProperty('selection');
      }
      expect(
        runtime.messages.find(message => readExport(message, 'chart_first', 'answer') === '"chart"')
      ).toMatchObject({type: 'cell-finished', display: {kind: 'svg'}});
    },
    PYTHON_TABLE_TIMEOUT_MS
  );

  test(
    'publishes a terminal stopped failure even when the admitted table picks moved',
    async () => {
      const runtime = startRuntime();
      const source = "from typerion.view import table\ntable([{'id': 'a'}], select='many', key='id')";
      await runAndWait(runtime, [{name: 'picker', language: 'python', source}]);
      const runId = runtime.host.run([
        {name: 'picker', language: 'python', source: `${source}\nwhile True:\n    pass`}
      ]);
      await runtime.waitFor(
        message => message.type === 'cell-started' && message.name === 'picker' && message.runId === runId
      );
      runtime.host.setTableSelection('picker', ['a'], 1);
      runtime.host.stopCell('picker');
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      expect(
        runtime.messages.find(
          message => message.type === 'cell-failed' && message.name === 'picker' && message.runId === runId
        )
      ).toMatchObject({type: 'cell-failed'});
    },
    PYTHON_TABLE_TIMEOUT_MS
  );

  test(
    'retires native table queries when changed packages leave its next body waiting on a dependency',
    async () => {
      const runtime = startRuntime();
      const source =
        "from cell.gate import token\nfrom typerion.view import table\ntable([{'id': 'a'}], select='many', key='id')";
      await runAndWait(runtime, [
        {name: 'gate', javascript: 'export const token = 1;'},
        {name: 'picker', language: 'python', source}
      ]);
      expect(await runtime.host.queryTable('picker', query)).toMatchObject({rows: [['a']]});
      const runId = runtime.host.run([
        {name: 'gate', javascript: 'export const token = await new Promise(() => {});'},
        {
          name: 'picker',
          language: 'python',
          source,
          packages: {
            wheels: [
              {
                name: 'dacite',
                version: '1.9.2',
                sha256: '053f7c3f5128ca2e9aceb66892b1a3c8936d02c686e707bee96e19deef4bc4a0',
                url: 'https://files.pythonhosted.org/packages/94/35/386550fd60316d1e37eccdda609b074113298f23cef5bddb2049823fe666/dacite-1.9.2-py3-none-any.whl'
              }
            ],
            modules: [{module: 'dacite', packageName: 'dacite'}],
            pyodide: []
          }
        }
      ]);
      await runtime.waitFor(
        message => message.type === 'cell-started' && message.name === 'gate' && message.runId === runId
      );
      expect(await runtime.host.queryTable('picker', query)).toBeUndefined();
    },
    PYTHON_TABLE_TIMEOUT_MS
  );
  test(
    "leads a frame's meaningful row labels as columns, in display and when shared",
    async () => {
      const runtime = startRuntime();
      const frame = `import pandas as pd
from typerion.view import table
df = pd.DataFrame({'name': ['a', 'b', 'c'], 'g': ['x', 'x', 'y'], 'h': [1, 2, 1], 'v': [1.0, 2.0, 4.0]})`;
      const cases = [
        {name: 'default', call: "df[['v']]", columns: ['v'], first: '1'},
        {name: 'describe', call: "df[['h', 'v']].describe()", columns: ['index', 'h', 'v'], first: 'count'},
        {
          name: 'transposed',
          call: "df[['h', 'v']].describe().T",
          columns: ['index', 'count', 'mean', 'std', 'min', '25%', '50%', '75%', 'max'],
          first: 'h'
        },
        {name: 'corr', call: "df[['h', 'v']].corr()", columns: ['index', 'h', 'v'], first: 'h'},
        {name: 'grouped', call: "df.groupby('g')[['v']].mean()", columns: ['g', 'v'], first: 'x'},
        {name: 'named', call: "df.set_index('name')", columns: ['name', 'g', 'h', 'v'], first: 'a'},
        {
          name: 'pivot',
          call: "df.pivot_table(index='g', columns='h', values='v', aggfunc='sum')",
          columns: ['g', '1', '2'],
          first: 'x'
        },
        {name: 'counts', call: "df['g'].value_counts().to_frame()", columns: ['g', 'count'], first: 'x'},
        {
          name: 'two_keys',
          call: "df.groupby(['g', 'h'])[['v']].mean()",
          columns: ['g', 'h', 'v'],
          first: 'x'
        },
        {
          name: 'multi_columns',
          call: "df.groupby('g')[['v']].agg(['mean', 'max'])",
          columns: ['g', 'v_mean', 'v_max'],
          first: 'x'
        }
      ];
      await runAndWait(
        runtime,
        cases.flatMap(({name, call}): RunCell[] => [
          {name, language: 'python', source: `${frame}\nvalue = ${call}\ntable(value)\n__all__ = ['value']`},
          {
            name: `${name}-reader`,
            javascript: `import {value} from 'cell:${name}';\nexport const keys = value.columnTypes.map(column => column.name).join(',');`
          }
        ])
      );
      expect(runtime.messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      for (const {name, columns, first} of cases) {
        const page = await runtime.host.queryTable(name, query);
        expect({name, columns: readShownColumnNames(runtime, name), first: page?.rows[0]?.[0]}).toEqual({
          name,
          columns,
          first
        });
        const shared = runtime.messages.flatMap(
          message => readExport(message, `${name}-reader`, 'keys') ?? []
        );
        expect({name, shared}).toEqual({name, shared: [JSON.stringify(columns.join(','))]});
      }
    },
    PYTHON_TABLE_TIMEOUT_MS
  );

  test(
    'refuses a row label that repeats a column name in its table',
    async () => {
      const runtime = startRuntime();
      await runAndWait(runtime, [
        {
          name: 'collision',
          language: 'python',
          source: `import pandas as pd
from typerion.view import table
table(pd.DataFrame({'name': [1]}, index=pd.Index(['a'], name='name')))`
        }
      ]);
      const failure = runtime.messages.find(message => message.type === 'cell-failed');
      expect(failure).toMatchObject({type: 'cell-failed', name: 'collision'});
      if (failure?.type === 'cell-failed') {
        expect(failure.error).toContain(
          'This table has two columns named `name`. Give each column a different name before sharing it between languages.'
        );
      }
    },
    PYTHON_TABLE_TIMEOUT_MS
  );
});

describe("a cell reading its notebook's files", () => {
  test('asks the store at the version the page holds when the cell reads, so a save mid-run that keeps the file still reads it', async () => {
    const bytes = new TextEncoder().encode('name,Vega');
    const sha256 = await computeSha256(bytes.slice(), 'hex');
    const page = {version: 'opened'};
    const versionsAsked: string[] = [];
    const readDataFile = vi.fn((_sha256: string) => {
      versionsAsked.push(page.version);
      return Promise.resolve<FileAnswer>({kind: 'file', bytes: bytes.slice()});
    });
    const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {readDataFile});

    // Compose the path at read time so literal prefetching cannot read it before the save.
    const finished = runWithFiles(runtime, {'data/stars.csv': sha256}, [
      {
        name: 'stars',
        javascript: `const gate = Promise.withResolvers();
const release = event => { if (event.data === 'read-file-now') { gate.resolve(); } };
window.addEventListener('message', release);
console.log('waiting for the save');
await gate.promise;
window.removeEventListener('message', release);
export const text = await (await fetch(['data', 'stars.csv'].join('/'))).text();`
      }
    ]);
    await runtime.waitFor(message => message.type === 'cell-log' && message.name === 'stars');
    // The page's own autosave, made while the cell waits, keeps the file's entry and moves the version.
    page.version = 'saved';
    runtime.frame.contentWindow?.postMessage('read-file-now', SANDBOX_ORIGIN);
    const results = await finished;

    expect(results.map(result => readExport(result, 'stars', 'text'))).toEqual(['"name,Vega"']);
    expect(versionsAsked).toEqual(['saved']);
  });

  test('TypeScript reads a listed file by either spelling, from a store asked once, in no message the page hears', async () => {
    const bytes = new TextEncoder().encode('name,Vega');
    const sha256 = await computeSha256(bytes.slice(), 'hex');
    const readDataFile = vi.fn((_sha256: string) =>
      Promise.resolve<FileAnswer>({kind: 'file', bytes: bytes.slice()})
    );
    const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {readDataFile});

    const results = await runWithFiles(runtime, {'data/stars.csv': sha256}, [
      {
        name: 'stars',
        javascript:
          "const name = 'stars';\nexport const plain = await (await fetch('data/stars.csv')).text();\nexport const dotted = await (await fetch(`./data/${name}.csv`)).text();"
      }
    ]);

    expect(
      results.map(result => [readExport(result, 'stars', 'plain'), readExport(result, 'stars', 'dotted')])
    ).toEqual([['"name,Vega"', '"name,Vega"']]);
    expect(readDataFile.mock.calls).toEqual([[sha256]]);
    expect(runtime.messages.map(message => message.type as string)).not.toContain('read-data-file');
  });

  test("TypeScript reads a listed file by its absolute /data path through the lock, never from the page's origin", async () => {
    const bytes = new TextEncoder().encode('name,Vega');
    const sha256 = await computeSha256(bytes.slice(), 'hex');
    const readDataFile = vi.fn((_sha256: string) =>
      Promise.resolve<FileAnswer>({kind: 'file', bytes: bytes.slice()})
    );
    const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {readDataFile});

    const results = await runWithFiles(runtime, {'data/stars.csv': sha256}, [
      {
        name: 'stars',
        javascript: [
          "export const rooted = await (await fetch('/data/stars.csv')).text();",
          "export const relative = await (await fetch('data/stars.csv')).text();",
          "export const lacking = await fetch('/data/moons.csv').then(() => 'read', error => error.message);"
        ].join('\n')
      }
    ]);

    expect(
      results.map(result => [
        readExport(result, 'stars', 'rooted'),
        readExport(result, 'stars', 'relative'),
        readExport(result, 'stars', 'lacking')
      ])
    ).toEqual([['"name,Vega"', '"name,Vega"', '"This notebook has no file `data/moons.csv`."']]);
    expect(readDataFile.mock.calls).toEqual([[sha256]]);
  });

  test('TypeScript reads a listed file by a URL or a Request, and a URL elsewhere goes to the network', async () => {
    const bytes = new TextEncoder().encode('name,Vega');
    const sha256 = await computeSha256(bytes.slice(), 'hex');
    const readDataFile = vi.fn((_sha256: string) =>
      Promise.resolve<FileAnswer>({kind: 'file', bytes: bytes.slice()})
    );
    const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {readDataFile});
    const externalFileUrl = `${inject('beaconOrigin')}/data/stars.csv`;

    const results = await runWithFiles(runtime, {'data/stars.csv': sha256}, [
      {
        name: 'stars',
        javascript: [
          "export const url = await (await fetch(new URL('data/stars.csv', location.href))).text();",
          "export const request = await (await fetch(new Request('data/stars.csv'))).text();",
          `export const elsewhere = await (await fetch(new URL(${JSON.stringify(externalFileUrl)}))).text();`
        ].join('\n')
      }
    ]);

    expect(
      results.map(result => [
        readExport(result, 'stars', 'url'),
        readExport(result, 'stars', 'request'),
        readExport(result, 'stars', 'elsewhere')
      ])
    ).toEqual([['"name,Vega"', '"name,Vega"', '""']]);
    expect(readDataFile.mock.calls).toEqual([[sha256]]);
  });

  test('a notebook with no files answers a data path it lacks, and fetches any other path as before', async () => {
    const runtime = startRuntime();

    const results = await runWithFiles(runtime, {}, [
      {name: 'lacking', javascript: "await fetch('data/moons.csv');"},
      {name: 'lacking-url', javascript: "await fetch(new Request('./data/moons.csv'));"},
      {name: 'ordinary', javascript: "export const status = (await fetch('missing-file.txt')).status;"}
    ]);

    expect(Object.fromEntries(results.map(result => [result.name, readFirstLine(result)]))).toEqual({
      lacking: 'Error: This notebook has no file `data/moons.csv`.',
      'lacking-url': 'Error: This notebook has no file `data/moons.csv`.',
      ordinary: '404'
    });
  });

  test('words a web read no response came back from, as a TypeError, from a cell or the page, and leaves an answer or a malformed request alone', async () => {
    const blocked = `${inject('beaconOrigin')}/private-stars.csv`;
    const missing = `${inject('beaconOrigin')}/missing-stars.csv`;
    const unreachable = `http://${UNREACHABLE_HOST}/stars.csv`;
    const runtime = startRuntime();
    const says = (url: string) =>
      `error => error instanceof TypeError && error.message === ${JSON.stringify(describeUnreadUrl(url))}`;

    const results = await runWithFiles(runtime, {}, [
      {name: 'blocked', javascript: `await fetch(${JSON.stringify(blocked)});`},
      {
        name: 'caught',
        javascript: [
          `export const cell = await fetch(${JSON.stringify(unreachable)}).catch(${says(unreachable)});`,
          `export const page = await globalThis.fetch(${JSON.stringify(blocked)}).catch(${says(blocked)});`,
          `export const missing = await fetch(${JSON.stringify(missing)}).then(response => !response.ok && response.status === ${NOT_FOUND_STATUS});`,
          "export const unparsed = await fetch('http://').catch(error => error instanceof TypeError);",
          `export const header = await fetch(${JSON.stringify(missing)}, {headers: {'a b': 'c'}}).catch(error => error.message);`
        ].join('\n')
      }
    ]);

    const [failed, caught] = results;
    expect(failed?.type === 'cell-failed' ? failed.error : failed).toContain(describeUnreadUrl(blocked));
    expect(
      ['cell', 'page', 'missing', 'unparsed'].map(name => [name, readExport(caught, 'caught', name)])
    ).toEqual([
      ['cell', 'true'],
      ['page', 'true'],
      ['missing', 'true'],
      ['unparsed', 'true']
    ]);
    expect(readExport(caught, 'caught', 'header')).not.toContain("couldn't be read");
  });

  test("a cell's import.meta.url is a blob: URL, so no relative path resolves against it", async () => {
    const runtime = startRuntime();

    const results = await runWithFiles(runtime, {}, [
      {name: 'where', javascript: 'export const scheme = new URL(import.meta.url).protocol;'}
    ]);

    expect(results.map(result => readExport(result, 'where', 'scheme'))).toEqual(['"blob:"']);
  });

  test('a cell that declares its own fetch or console keeps it in a run that carries files', async () => {
    const bytes = new TextEncoder().encode('Vega');
    const sha256 = await computeSha256(bytes.slice(), 'hex');
    const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {
      readDataFile: () => Promise.resolve({kind: 'file', bytes: bytes.slice()})
    });

    const results = await runWithFiles(runtime, {'data/stars.csv': sha256}, [
      {name: 'own-fetch', javascript: "const fetch = () => 'mine';\nexport const fetched = fetch();"},
      {
        name: 'own-console',
        javascript:
          "const console = {log: () => undefined};\nconsole.log('quiet');\nexport const text = await (await fetch('data/stars.csv')).text();"
      }
    ]);

    expect(
      results.flatMap(result =>
        [
          readExport(result, 'own-fetch', 'fetched') ?? [],
          readExport(result, 'own-console', 'text') ?? []
        ].flat()
      )
    ).toEqual(['"mine"', '"Vega"']);
  });

  test('a host that refuses says its own reason for a listed file, and answers a forged request only for its own lock', async () => {
    const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {
      readDataFile: () =>
        Promise.resolve<FileAnswer>({
          kind: 'refused',
          message: "A published page can't read a notebook's files yet."
        })
    });
    const forged = `const outcome = await new Promise(resolve => {
  addEventListener('message', event => {
    if (event.data?.type === 'data-file' && event.data.requestId === 999) {
      resolve(event.data.answer.outcome);
    }
  });
  parent.postMessage({channel: '${RUNTIME_CHANNEL}', event: {channel: '${RUNTIME_CHANNEL}', type: 'read-data-file', requestId: 999, runId: 0, path: 'data/secret.csv'}}, '*');
});
export {outcome};`;

    const results = await runWithFiles(runtime, {'data/stars.csv': 'a'.repeat(64)}, [
      {name: 'listed', javascript: "await fetch('data/stars.csv');"},
      {name: 'unlisted', javascript: "await fetch('data/moons.csv');"},
      {name: 'package', javascript: "await globalThis.fetch('data/stars.csv');"},
      {name: 'miscased', javascript: "await fetch('data/Stars.csv');"},
      {name: 'forged', javascript: forged}
    ]);

    expect(Object.fromEntries(results.map(result => [result.name, readFirstLine(result)]))).toEqual({
      listed: "Error: `data/stars.csv` couldn't be read. A published page can't read a notebook's files yet.",
      unlisted: 'Error: This notebook has no file `data/moons.csv`.',
      package:
        "Error: A package can't read `data/stars.csv` itself. Read it with `await fetch('data/stars.csv')` and pass the text to the package.",
      miscased:
        "Error: This cell reads `data/Stars.csv`, but the notebook's file is `data/stars.csv`. Write the path as `data/stars.csv`.",
      forged: '"unlisted"'
    });
  });
});

/*
 * Helpers.
 */

/** @sideEffect Waits for layout and resize-observer delivery, counted in paints rather than time. */
async function waitForPaintFrames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    const painted = createBarrier<void>();
    requestAnimationFrame(() => painted.resolve());
    await painted.promise;
  }
}

/** @sideEffect Runs the cells with the lock's `files`, and returns their results once the run finishes. */
async function runWithFiles(
  runtime: Runtime,
  files: Readonly<Record<string, string>>,
  cells: readonly RunCell[]
): Promise<readonly CellResult[]> {
  const runId = runtime.host.run(cells, new Map(), {files});
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  return runtime.messages.flatMap(message => {
    const result = readCellResult(message);
    return result !== undefined && 'runId' in result && result.runId === runId ? [result] : [];
  });
}

/** A failed cell's error without its stack, or a finished cell's first export. */
function readFirstLine(result: CellResult): string | undefined {
  if (result.type === 'cell-failed') {
    return result.error.split('\n')[0];
  }
  return result.type === 'cell-finished' ? result.exports[0]?.preview : undefined;
}

async function expectReaderFileFailedChoice(
  runtime: Runtime,
  since: number,
  choice: {
    readonly file: File;
    readonly key: string;
    readonly bytes: readonly number[];
    readonly active: boolean;
  }
): Promise<void> {
  const selected = await runtime.waitFor(
    message =>
      runtime.messages.indexOf(message) >= since && message.type === 'cell-failed' && message.name === 'files'
  );
  expect(selected).toMatchObject({
    type: 'cell-failed',
    name: 'files',
    controls: [
      {
        kind: 'file',
        id: 1,
        key: choice.key,
        value: [{name: choice.file.name, type: choice.file.type, size: choice.file.size}]
      },
      {kind: 'toggle', id: 2, label: 'Enabled', value: choice.active}
    ]
  });
  if (selected?.type !== 'cell-failed') {
    throw new Error('The selected file did not produce a readable cell failure.');
  }
  expect(selected.error).toContain(
    JSON.stringify({
      empty: false,
      active: choice.active,
      snapshot: {
        name: choice.file.name,
        type: choice.file.type,
        size: choice.file.size,
        lastModified: choice.file.lastModified,
        bytes: choice.bytes
      }
    })
  );
  const used = selected.controlState?.find(control => control.id === 1)?.value;
  if (typeof used !== 'object' || !('files' in used)) {
    throw new Error('The failed body did not acknowledge its selected file.');
  }
  expect(used.revision).toBe(1);
  expect(used.files).toHaveLength(1);
  expect([...new Uint8Array(await used.files[0]!.arrayBuffer())]).toEqual(choice.bytes);
  expect(selected.controlState?.find(control => control.id === 2)?.value).toBe(choice.active);
}

/** A PNG of the given size, as a reader's photo would arrive. */
async function drawPhoto(width: number, height: number): Promise<File> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('This browser draws no 2D canvas.');
  }
  context.fillRect(0, 0, width, height);
  const blob = await canvas.convertToBlob({type: 'image/png'});
  return new File([blob], 'photo.png', {type: 'image/png'});
}

function readFileControls(message: RuntimeMessage) {
  const result = readCellResult(message);
  const controls = result?.type === 'cell-skipped' ? undefined : result?.controls;
  return (controls ?? []).flatMap(control => (control.kind === 'file' ? [control] : []));
}

function readReaderFileControl(message: RuntimeMessage) {
  if (message.type !== 'cell-finished' && message.type !== 'cell-failed') {
    throw new Error('A file chooser needs an actual cell result.');
  }
  const chooser = message.controls?.find(control => control.kind === 'file');
  if (chooser?.kind !== 'file') {
    throw new Error('The cell did not publish its native file chooser.');
  }
  return chooser;
}

function readRetirementCells(
  retirement: 'explicit drop' | 'manifest omission' | 'language replacement' | 'dependency skip',
  prerequisite: RunCell,
  owner: RunCell,
  inspection: RunCell
): readonly RunCell[] {
  switch (retirement) {
    case 'explicit drop':
    case 'manifest omission':
      return [prerequisite, inspection];
    case 'language replacement':
      return [prerequisite, {name: 'owner', javascript: 'export const replacement = true;'}, inspection];
    case 'dependency skip':
      return [
        {name: 'prerequisite', javascript: "throw new Error('Dependency failed.');"},
        owner,
        inspection
      ];
  }
}

/** @sideEffect Admits selected bodies and waits for this request's terminal report. */
async function runSelectedCells(
  runtime: Runtime,
  cells: readonly RunCell[],
  options: NonNullable<Parameters<Runtime['host']['run']>[2]>
): Promise<readonly RuntimeMessage[]> {
  const boundary = runtime.messages.length;
  const runId = runtime.host.run(cells, undefined, options);
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  return runtime.messages.slice(boundary);
}

/**
 * `cell-started` precedes body setup. This log follows installation of the release callback.
 * @sideEffect Waits for the body's setup report.
 */
async function waitForBodySetup(runtime: Runtime, cellName: string): Promise<void> {
  await runtime.waitFor(message => message.type === 'cell-log' && message.name === cellName);
}

/** @sideEffect Runs real cells and waits for their public terminal results. */
async function runReaderFileResults(
  runtime: ReturnType<typeof startRuntime>,
  cells: readonly RunCell[]
): Promise<readonly CellResult[]> {
  const runId = runtime.host.run(cells);
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  return runtime.messages.flatMap(message =>
    'runId' in message && message.runId === runId ? (readCellResult(message) ?? []) : []
  );
}

function readReaderFileResult(results: readonly CellResult[], cellName: string): CellResult {
  const result = results.find(candidate => candidate.name === cellName);
  if (result === undefined) {
    throw new Error(`The public run did not report a terminal result for cell:${cellName}.`);
  }
  return result;
}

function readNamedReaderFileControl(message: RuntimeMessage, controlName: string) {
  if (message.type !== 'cell-finished' && message.type !== 'cell-failed') {
    throw new Error('A file chooser needs an actual cell result.');
  }
  const chooser = message.controls?.find(control => control.kind === 'file' && control.label === controlName);
  if (chooser?.kind !== 'file') {
    throw new Error(`The cell did not publish its ${controlName} file chooser.`);
  }
  return chooser;
}

/**
 * @sideEffect Adds a frame to the page, and its removal to the test's teardown.
 */
async function addViewFrame(cellName: string, theme: FrameTheme): Promise<HTMLIFrameElement> {
  const frame = document.createElement('iframe');
  frame.name = computeViewFrameName(cellName);
  frame.setAttribute('sandbox', FRAME_SANDBOX);
  frame.src = computeFrameUrl('view', SANDBOX_ORIGIN, {appOrigin: window.location.origin, theme});
  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, {once: true}));
  document.body.append(frame);
  disposers.push(() => frame.remove());
  await loaded;
  return frame;
}

function finished(name: string, previews: Readonly<Record<string, string>>): unknown {
  return {
    channel: expect.any(String),
    type: 'cell-finished',
    runId: 0,
    name,
    durationMs: expect.any(Number),
    exports: Object.entries(previews).map(([exportName, preview]) => ({name: exportName, preview})),
    controls: []
  };
}

function failed(name: string): Readonly<Record<string, unknown>> {
  return {channel: expect.any(String), type: 'cell-failed', runId: 0, name, durationMs: expect.any(Number)};
}
