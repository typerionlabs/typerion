import {afterEach, describe, expect, inject, test, vi} from 'vite-plus/test';

import {
  checkSandboxOrigin,
  createRunTracker,
  createTableQueries,
  MAX_MESSAGES_PER_SECOND
} from '#/createRuntimeHost.ts';
import {listenForFrameHeight, MAX_FRAME_HEIGHT} from '#/frameHeight.ts';
import {computeFrameUrl, computeViewFrameName, FRAME_SANDBOX} from '#/frames.ts';
import {
  disposers,
  readCellResult,
  readExport,
  readFixture,
  readFixturePackages,
  runAndWait,
  runFixture,
  SANDBOX_ORIGIN,
  startRuntime
} from '#/runtimeHost.fixture.ts';
import {LOOP_STOPPED_MESSAGE} from '#/sandbox/loopCheck.ts';
import {EXPORT_PREVIEW_MS} from '#/schemas/messages.ts';
import type {FrameTheme} from '#/schemas/messages.ts';
import {CHART_FONT_FACES, CHART_FONT_FAMILY} from '#/theme.ts';

/*
 * Constants.
 */

const REFUSING_SANDBOX_ORIGIN = inject('refusingSandboxOrigin');

const REFUSAL_WAIT_MS = 1000;

/** Longer than the loop check's budget, which a loop runs through before it's stopped. */
const LOOP_TEST_TIMEOUT_MS = 20_000;

const HOST_SECRET_KEY = 'typerion-host-secret';

/** A version of a package that doesn't exist, which esm.sh answers with an error. */
const MISSING_PACKAGE_URL = 'https://esm.sh/clsx@0.0.0-typerion-missing?target=es2022';

/** Longer than the runtime waits for a view frame to come before it fails the cell. */
const MISSING_VIEW_TEST_TIMEOUT_MS = 10_000;

/** Long enough for a frame sized by its content to have grown many times over, were it not held. */
const SETTLE_MS = 500;

/** Long enough for a theme switch to reach a runtime that is waiting for a view's frame. */
const THEME_REACH_MS = 200;

const DRAWN = {
  dark: 'dark rgb(129, 194, 253) rgb(11, 14, 20)',
  light: 'light rgb(41, 99, 202) rgb(243, 245, 249)'
} as const;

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
    expect(() => checkSandboxOrigin(sandboxOrigin, 'https://typerion.dev')).toThrow('shares the app’s host');
  });

  test('allows a host of its own, though its name ends in the app’s', () => {
    expect(() => checkSandboxOrigin('https://xtyperion.dev', 'https://typerion.dev')).not.toThrow();
  });
});

describe('createRunTracker', () => {
  test('lets go of the oldest run past its cap, so a run that never finishes holds nothing forever', () => {
    const runs = createRunTracker();
    runs.track(0, ['stuck']);
    for (let runId = 1; runId <= 50; runId += 1) {
      runs.track(runId, ['live']);
    }

    expect([runs.checkIsInRun(0, 'stuck'), runs.checkIsTracked('stuck')]).toEqual([false, false]);
    expect([runs.checkIsInRun(50, 'live'), runs.checkIsTracked('live')]).toEqual([true, true]);
  });

  test("forgets a cell's controls once no tracked run holds it", () => {
    const runs = createRunTracker();
    runs.track(0, ['knobs']);
    runs.setControls('knobs', [{kind: 'toggle', id: 0, label: undefined, value: false}]);
    runs.track(1, ['other']);

    runs.untrackBefore(1);

    expect(runs.readControls('knobs')).toBeUndefined();
  });
});

