/*
 * A runtime framed on the test sandbox's origin, as a host frames one, for the suites that run built
 * fixture notebooks in it.
 */

import {inject} from 'vite-plus/test';

import {createRuntimeHost} from '#/createRuntimeHost.ts';
import type {FileAnswer, RuntimeHost, RuntimeLoad} from '#/createRuntimeHost.ts';
import {BROWSER_HOLDS_NO_FILES} from '#/dataFileSentences.ts';
import {capturePythonDiagnostics} from '#/pythonDiagnostics.fixture.ts';
import type {FrameTheme, RunCell, RuntimeMessage} from '#/schemas/messages.ts';
import type {PackageStores} from '#/schemas/packageStores.ts';

/*
 * Types.
 */

export type Runtime = {
  readonly frame: HTMLIFrameElement;
  readonly host: RuntimeHost;
  readonly messages: readonly RuntimeMessage[];
  readonly waitFor: (checkIsWanted: (message: RuntimeMessage) => boolean) => Promise<RuntimeMessage>;
};

export type CellResult = Extract<
  RuntimeMessage,
  {readonly type: 'cell-finished' | 'cell-failed' | 'cell-skipped'}
>;

/*
 * Constants.
 */

export const SANDBOX_ORIGIN = inject('sandboxOrigin');

const BUILT_FIXTURES = inject('builtFixtures');

const FIXTURE_PACKAGES = inject('fixturePackages');
const CAPTURED_GRAPH_FIXTURE = inject('capturedGraphFixture');

/** Each test's teardowns, which its suite runs after each test. */
export const disposers: (() => void)[] = [];

/** A later independent preview marks completion of every already-queued preview timer. */
export const EXPORT_PREVIEW_BARRIER: RunCell = {
  name: 'preview-barrier',
  javascript: `import {slider} from 'typerion:input';
export const ready = slider({min: 0, max: 1, value: 0});`
};

/*
 * Helpers.
 */

/**
 * `readDataFile` is the host's read of the notebook's files, and refuses them as the browser store does
 * unless a test passes its own.
 * @sideEffect Adds a frame to the page, and its removal to the test's teardown.
 */
export function startRuntime(
  sandboxOrigin = SANDBOX_ORIGIN,
  theme: FrameTheme = 'light',
  options: {
    readonly packageStores?: PackageStores;
    readonly readDataFile?: (sha256: string) => Promise<FileAnswer>;
    readonly onLoadChange?: (load: RuntimeLoad) => void;
  } = {}
): Runtime {
  const frame = document.createElement('iframe');
  const diagnostics = capturePythonDiagnostics(frame, sandboxOrigin);
  document.body.append(frame);
  const messages: RuntimeMessage[] = [];
  const waiters: {
    readonly checkIsWanted: (message: RuntimeMessage) => boolean;
    readonly resolve: (message: RuntimeMessage) => void;
  }[] = [];
  const host = createRuntimeHost(
    frame,
    sandboxOrigin,
    message => {
      messages.push(message);
      diagnostics.receive(message);
      for (const waiter of waiters.filter(candidate => candidate.checkIsWanted(message))) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(message);
      }
    },
    {
      theme,
      packageStores: options.packageStores,
      readDataFile: options.readDataFile ?? refuseFiles,
      onLoadChange: options.onLoadChange
    }
  );
  disposers.push(() => {
    diagnostics.dispose();
    host.dispose();
    frame.remove();
  });
  return {
    frame,
    host,
    messages,
    waitFor: checkIsWanted => {
      const arrived = messages.find(checkIsWanted);
      if (arrived !== undefined) {
        return Promise.resolve(arrived);
      }
      return new Promise(resolve => waiters.push({checkIsWanted: checkIsWanted, resolve}));
    }
  };
}

/** @sideEffect Runs the fixture, and waits for the run to finish. */
export async function runFixture(runtime: Runtime, fixtureName: string): Promise<readonly CellResult[]> {
  const runId = runtime.host.run(readFixture(fixtureName), readFixturePackages(fixtureName));
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  return runtime.messages.flatMap(message => readCellResult(message) ?? []);
}

export function readFixture(fixtureName: string): (typeof BUILT_FIXTURES)[string] {
  const cells = BUILT_FIXTURES[fixtureName];
  if (cells === undefined) {
    throw new Error(`There's no fixture named ${fixtureName}.`);
  }
  return cells;
}

/** @sideEffect Runs the cells, and waits for the run to finish. */
export async function runAndWait(runtime: Runtime, cells: (typeof BUILT_FIXTURES)[string]): Promise<void> {
  const runId = runtime.host.run(cells);
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
}

/** @sideEffect Waits for an independent preview queued after the runtime's earlier preview work. */
export async function waitForExportPreviewBarrier(runtime: Runtime): Promise<void> {
  runtime.host.setControl(EXPORT_PREVIEW_BARRIER.name, 0, 1);
  await runtime.waitFor(
    message =>
      message.type === 'exports-changed' &&
      message.name === EXPORT_PREVIEW_BARRIER.name &&
      message.exports.some(entry => entry.name === 'ready' && entry.preview === 'signal 1')
  );
}

export function readFixturePackages(fixtureName: string): ReadonlyMap<string, string> {
  return new Map(Object.entries(FIXTURE_PACKAGES[fixtureName] ?? {}));
}

export function readCapturedGraphFixture(): typeof CAPTURED_GRAPH_FIXTURE {
  return CAPTURED_GRAPH_FIXTURE;
}

/** @sideEffect Runs the captured graph and waits for this run's terminal message. */
export async function runCapturedGraph(runtime: Runtime): Promise<readonly RuntimeMessage[]> {
  const fixture = readCapturedGraphFixture();
  const boundary = runtime.messages.length;
  const runId = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
    dependencies: fixture.dependencies
  });
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  return runtime.messages.slice(boundary).filter(message => 'runId' in message && message.runId === runId);
}

export function readExport(
  message: RuntimeMessage,
  cellName: string,
  exportName: string
): string | undefined {
  if (message.type !== 'cell-finished' || message.name !== cellName) {
    return undefined;
  }
  return message.exports.find(entry => entry.name === exportName)?.preview;
}

/** The column names of the table a cell last showed, or none when it showed no table. */
export function readShownColumnNames(runtime: Runtime, cellName: string): readonly string[] {
  const shown = runtime.messages.findLast(
    message => message.type === 'cell-finished' && message.name === cellName
  );
  if (shown?.type !== 'cell-finished' || shown.display?.kind !== 'table') {
    return [];
  }
  return shown.display.columns.map(column => column.name);
}

export function readCellResult(message: RuntimeMessage): CellResult | undefined {
  const isResult =
    message.type === 'cell-finished' || message.type === 'cell-failed' || message.type === 'cell-skipped';
  return isResult ? message : undefined;
}

function refuseFiles(): Promise<FileAnswer> {
  return Promise.resolve({kind: 'refused', message: BROWSER_HOLDS_NO_FILES});
}
