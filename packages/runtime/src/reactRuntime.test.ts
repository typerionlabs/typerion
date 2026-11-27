import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {computeFrameUrl, computeViewFrameName, FRAME_SANDBOX} from '#/frames.ts';
import {
  disposers,
  readCellResult,
  readFixture,
  readFixturePackages,
  runFixture,
  SANDBOX_ORIGIN,
  startRuntime
} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
import type {RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const FIXTURE = 'react-view';
const MISSING_CLIENT = 'https://esm.sh/react-dom@0.0.0-typerion-missing/client?target=es2022';
const REACT_TEST_TIMEOUT_MS = 60_000;

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers) {
    dispose();
  }
  disposers.length = 0;
});

describe('typerion:react in the runtime', () => {
  test(
    'renders compiled lock-pinned JSX, updates hooks without rerunning the cell, and retires roots on reset, drop and name reuse',
    async () => {
      await addViewFrame('panel');
      const runtime = startRuntime();
      const results = await runFixture(runtime, FIXTURE);
      expect(results.map(result => result.type)).toEqual(['cell-finished', 'cell-finished']);
      await waitForLog(runtime, '2');
      await waitForLog(runtime, 'React mounted');

      const beforeSignal = runtime.messages.length;
      runtime.host.setControl('controls', 0, 7);
      await waitForLog(runtime, '7', beforeSignal);
      expect(runtime.messages.slice(beforeSignal).filter(message => message.type === 'cell-started')).toEqual(
        []
      );

      const beforeReset = runtime.messages.length;
      runtime.host.setControl('controls', 1, true);
      await waitForLog(runtime, 'React unmounted', beforeReset);
      await waitForLog(runtime, 'React mounted', beforeReset);
      await waitForLog(runtime, '7', beforeReset);
      expect(
        runtime.messages.slice(beforeReset).filter(message => message.type === 'cell-started')
      ).toMatchObject([{name: 'panel'}]);

      const beforeDrop = runtime.messages.length;
      // Only the panel retires, so controls still owns its cleanup report.
      runtime.host.dropCells(['panel']);
      await waitForLog(runtime, 'React unmounted', beforeDrop);

      const beforeReuse = runtime.messages.length;
      const runId = runtime.host.run(readFixture(FIXTURE), readFixturePackages(FIXTURE));
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      await waitForLog(runtime, 'React mounted', beforeReuse);
      await waitForLog(runtime, '7', beforeReuse);
      expect(runtime.messages.filter(message => message.type === 'uncaught')).toEqual([]);
    },
    REACT_TEST_TIMEOUT_MS
  );

  test(
    'releases a mounted root when replacing the view shell',
    async () => {
      await addViewFrame('panel');
      const runtime = startRuntime();
      const cleanupToken = crypto.randomUUID();
      const cleanup = {hasArrived: false};
      const observeCleanup = (event: MessageEvent): void => {
        if (
          event.source === runtime.frame.contentWindow &&
          event.origin === SANDBOX_ORIGIN &&
          event.data === cleanupToken
        ) {
          cleanup.hasArrived = true;
        }
      };
      window.addEventListener('message', observeCleanup);
      disposers.push(() => window.removeEventListener('message', observeCleanup));
      const observedCells = readFixture(FIXTURE).map(cell =>
        cell.name === 'controls' && 'javascript' in cell
          ? {
              ...cell,
              javascript: `${cell.javascript}
const reportRender = report;
report = text => {
  reportRender(text);
  if (text === 'React unmounted') {
    globalThis.parent.postMessage(${JSON.stringify(cleanupToken)}, ${JSON.stringify(window.location.origin)});
  }
};`
            }
          : cell
      );
      const initialRun = runtime.host.run(observedCells, readFixturePackages(FIXTURE));
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === initialRun);
      await waitForLog(runtime, 'React mounted');
      const beforeReplacement = runtime.messages.length;
      const cells = observedCells.map(cell =>
        cell.name === 'panel'
          ? {
              ...cell,
              javascript: 'export const replaced = true;',
              viewShell: {html: '<div data-view>Plain view</div>', css: ''}
            }
          : cell
      );
      const runId = runtime.host.run(cells, readFixturePackages(FIXTURE));
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      // Observe real cleanup without sharing network-beacon state with concurrent CSP suites.
      await vi.waitFor(() => expect(cleanup.hasArrived).toBe(true));
      expect(
        runtime.messages
          .slice(beforeReplacement)
          .flatMap(message => readCellResult(message) ?? [])
          .map(result => result.type)
      ).toEqual(['cell-finished', 'cell-finished']);
      expect(runtime.messages.filter(message => message.type === 'uncaught')).toEqual([]);
    },
    REACT_TEST_TIMEOUT_MS
  );

  test.each(['react', 'react-dom/client'])(
    'fails visibly when the build omitted %s',
    async missing => {
      await addViewFrame('panel');
      const runtime = startRuntime();
      const packages = new Map(readFixturePackages(FIXTURE));
      packages.delete(missing);
      const runId = runtime.host.run(readFixture(FIXTURE), packages);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const failure = runtime.messages.find(
        message => message.type === 'cell-failed' && message.name === 'panel'
      );
      expect(failure?.type === 'cell-failed' && failure.error).toContain(
        `\`${missing}\` has no pinned module`
      );
      expect(runtime.messages.some(message => findHasLog(message, 'React mounted'))).toBe(false);
    },
    REACT_TEST_TIMEOUT_MS
  );

  test('rejects a pinned React URL outside the package policy before running any cell', () => {
    const runtime = startRuntime();
    const packages = new Map([...readFixturePackages(FIXTURE), ['react', 'https://other.example/react.js']]);
    expect(() => runtime.host.run(readFixture(FIXTURE), packages)).toThrow(
      "A package's module URL is on https://esm.sh"
    );
  });

  test(
    'names implicit React package prerequisites when the pinned client fails to load',
    async () => {
      await addViewFrame('panel');
      const runtime = startRuntime();
      const packages = new Map([...readFixturePackages(FIXTURE), ['react-dom/client', MISSING_CLIENT]]);
      const runId = runtime.host.run(readFixture(FIXTURE), packages);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const failure = runtime.messages.find(
        message => message.type === 'cell-failed' && message.name === 'panel'
      );
      expect(failure?.type === 'cell-failed' && failure.error).toContain('react-dom@0.0.0-typerion-missing');
      expect(failure?.type === 'cell-failed' && failure.error).toContain('esm.sh');
      expect(runtime.messages.some(message => findHasLog(message, 'React mounted'))).toBe(false);
    },
    REACT_TEST_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

/** @sideEffect Attaches a sandbox-origin frame before its cell's view mounts. */
async function addViewFrame(cellName: string): Promise<void> {
  const frame = document.createElement('iframe');
  frame.name = computeViewFrameName(cellName);
  frame.setAttribute('sandbox', FRAME_SANDBOX);
  frame.src = computeFrameUrl('view', SANDBOX_ORIGIN, {appOrigin: window.location.origin, theme: 'light'});
  const loaded = new Promise(resolve => frame.addEventListener('load', resolve, {once: true}));
  document.body.append(frame);
  disposers.push(() => frame.remove());
  await loaded;
}

function findHasLog(message: RuntimeMessage, text: string): boolean {
  return (
    message.type === 'cell-log' &&
    message.name === 'controls' &&
    message.entries.some(entry => entry.text === text)
  );
}

/** @sideEffect Registers a wait on the controls producer that survives panel retirement. */
async function waitForLog(runtime: Runtime, text: string, since = 0): Promise<void> {
  await runtime.waitFor(message => runtime.messages.indexOf(message) >= since && findHasLog(message, text));
}
