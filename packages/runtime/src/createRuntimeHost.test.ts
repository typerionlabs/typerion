import {afterEach, describe, expect, inject, test} from 'vite-plus/test';

import {checkSandboxOrigin, createRuntimeHost} from '#/createRuntimeHost.ts';
import type {RuntimeHost} from '#/createRuntimeHost.ts';
import {LOOP_STOPPED_MESSAGE} from '#/sandbox/loopCheck.ts';
import type {RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Types.
 */

type Runtime = {
  readonly frame: HTMLIFrameElement;
  readonly host: RuntimeHost;
  readonly messages: readonly RuntimeMessage[];
  /** Resolves with the first message, from now on or already in, that `isWanted` picks. */
  readonly waitFor: (isWanted: (message: RuntimeMessage) => boolean) => Promise<RuntimeMessage>;
};

type CellResult = Extract<RuntimeMessage, {readonly type: 'cell-finished' | 'cell-failed' | 'cell-skipped'}>;

/*
 * Constants.
 */

const SANDBOX_ORIGIN = inject('sandboxOrigin');

const REFUSING_SANDBOX_ORIGIN = inject('refusingSandboxOrigin');

/** Longer than a runtime page takes to start and say it's ready. */
const REFUSAL_WAIT_MS = 1000;

const BUILT_FIXTURES = inject('builtFixtures');

/** Longer than the loop check's budget, which a loop runs through before it's stopped. */
const LOOP_TEST_TIMEOUT_MS = 20_000;

const HOST_SECRET_KEY = 'typerion-host-secret';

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
    const results = await runFixture(startRuntime(), 'huge-messages');

    expect(results).toEqual([
      finished('forge', {sent: '600'}),
      finished('after', {message: '"runs after the forgeries"'})
    ]);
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
    expect(forged.length).toBeLessThan(2000);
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
function startRuntime(sandboxOrigin = SANDBOX_ORIGIN): Runtime {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const messages: RuntimeMessage[] = [];
  const waiters: {
    readonly isWanted: (message: RuntimeMessage) => boolean;
    readonly resolve: (message: RuntimeMessage) => void;
  }[] = [];
  const host = createRuntimeHost(frame, sandboxOrigin, message => {
    messages.push(message);
    for (const waiter of waiters.filter(candidate => candidate.isWanted(message))) {
      waiters.splice(waiters.indexOf(waiter), 1);
      waiter.resolve(message);
    }
  });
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

/** Runs a fixture, and gives each of its cells' results once the run has ended, in the order they came. */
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

/** A finished cell, its exports by name, and any duration. */
function finished(name: string, previews: Readonly<Record<string, string>>): unknown {
  return {
    channel: expect.any(String),
    type: 'cell-finished',
    runId: 0,
    name,
    durationMs: expect.any(Number),
    exports: Object.entries(previews).map(([exportName, preview]) => ({name: exportName, preview}))
  };
}

function failed(name: string): Readonly<Record<string, unknown>> {
  return {channel: expect.any(String), type: 'cell-failed', runId: 0, name, durationMs: expect.any(Number)};
}
