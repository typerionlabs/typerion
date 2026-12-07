import {createRuntimeHost} from '@typerionlabs/runtime';
import type {ReaderImports, RunCell, RuntimeMessage} from '@typerionlabs/runtime';
import {useRef} from 'react';
import {afterEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {commands, page} from 'vitest/browser';

import {createDeferred} from '#/async.fixture.ts';
import type {PythonPrestartScope} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import type {ArticleCell} from '#/types/reader.ts';
import {useEnginePrestart} from '#/useEnginePrestart.ts';

/*
 * Types.
 */

type Connection = {readonly effectiveType?: string; readonly saveData?: boolean} | undefined;

type PrestartEvidence = {
  requests: readonly string[] | undefined;
  scope: PythonPrestartScope | undefined;
  requestedRuntimeUrl: string | undefined;
  requestReadError: string | undefined;
};

/*
 * Constants.
 */

const FAST: Connection = {effectiveType: '4g', saveData: false};
const PYTHON_CELLS: readonly ArticleCell[] = [
  cell('intro', 'md', 'Planets.'),
  cell('orbits', 'py', 'periods = [88, 225]'),
  cell('chart', 'ts', "import {periods} from 'cell:orbits';"),
  cell('summary', 'r', 'n <- length(cell.chart::periods)'),
  cell('unrelated', 'ts', 'export const a = 1;')
];
const PYTHON_CORE_FILES = [
  'pyodide.mjs',
  'pyodide.asm.mjs',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json'
];
/** Interpreter startup and a real sandbox run, using the product's pinned interpreter files. */
const RUNTIME_TIMEOUT_MS = 60_000;
const PENDING_IDLE_HANDLE = 41;
/** Keeps failure artifacts readable while preserving evidence of repeated loads. */
const MAX_FAILURE_REQUESTS = 16;
const PRESTART_EVENT_TYPES: Readonly<Partial<Record<RuntimeMessage['type'], true>>> = {
  ready: true,
  'cell-started': true,
  'cell-finished': true,
  'cell-failed': true,
  'run-finished': true,
  uncaught: true
};
const PRESTART_MARKER = '_typerion_prestart_probe';
const WHEEL_PACKAGES = {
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
} satisfies NonNullable<Extract<RunCell, {language: 'python'}>['packages']>;
const WHEEL_SOURCE = `import builtins
from dataclasses import dataclass
from dacite import from_dict
@dataclass
class Orbit:
    answer: int
answer = from_dict(Orbit, {'answer': 42}).answer
builtins.${PRESTART_MARKER} = answer
__all__ = ['answer']`;
const WHEEL_REUSE_SOURCE = `import builtins
from dataclasses import dataclass
from dacite import from_dict
assert builtins.${PRESTART_MARKER} == 42
@dataclass
class Orbit:
    answer: int
answer = from_dict(Orbit, {'answer': 43}).answer
__all__ = ['answer']`;
const UNPINNED_SOURCE = `import builtins
from importlib.util import find_spec
assert not hasattr(builtins, '${PRESTART_MARKER}')
assert find_spec('dacite') is None
answer = 44
__all__ = ['answer']`;

/**
 * The prestart's own bound on waiting for an idle moment. A busy page may never idle, and an idle
 * callback asked for after the prestart's, with the same bound, still runs after it.
 */
const IDLE_BOUND_MS = 3000;

/*
 * Tests.
 */

afterEach(() => {
  Reflect.deleteProperty(navigator, 'connection');
  vi.restoreAllMocks();
});

test('a fast connection starts Python once, when a cell that needs it is near', async () => {
  setConnection(FAST);
  const onPreload = vi.fn();
  const screen = await render(<Article cells={PYTHON_CELLS} onPreload={onPreload} />);
  await settleWatch();
  await expect.poll(() => onPreload.mock.calls.length).toBe(1);
  await screen.rerender(<Article cells={[...PYTHON_CELLS]} onPreload={onPreload} />);
  await settleWatch();

  expect(onPreload).toHaveBeenCalledOnce();
});

test('Lua prestarts only after a real Lua cell exists', async () => {
  setConnection(FAST);
  const onPreload = vi.fn();
  const noLua = [cell('source', 'ts', 'export const name = "Lua";')];
  const screen = await render(<Article language="lua" cells={noLua} onPreload={onPreload} />);
  await settleWatch();
  expect(onPreload).not.toHaveBeenCalled();
  await screen.rerender(
    <Article language="lua" cells={[cell('source', 'lua', 'return {answer=42}')]} onPreload={onPreload} />
  );
  await expect.poll(() => onPreload.mock.calls.length).toBe(1);
  expect(onPreload).toHaveBeenCalledWith('lua');
});

test('a nearby TypeScript cell that imports Python schedules prestart', async () => {
  setConnection(FAST);
  const onPreload = vi.fn();
  const cells = [cell('fit', 'ts', "import {answer} from 'typerion:lab/fits';")];
  const imports: ReaderImports = {
    imports: {},
    importsByCell: {fit: ['typerion:lab/fits']},
    modules: [],
    notebooks: [
      {
        specifier: 'typerion:lab/fits',
        sha256: '0'.repeat(64),
        entryModule: 'typerion:lab/fits/cell',
        cells: [
          {
            module: 'typerion:lab/fits/cell',
            cell: {name: 'cell'},
            language: 'python',
            source: 'answer = 42',
            imports: []
          }
        ],
        imports: {},
        moduleUrlByPackage: {}
      }
    ]
  };
  await render(<Article cells={cells} imports={imports} onPreload={onPreload} />);
  await settleWatch();

  expect(onPreload).toHaveBeenCalledOnce();
});

test.each([
  {why: 'a connection saving data', connection: {effectiveType: '4g', saveData: true}},
  {why: 'a slow connection', connection: {effectiveType: '3g', saveData: false}},
  {why: 'a browser that does not say', connection: undefined}
] satisfies {why: string; connection: Connection}[])(
  '$why never starts Python uninvited',
  async ({connection}) => {
    setConnection(connection);
    const onPreload = vi.fn();
    await render(<Article cells={PYTHON_CELLS} onPreload={onPreload} />);
    await settleWatch();

    expect(onPreload).not.toHaveBeenCalled();
  }
);

test.each([
  {why: 'TypeScript alone', cells: [cell('alone', 'ts', 'export const b = 2;')]},
  {why: 'R alone', cells: [cell('alone', 'r', 'answer <- 2')]},
  {
    why: 'a constants set',
    cells: [cell('light', 'ts', "import {speedOfLight} from 'typerion:constants/physics';")]
  }
])('$why never starts Python', async ({cells}) => {
  setConnection(FAST);
  const onPreload = vi.fn();
  const imports: ReaderImports = {
    imports: {},
    importsByCell: {light: ['typerion:constants/physics']},
    modules: [],
    notebooks: []
  };
  await render(<Article cells={cells} imports={imports} onPreload={onPreload} />);
  await settleWatch();

  expect(onPreload).not.toHaveBeenCalled();
});

test('a Python section outside the three-screen margin waits until it nears', async () => {
  setConnection(FAST);
  const onPreload = vi.fn();
  const screen = await render(<Article cells={PYTHON_CELLS} onPreload={onPreload} distance="far" />);
  await settleWatch();
  expect(onPreload).not.toHaveBeenCalled();

  await screen.rerender(<Article cells={PYTHON_CELLS} onPreload={onPreload} />);
  await settleWatch();
  await expect.poll(() => onPreload.mock.calls.length).toBe(1);
});

test('three screens measures height on a wide viewport and follows a resize', async () => {
  setConnection(FAST);
  await page.viewport(1280, 400);
  onTestFinished(() => page.viewport(800, 600));
  const onPreload = vi.fn();
  await render(<Article cells={PYTHON_CELLS} onPreload={onPreload} distance="fourScreens" />);
  await settleWatch();
  expect(onPreload).not.toHaveBeenCalled();

  await page.viewport(1280, 800);
  await settleWatch();
  await expect.poll(() => onPreload.mock.calls.length).toBe(1);
});

test('page load precedes prestart and unmount cancels its pending idle callback', async () => {
  setConnection(FAST);
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  const requestIdle = vi.spyOn(window, 'requestIdleCallback').mockReturnValue(PENDING_IDLE_HANDLE);
  const cancelIdle = vi.spyOn(window, 'cancelIdleCallback').mockImplementation(() => undefined);
  const onPreload = vi.fn();
  const screen = await render(<Article cells={PYTHON_CELLS} onPreload={onPreload} />);
  await vi.dynamicImportSettled();
  expect(requestIdle).not.toHaveBeenCalled();

  window.dispatchEvent(new Event('load'));
  await vi.dynamicImportSettled();
  await expect.poll(() => requestIdle.mock.calls.length).toBe(1);
  await screen.unmount();

  expect(cancelIdle).toHaveBeenCalledWith(PENDING_IDLE_HANDLE);
  expect(onPreload).not.toHaveBeenCalled();
});

test('unmount before page load leaves no prestart work behind', async () => {
  setConnection(FAST);
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  const onPreload = vi.fn();
  const screen = await render(<Article cells={PYTHON_CELLS} onPreload={onPreload} />);
  await screen.unmount();
  window.dispatchEvent(new Event('load'));
  await settleWatch();

  expect(onPreload).not.toHaveBeenCalled();
});

test(
  'idle prestart shares the real interpreter with first wheel adoption and retires it when pins change',
  async ({onTestFailed}) => {
    setConnection(FAST);
    const phases = new Set<string>();
    const messages = new Map<RuntimeMessage['type'], RuntimeMessage>();
    const evidence: PrestartEvidence = {
      requests: undefined,
      scope: undefined,
      requestedRuntimeUrl: undefined,
      requestReadError: undefined
    };
    const readRequests = async (): Promise<readonly string[]> => {
      const requests = await commands.readPythonPrestart();
      evidence.requests = requests;
      return requests;
    };
    onTestFailed(async () => {
      try {
        await readRequests();
      } catch (error) {
        evidence.requestReadError = String(error);
      }
      console.error(
        'PYTHON_PRESTART_FAILURE',
        JSON.stringify({
          phases: [...phases],
          messages: [...messages.values()],
          scope: evidence.scope,
          requestedRuntimeUrl: evidence.requestedRuntimeUrl,
          requestCount: evidence.requests?.length,
          requests: evidence.requests?.slice(0, MAX_FAILURE_REQUESTS),
          requestReadError: evidence.requestReadError
        })
      );
    });
    phases.add('request observation');
    evidence.scope = await commands.watchPythonPrestart(PYTHON_CORE_FILES);
    onTestFinished(() => commands.stopPythonPrestart());
    phases.add('unrelated request');
    const noiseUrl = await commands.requestPythonPrestartNoise();
    const frame = document.createElement('iframe');
    document.body.append(frame);
    let result = createDeferred<RuntimeMessage>();
    let finished = createDeferred<RuntimeMessage>();
    const runtime = createRuntimeHost(
      frame,
      `http://prestart.localhost:${SANDBOX_PORT}`,
      message => {
        if (PRESTART_EVENT_TYPES[message.type] === true) {
          messages.set(message.type, message);
        }
        if (message.type === 'cell-finished' || message.type === 'cell-failed') {
          result.resolve(message);
        }
        if (message.type === 'run-finished') {
          finished.resolve(message);
        }
      },
      {theme: 'light', readDataFile: async () => ({kind: 'refused', message: 'No notebook files.'})}
    );
    onTestFinished(() => {
      runtime.dispose();
      frame.remove();
    });
    runtime.run(
      [{name: 'orbits', language: 'python', source: "answer = 6 * 7\n__all__ = ['answer']"}],
      undefined,
      {heldCells: ['orbits']}
    );
    phases.add('held manifest admitted');
    await finished.promise;
    const preload = vi.fn(() => runtime.preloadEngine('python'));
    evidence.requestedRuntimeUrl = frame.src;
    phases.add('render');
    await render(<Article cells={PYTHON_CELLS} onPreload={preload} />);
    phases.add('watch readiness');
    await settleWatch();
    phases.add('preload callback');
    await expect.poll(() => preload.mock.calls.length).toBe(1);
    phases.add('interpreter requests');
    await expect
      .poll(async () => readPythonFiles(await readRequests()), {timeout: RUNTIME_TIMEOUT_MS})
      .toEqual([...PYTHON_CORE_FILES].toSorted());
    const preloadUrls = await readRequests();
    const lockUrl = preloadUrls.find(url => new URL(url).pathname.endsWith('/pyodide-lock.json'));
    if (lockUrl === undefined) {
      throw new Error('The interpreter preload did not request its pinned lockfile.');
    }
    phases.add('sibling page request');
    await commands.requestPythonPrestartSibling(lockUrl);
    phases.add('own requests after sibling');
    expect(readPythonFiles(await readRequests())).toEqual([...PYTHON_CORE_FILES].toSorted());
    expect(messages.has('cell-started')).toBe(false);
    phases.add('first wheel manifest adopted after interpreter preload');
    finished = createDeferred<RuntimeMessage>();
    const firstWheelRun = runtime.run(
      [{name: 'orbits', language: 'python', source: WHEEL_SOURCE, packages: WHEEL_PACKAGES}],
      undefined,
      {heldCells: ['orbits'], execute: []}
    );
    expect(await finished.promise).toMatchObject({type: 'run-finished', runId: firstWheelRun});
    expect(messages.has('cell-started')).toBe(false);
    phases.add('first pinned wheel body');
    runtime.startCells(['orbits']);

    expect(await result.promise).toMatchObject({
      type: 'cell-finished',
      name: 'orbits',
      runId: firstWheelRun,
      exports: [{name: 'answer', preview: '42'}]
    });
    expect(readPythonFiles(await readRequests())).toEqual([...PYTHON_CORE_FILES].toSorted());

    phases.add('same wheel keeps the real interpreter');
    result = createDeferred<RuntimeMessage>();
    finished = createDeferred<RuntimeMessage>();
    const reusedRun = runtime.run([
      {name: 'orbits', language: 'python', source: WHEEL_REUSE_SOURCE, packages: WHEEL_PACKAGES}
    ]);
    expect(await result.promise).toMatchObject({
      type: 'cell-finished',
      name: 'orbits',
      runId: reusedRun,
      exports: [{name: 'answer', preview: '43'}]
    });
    await finished.promise;
    expect(readPythonFiles(await readRequests())).toEqual([...PYTHON_CORE_FILES].toSorted());

    phases.add('removing the wheel resets package-owned state');
    result = createDeferred<RuntimeMessage>();
    finished = createDeferred<RuntimeMessage>();
    const changedRun = runtime.run([
      {
        name: 'orbits',
        language: 'python',
        source: UNPINNED_SOURCE,
        packages: {wheels: [], modules: [], pyodide: []}
      }
    ]);
    expect(await result.promise).toMatchObject({
      type: 'cell-finished',
      name: 'orbits',
      runId: changedRun,
      exports: [{name: 'answer', preview: '44'}]
    });
    await finished.promise;
    expect((await readRequests()).includes(noiseUrl)).toBe(false);
  },
  RUNTIME_TIMEOUT_MS
);

/*
 * Helpers.
 */

function Article({
  cells,
  imports,
  onPreload,
  distance = 'near',
  language = 'python'
}: {
  cells: readonly ArticleCell[];
  imports?: ReaderImports;
  onPreload: () => void;
  distance?: 'near' | 'far' | 'fourScreens';
  language?: 'python' | 'lua';
}) {
  const root = useRef<HTMLElement>(null);
  const heights = {near: 0, far: '1000vh', fourScreens: '2000px'};
  useEnginePrestart(language, root, cells, imports, onPreload, 0);
  return (
    <article ref={root}>
      <div style={{height: heights[distance]}} />
      {cells.map(({id, cell: {name}}) => (
        <section key={id} data-reader-section data-reader-id={id} data-cell={name}>
          {name}
        </section>
      ))}
    </article>
  );
}

function cell(name: string, language: ArticleCell['cell']['language'], source: string): ArticleCell {
  return {id: name, cell: {name, language, source}};
}

/** @sideEffect Sets the browser's connection report. */
function setConnection(connection: Connection): void {
  Object.defineProperty(navigator, 'connection', {value: connection, configurable: true});
}

/** @sideEffect Settles the real lazy import, intersection delivery and idle work, without a fixed sleep. */
async function settleWatch(): Promise<void> {
  await vi.dynamicImportSettled();
  const frames = createDeferred<void>();
  requestAnimationFrame(() => requestAnimationFrame(() => frames.resolve()));
  await frames.promise;
  const idle = createDeferred<void>();
  requestIdleCallback(() => idle.resolve(), {timeout: IDLE_BOUND_MS});
  await idle.promise;
}

function readPythonFiles(urls: readonly string[]): readonly string[] {
  return urls.map(url => new URL(url).pathname.split('/').at(-1)!).toSorted();
}
