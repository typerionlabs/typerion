import type {Pyodide} from '@typerionlabs/python/pyodide';

import {observePythonPackageInstallation} from '#/pythonPackageDiagnostics.fixture.ts';
import type {PythonDiagnostics} from '#/sandbox/python/pythonDiagnostics.ts';

/*
 * Constants.
 */

const CHANNEL = 'typerion-python-test-stage';
const HEALTH_CHANNEL = 'typerion-python-test-health';
const HEARTBEAT_MS = 1000;
const interpreter: {module: {readonly HEAPU8: Uint8Array} | undefined} = {module: undefined};
const context: {cell: string | undefined} = {cell: undefined};

export const testPythonDiagnostics: PythonDiagnostics = {
  mark,
  workerCreated,
  observeInterpreter,
  messagePosted
};

/*
 * Script.
 */

Object.assign(globalThis, {__typerionPythonTestStage: mark});
if (typeof window === 'undefined' && typeof self !== 'undefined') {
  setInterval(() => {
    self.postMessage({
      channel: HEALTH_CHANNEL,
      at: performance.timeOrigin + performance.now(),
      wasmBytes: interpreter.module?.HEAPU8.byteLength,
      jsHeapBytes: readJsHeapBytes()
    });
  }, HEARTBEAT_MS);
}

/*
 * Helpers.
 */

/** @sideEffect Observes package work in browser-test workers only. */
function observeInterpreter(python: Pyodide): void {
  observePythonPackageInstallation(python, mark);
  interpreter.module = python.runPython('from pyodide_js import _module\n_module') as {
    readonly HEAPU8: Uint8Array;
  };
}

/** @sideEffect Sends test-only marks without changing the runtime's message protocol. */
function mark(stage: string, cell?: string): void {
  context.cell = cell ?? context.cell;
  const data = {channel: CHANNEL, stage, cell: context.cell, at: performance.timeOrigin + performance.now()};
  if (typeof window === 'undefined') {
    self.postMessage(data);
    return;
  }
  window.parent.postMessage(data, '*');
}

/** @sideEffect Forwards worker marks before the lane's protocol listener sees them. */
function workerCreated(worker: Worker): void {
  const workerId = crypto.randomUUID();
  const forward = (data: Record<string, unknown>): void => {
    window.parent.postMessage({channel: CHANNEL, ...data, workerId}, '*');
  };
  forward({stage: 'worker created', at: performance.timeOrigin + performance.now()});
  const terminate = worker.terminate.bind(worker);
  worker.terminate = () => {
    forward({stage: 'worker terminated', at: performance.timeOrigin + performance.now()});
    terminate();
  };
  worker.addEventListener('error', event => {
    forward({stage: `worker error: ${event.message}`, at: performance.timeOrigin + performance.now()});
  });
  worker.addEventListener('messageerror', () => {
    forward({stage: 'worker message error', at: performance.timeOrigin + performance.now()});
  });
  worker.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (
      typeof event.data === 'object' &&
      event.data !== null &&
      'channel' in event.data &&
      (event.data.channel === CHANNEL || event.data.channel === HEALTH_CHANNEL)
    ) {
      event.stopImmediatePropagation();
      forward(event.data as Record<string, unknown>);
    }
  });
}

/** @sideEffect Records terminal cell messages after the runtime posts them. */
function messagePosted(event: {readonly type: string; readonly name?: string}): void {
  if (event.type === 'cell-finished' || event.type === 'cell-failed') {
    mark('message posted to host', event.name);
  }
}

/** @sideEffect Reports missing markers in failure traces instead of aborting the test build. */
export function reportMissingBoundaries(boundaries: readonly string[]): void {
  for (const boundary of boundaries) {
    mark(`boundary not instrumented: ${boundary}`);
  }
}

function readJsHeapBytes(): number | undefined {
  return (performance as Performance & {readonly memory?: {readonly usedJSHeapSize: number}}).memory
    ?.usedJSHeapSize;
}