describe('createTableQueries', () => {
  test('takes one answer per question, and none for a question never asked', async () => {
    const queries = createTableQueries();
    const first = queries.ask();
    const page = {rows: [], rowCount: 0, tableId: 1};

    queries.answer(first.requestId + 1, page);
    queries.answer(first.requestId, page);
    queries.answer(first.requestId, undefined);
    const second = queries.ask();
    queries.letGoAll();

    expect([await first.page, await second.page]).toEqual([page, undefined]);
  });

  test('lets the oldest question go unanswered past fifty waiting', async () => {
    const queries = createTableQueries();
    const [oldest, next] = Array.from({length: 51}, () => queries.ask());
    const page = {rows: [], rowCount: 0, tableId: 0};

    queries.answer(next?.requestId ?? -1, page);

    expect([await oldest?.page, await next?.page]).toEqual([undefined, page]);
  });
});

describe('createRuntimeHost', () => {
  test('a sandbox whose server allows the app starts', async () => {
    const runtime = startRuntime();

    await runtime.waitFor(message => message.type === 'ready');
  });

  test('a sandbox whose server allows only other apps refuses to start', async () => {
    const runtime = startRuntime(REFUSING_SANDBOX_ORIGIN);

    await new Promise(resolve => runtime.frame.addEventListener('load', resolve, {once: true}));
    await new Promise(resolve => setTimeout(resolve, REFUSAL_WAIT_MS));

    expect(runtime.messages).toEqual([]);
  });

  test('a value one cell exports reaches the cell that imports it', async () => {
    const results = await runFixture(startRuntime(), 'value-flow');

    expect(results).toEqual([
      finished('circle', {radius: '2', unit: '"m"'}),
      finished('area', {area: '12', label: '"12 m²"'})
    ]);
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
    await runFixture(runtime, 'signal-previews');

    await runtime.waitFor(message => message.type === 'exports-changed');
    await new Promise(settled => setTimeout(settled, EXPORT_PREVIEW_MS * 3));

    expect(runtime.messages.filter(message => message.type === 'exports-changed')).toEqual([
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

  test('forged messages with fields made up each time log a few problems, not one for each', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    disposers.push(() => logged.mockRestore());

    await runFixture(startRuntime(), 'forged-keys');

    const problems = logged.mock.calls.filter(call => String(call[0]).includes("can't read"));
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.length).toBeLessThan(10);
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

  test('a match picks every row its filter keeps but those it names, past the cap of row identities, and pages answer which', async () => {
    const runtime = startRuntime();
    const evens = {search: '', filters: [{column: 'parity', kind: 'text', contains: 'even'}] as const};
    runtime.host.setTableMatch(
      'numbers',
      {...evens, filters: [...evens.filters], exceptRowIds: ['0', '2']},
      1
    );
    await runFixture(runtime, 'table-match');

    expect(runtime.messages.flatMap(message => readExport(message, 'count', 'count') ?? [])).toEqual([
      '9998'
    ]);
    const page = await runtime.host.queryTable('numbers', {
      search: '',
      filters: [],
      sorting: [],
      pageIndex: 0,
      pageSize: 5,
      withPicks: true
    });
    expect(page).toMatchObject({
      pagePicked: [false, false, false, false, true],
      pickedCount: {kept: 9998, total: 9998}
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
    await new Promise(resolve => setTimeout(resolve, THEME_REACH_MS));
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
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));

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
      finished('badge', {badge: expect.any(String)})
    ]);
  });

  test('a package that fails to load fails its cell by name, and the cells that read it skip, live on esm.sh', async () => {
    const runtime = startRuntime();
    const runId = runtime.host.run(
      readFixture('npm-packages'),
      new Map([...readFixturePackages('npm-packages'), ['clsx', MISSING_PACKAGE_URL]])
    );
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);

    expect(runtime.messages.flatMap(message => readCellResult(message) ?? []).slice(0, 2)).toEqual([
      {
        ...failed('classes'),
        error: "`clsx` couldn't load from esm.sh. Check the connection, then reload the page to try again."
      },
      expect.objectContaining({type: 'cell-skipped', name: 'greeting', blockedBy: 'classes'})
    ]);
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

/*
 * Helpers.
 */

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
