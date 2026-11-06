import {afterEach, describe, expect, inject, test, vi} from 'vite-plus/test';

import {
  checkSandboxOrigin,
  createRunTracker,
  createRuntimeHost,
  MAX_MESSAGES_PER_SECOND
} from '#/createRuntimeHost.ts';
import type {RuntimeHost} from '#/createRuntimeHost.ts';
import {listenForFrameHeight, MAX_FRAME_HEIGHT} from '#/frameHeight.ts';
import {computeFrameUrl, computeViewFrameName, FRAME_SANDBOX} from '#/frames.ts';
import {LOOP_STOPPED_MESSAGE} from '#/sandbox/loopCheck.ts';
import type {FrameTheme, RuntimeMessage} from '#/schemas/messages.ts';
import {CHART_FONT_FACES, CHART_FONT_FAMILY} from '#/theme.ts';

/*
 * Types.
 */

type Runtime = {
  readonly frame: HTMLIFrameElement;
  readonly host: RuntimeHost;
  readonly messages: readonly RuntimeMessage[];
  readonly waitFor: (isWanted: (message: RuntimeMessage) => boolean) => Promise<RuntimeMessage>;
};

type CellResult = Extract<RuntimeMessage, {readonly type: 'cell-finished' | 'cell-failed' | 'cell-skipped'}>;

/*
 * Constants.
 */

const SANDBOX_ORIGIN = inject('sandboxOrigin');

const REFUSING_SANDBOX_ORIGIN = inject('refusingSandboxOrigin');

const REFUSAL_WAIT_MS = 1000;

const BUILT_FIXTURES = inject('builtFixtures');

/** Longer than the loop check's budget, which a loop runs through before it's stopped. */
const LOOP_TEST_TIMEOUT_MS = 20_000;

const HOST_SECRET_KEY = 'typerion-host-secret';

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

const disposers: (() => void)[] = [];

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

/** @sideEffect Adds a frame to the page, and its removal to the test's teardown. */
function startRuntime(sandboxOrigin = SANDBOX_ORIGIN, theme: FrameTheme = 'light'): Runtime {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const messages: RuntimeMessage[] = [];
  const waiters: {
    readonly isWanted: (message: RuntimeMessage) => boolean;
    readonly resolve: (message: RuntimeMessage) => void;
  }[] = [];
  const host = createRuntimeHost(
    frame,
    sandboxOrigin,
    message => {
      messages.push(message);
      for (const waiter of waiters.filter(candidate => candidate.isWanted(message))) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(message);
      }
    },
    {theme}
  );
  disposers.push(() => {
    host.dispose();
    frame.remove();
  });
  return {
    frame,
    host,
    messages,
    waitFor: isWanted => {
      const arrived = messages.find(isWanted);
      if (arrived !== undefined) {
        return Promise.resolve(arrived);
      }
      return new Promise(resolve => waiters.push({isWanted, resolve}));
    }
  };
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

async function runFixture(runtime: Runtime, fixtureName: string): Promise<readonly CellResult[]> {
  const runId = runtime.host.run(readFixture(fixtureName));
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  return runtime.messages.flatMap(message => readCellResult(message) ?? []);
}

function readFixture(fixtureName: string): (typeof BUILT_FIXTURES)[string] {
  const cells = BUILT_FIXTURES[fixtureName];
  if (cells === undefined) {
    throw new Error(`There's no fixture named ${fixtureName}.`);
  }
  return cells;
}

function readCellResult(message: RuntimeMessage): CellResult | undefined {
  const isResult =
    message.type === 'cell-finished' || message.type === 'cell-failed' || message.type === 'cell-skipped';
  return isResult ? message : undefined;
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

/** @sideEffect Runs the cells, and waits for the run to finish. */
async function runAndWait(runtime: Runtime, cells: (typeof BUILT_FIXTURES)[string]): Promise<void> {
  const runId = runtime.host.run(cells);
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
}

function readExport(message: RuntimeMessage, cellName: string, exportName: string): string | undefined {
  if (message.type !== 'cell-finished' || message.name !== cellName) {
    return undefined;
  }
  return message.exports.find(entry => entry.name === exportName)?.preview;
}

function failed(name: string): Readonly<Record<string, unknown>> {
  return {channel: expect.any(String), type: 'cell-failed', runId: 0, name, durationMs: expect.any(Number)};
}
