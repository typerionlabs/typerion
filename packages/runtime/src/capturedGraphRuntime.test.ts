import {afterEach, describe, expect, inject, test} from 'vite-plus/test';

import {computeFrameUrl, computeViewFrameName, FRAME_SANDBOX} from '#/frames.ts';
import {
  disposers,
  readCapturedGraphFixture,
  readExport,
  runCapturedGraph,
  SANDBOX_ORIGIN,
  startRuntime
} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
import type {RunDependencies} from '#/schemas/capturedGraph.ts';
import type {RuntimeMessage} from '#/schemas/messages.ts';

/** Pyodide and webR each load on a lane's first cell, which takes far longer than a JavaScript cell. */
const NATIVE_TIMEOUT_MS = 180_000;

afterEach(() => {
  for (const dispose of disposers) {
    dispose();
  }
  disposers.length = 0;
});

describe('captured notebook imports', () => {
  test('a control an imported function makes belongs to the running cell that called it, even after an await', async () => {
    const {messages} = await runControlGraph();

    const afterAwait = readFinished(messages, 'after-await');
    expect(afterAwait?.controls.map(control => control.label)).toEqual(['Amount']);
    expect(messages.flatMap(message => readExport(message, 'after-await', 'seen') ?? [])).toEqual(['5']);
    expect(messages.filter(message => message.type === 'cell-failed')).toEqual([]);
  });

  test("a root cell's own control made from its callback still refuses while another cell's body is open", async () => {
    const {runtime} = await runControlGraph();

    const log = await waitForLog(runtime, 'late-root');

    expect(log).toContain('cell:late-root has finished. Make it at the top of the cell.');
  });

  test('an imported function called from a callback with no cell running refuses, naming the import as written', async () => {
    const {runtime} = await runControlGraph();

    const log = await waitForLog(runtime, 'late-import');

    expect(log).toBe(
      'Error: A control is made as a cell runs, and no cell is running now. Call the function from typerion:@runtime/a while a cell runs, not from a callback.'
    );
    expect(log).not.toMatch(/_\/|[0-9a-f]{12}/);
  });

  // Known: code still running for a cell that finished or was stopped, such as its callback, that calls
  // an imported function while another cell's body awaits makes the control in that body, since the
  // browser can't tell which cell's code is calling.
  test("known: an imported function called from a finished cell's callback lands in the body that is open", async () => {
    const {messages} = await runControlGraph();

    expect(readFinished(messages, 'slow')?.controls.map(control => control.label)).toEqual(['Amount']);
  });

  test('runs transitive pinned publications with shared function identity', async () => {
    const runtime = startRuntime();
    const messages = await runCapturedGraph(runtime);
    const fixture = readCapturedGraphFixture();
    expect(
      messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    expect(messages.flatMap(message => readExport(message, 'root', 'answer') ?? [])).toEqual(['42']);
    expect(messages.flatMap(message => readExport(message, 'root', 'sameNamed') ?? [])).toEqual(['true']);
    expect(messages.flatMap(message => readExport(message, 'root', 'sameDefault') ?? [])).toEqual(['true']);
    const starts = messages.flatMap(message => (message.type === 'cell-started' ? [message.name] : []));
    const entries = fixture.dependencies.notebooks.map(owner => owner.entryModule);
    expect(starts.filter(name => entries.includes(name))).toEqual([]);
  });

  test.each([
    {
      reads: 'a Python cell beside it',
      language: 'python',
      specifier: 'typerion:lab/fits',
      baseJavascript: undefined,
      base: 'base = 250\n__all__ = ["base"]\n',
      fits: 'from cell.base import base\npeak = base * 2\n__all__ = ["peak"]\n',
      reader: 'from typerion.lab.fits import peak\ntwice = peak * 2\n__all__ = ["twice"]\n',
      own: 'base = 1\n__all__ = ["base"]\n',
      both: 'from typerion.lab.fits import peak\nfrom cell.base import base\ntotal = peak + base\n__all__ = ["total"]\n'
    },
    {
      reads: 'an R cell beside it',
      language: 'r',
      specifier: 'typerion:lab/rfits',
      baseJavascript: undefined,
      base: "#' @export\nbase <- 250\n",
      fits: "#' @export\npeak <- cell.base::base * 2\n",
      reader: "#' @export\ntwice <- typerion.lab.rfits::peak * 2\n",
      own: "#' @export\nbase <- 1\n",
      both: "#' @export\ntotal <- typerion.lab.rfits::peak + cell.base::base\n"
    },
    {
      reads: 'a TypeScript cell beside it',
      language: 'r',
      specifier: 'typerion:lab/tsfits',
      baseJavascript: 'export const base = 250;',
      base: '',
      fits: "#' @export\npeak <- cell.base::base * 2\n",
      reader: "#' @export\ntwice <- typerion.lab.tsfits::peak * 2\n",
      own: "#' @export\nbase <- 1\n",
      both: "#' @export\ntotal <- typerion.lab.tsfits::peak + cell.base::base\n"
    }
  ] as const)(
    "a $language cell reads an imported notebook's $language exports cell, which reads $reads named as one of its own, and loses it once the import is gone",
    async ({language, specifier, baseJavascript, base, fits, reader, own, both}) => {
      const runtime = startRuntime();
      const prefix = `typerion:_/${'b'.repeat(64)}/${specifier.slice('typerion:'.length)}`;
      const baseModules = readBaseModules(`${prefix}/base`, baseJavascript);
      const baseCell = readBaseCell(`${prefix}/base`, baseJavascript, language, base);
      const dependencies: RunDependencies = {
        imports: {[specifier]: `${prefix}/_exports`},
        importsByCell: {reader: [specifier], base: [], both: ['cell:base', specifier]},
        modules: [
          {
            specifier: `${prefix}/_exports`,
            javascript: `export * from '${prefix}/fits';`,
            imports: [`${prefix}/fits`]
          },
          ...baseModules
        ],
        notebooks: [
          {
            specifier,
            sha256: 'b'.repeat(64),
            entryModule: `${prefix}/_exports`,
            cells: [
              baseCell,
              {module: `${prefix}/fits`, cell: {name: 'fits'}, language, source: fits, imports: ['cell:base']}
            ],
            imports: {},
            moduleUrlByPackage: {}
          }
        ]
      };
      const boundary = runtime.messages.length;
      // This notebook's own `base` runs first, so the imported cell's `cell.base` meets it.
      const cells = [
        {name: 'base', language, source: own},
        {name: 'reader', language, source: reader},
        {name: 'both', language, source: both}
      ];
      const runId = runtime.host.run(cells, new Map(), {dependencies});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const messages = runtime.messages.slice(boundary);

      expect(messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      expect(messages.flatMap(message => readExport(message, 'reader', 'twice') ?? [])).toEqual(['1000']);
      expect(messages.flatMap(message => readExport(message, 'both', 'total') ?? [])).toEqual(['501']);

      const dropped = runtime.host.run([{name: 'reader', language, source: reader}], new Map());
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === dropped);
      const after = runtime.messages.filter(message => 'runId' in message && message.runId === dropped);
      expect(after.filter(message => message.type === 'cell-failed').map(message => message.name)).toEqual([
        'reader'
      ]);
    },
    NATIVE_TIMEOUT_MS
  );

  test('separates equal cell names and replaces only the pinned snapshot', async () => {
    const runtime = startRuntime();
    const fixtures = inject('replacementGraphFixtures');
    const [before, after] = fixtures;
    const boundary = runtime.messages.length;
    const first = runtime.host.run(before.cells, new Map(Object.entries(before.packages)), {
      dependencies: before.dependencies
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === first);
    const firstMessages = runtime.messages.slice(boundary);
    expect(firstMessages.flatMap(message => readExport(message, 'root', 'total') ?? [])).toEqual(['13']);
    const ids = before.dependencies.notebooks.flatMap(owner => owner.cells.map(cell => cell.module));
    expect(
      firstMessages.filter(message => message.type === 'cell-started' && ids.includes(message.name))
    ).toHaveLength(2);

    const nextBoundary = runtime.messages.length;
    const second = runtime.host.run(after.cells, new Map(Object.entries(after.packages)), {
      dependencies: after.dependencies
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === second);
    const secondMessages = runtime.messages.slice(nextBoundary);
    expect(secondMessages.flatMap(message => readExport(message, 'root', 'total') ?? [])).toEqual(['23']);
    expect(
      secondMessages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
  });

  test('starts a held shared dependency once for two separately requested roots', async () => {
    const runtime = startRuntime();
    const [fixture] = inject('replacementGraphFixtures');
    const sharedOwner = fixture.dependencies.notebooks.find(
      owner => owner.specifier === 'typerion:@runtime/a'
    );
    expect(sharedOwner).toBeDefined();
    const shared = sharedOwner?.cells[0]?.module;
    expect(shared).toBeDefined();
    const runId = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
      dependencies: fixture.dependencies,
      heldCells: ['root', 'left', 'right']
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    const boundary = runtime.messages.length;
    runtime.host.startCells(['left']);
    await runtime.waitFor(
      message => message.type === 'cell-finished' && message.runId === runId && message.name === 'left'
    );
    runtime.host.startCells(['right']);
    await runtime.waitFor(
      message => message.type === 'cell-finished' && message.runId === runId && message.name === 'right'
    );
    const started = runtime.messages
      .slice(boundary)
      .flatMap(message => (message.type === 'cell-started' && message.runId === runId ? [message.name] : []));
    expect(started.filter(name => name === shared)).toHaveLength(1);
    expect(
      runtime.messages.slice(boundary).flatMap(message => readExport(message, 'right', 'right') ?? [])
    ).toEqual(['10']);
  });

  test('reruns a publication SQL query when its real input changes', async () => {
    const runtime = startRuntime();
    const fixture = inject('sqlGraphFixture');
    const child = fixture.dependencies.notebooks.find(owner => owner.specifier === 'typerion:@runtime/a');
    const stable = fixture.dependencies.notebooks.find(owner => owner.specifier === 'typerion:@runtime/b');
    const control = child?.cells.find(cell => cell.cell.name === 'controls')?.module;
    const stableCell = stable?.cells.find(cell => cell.cell.name === 'stable')?.module;
    if (control === undefined || stableCell === undefined) {
      throw new Error('The compiled SQL fixture omitted a dependency cell.');
    }
    const runId = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
      dependencies: fixture.dependencies
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    expect(runtime.messages.flatMap(message => readExport(message, 'root', 'values') ?? [])).toEqual([
      '"1,3"'
    ]);
    const boundary = runtime.messages.length;
    runtime.host.setControl(control, 0, 2);
    await runtime.waitFor(
      message =>
        'runId' in message && message.runId === runId && readExport(message, 'root', 'values') === '"3"'
    );
    const rerun = runtime.messages.slice(boundary);
    expect(rerun.flatMap(message => readExport(message, 'root', 'same') ?? [])).toEqual(['true']);
    expect(rerun.filter(message => message.type === 'cell-started' && message.name === stableCell)).toEqual(
      []
    );
  });

  test('uses each React owner and rejects a missing child prerequisite', async () => {
    const fixture = inject('reactGraphFixture');
    const child = fixture.dependencies.notebooks[0]?.cells.find(cell => cell.cell.name === 'child')?.module;
    if (child === undefined) {
      throw new Error('The compiled React fixture omitted its child cell.');
    }
    const childVersion = await readPinnedReactVersion(
      fixture.dependencies.notebooks[0]?.moduleUrlByPackage.react
    );
    const rootVersion = await readPinnedReactVersion(fixture.packages.react);
    for (const name of ['root', child]) {
      const frame = document.createElement('iframe');
      frame.name = computeViewFrameName(name);
      frame.setAttribute('sandbox', FRAME_SANDBOX);
      frame.src = computeFrameUrl('view', SANDBOX_ORIGIN, {
        appOrigin: window.location.origin,
        theme: 'light'
      });
      const loaded = new Promise(resolve => frame.addEventListener('load', resolve, {once: true}));
      document.body.append(frame);
      disposers.push(() => frame.remove());
      await loaded;
    }
    const runtime = startRuntime();
    const runId = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
      dependencies: fixture.dependencies
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    expect(runtime.messages.flatMap(message => readExport(message, 'root', 'childVersion') ?? [])).toEqual([
      JSON.stringify(childVersion)
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'root', 'rootVersion') ?? [])).toEqual([
      JSON.stringify(rootVersion)
    ]);
    await runtime.waitFor(
      message =>
        message.type === 'cell-log' &&
        message.name === child &&
        message.entries.some(entry => entry.text === `child hook ${childVersion}`)
    );
    await runtime.waitFor(
      message =>
        message.type === 'cell-log' &&
        message.name === 'root' &&
        message.entries.some(entry => entry.text === `root hook ${rootVersion}`)
    );

    const missing = {
      ...fixture.dependencies,
      notebooks: fixture.dependencies.notebooks.map(owner => ({
        ...owner,
        moduleUrlByPackage: Object.fromEntries(
          Object.entries(owner.moduleUrlByPackage).filter(([name]) => name !== 'react-dom/client')
        )
      }))
    };
    const second = startRuntime();
    const failedRun = second.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
      dependencies: missing
    });
    await second.waitFor(message => message.type === 'run-finished' && message.runId === failedRun);
    expect(
      second.messages.some(
        message => message.type === 'cell-failed' && message.runId === failedRun && message.name === child
      )
    ).toBe(true);
  }, 60_000);

  test('retires queued starts and ignores a late publication result after replacement', async () => {
    const runtime = startRuntime();
    const [fixture, replacement] = inject('replacementGraphFixtures');
    const queued = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
      dependencies: fixture.dependencies,
      heldCells: ['root', 'left', 'right']
    });
    runtime.host.startCells(['left']);
    runtime.host.dropCells(['left']);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === queued);
    expect(
      runtime.messages.some(
        message => message.type === 'cell-started' && message.runId === queued && message.name === 'left'
      )
    ).toBe(false);

    const delayed = inject('asyncGraphFixture');
    const waiting = new Promise<void>(resolve => {
      const receive = (event: MessageEvent): void => {
        if (
          event.source === runtime.frame.contentWindow &&
          event.origin === SANDBOX_ORIGIN &&
          event.data === 'captured-fixture-waiting'
        ) {
          window.removeEventListener('message', receive);
          resolve();
        }
      };
      window.addEventListener('message', receive);
      disposers.push(() => window.removeEventListener('message', receive));
    });
    const old = runtime.host.run(delayed.cells, new Map(Object.entries(delayed.packages)), {
      dependencies: delayed.dependencies
    });
    await waiting;
    runtime.host.dropCells(['root']);
    const boundary = runtime.messages.length;
    const next = runtime.host.run(replacement.cells, new Map(Object.entries(replacement.packages)), {
      dependencies: replacement.dependencies
    });
    runtime.frame.contentWindow?.postMessage('release-captured-fixture', SANDBOX_ORIGIN);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === next);
    const later = runtime.messages.slice(boundary);
    expect(later.some(message => message.type === 'cell-finished' && message.runId === old)).toBe(false);
    expect(later.flatMap(message => readExport(message, 'root', 'total') ?? [])).toEqual(['23']);
  });

  test('captured review: releases standalone constants only after their last consumer drops', async () => {
    const runtime = startRuntime();
    const specifier = 'typerion:milo/constants';
    const source = `import {url} from '${specifier}'; export {url};`;
    const cells = [
      {name: 'left', javascript: source},
      {name: 'right', javascript: source},
      {
        name: 'probe',
        javascript: `
globalThis.addEventListener('message', async event => {
  if (event.data?.kind !== 'probe-captured-blob') { return; }
  const port = event.ports[0];
  try {
    const response = await fetch(event.data.url);
    port.postMessage(response.ok);
  } catch {
    port.postMessage(false);
  } finally {
    port.close();
  }
});
`
      }
    ];
    const dependencies: RunDependencies = {
      imports: {[specifier]: specifier},
      importsByCell: {left: [specifier], right: [specifier], probe: []},
      modules: [{specifier, javascript: 'export const url = import.meta.url;', imports: []}],
      notebooks: []
    };
    const runId = runtime.host.run(cells, undefined, {dependencies});
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    const url = readModuleUrl(runtime, 'left');
    expect(readModuleUrl(runtime, 'right')).toBe(url);
    expect(await checkCapturedBlob(runtime, url)).toBe(true);

    runtime.host.dropCells(['left']);
    expect(await checkCapturedBlob(runtime, url)).toBe(true);
    runtime.host.dropCells(['right']);
    expect(await checkCapturedBlob(runtime, url)).toBe(false);
  });
});

/*
 * Helpers.
 */

/** @sideEffect Starts a runtime and runs the control graph to its end. */
async function runControlGraph(): Promise<{
  readonly runtime: Runtime;
  readonly messages: readonly RuntimeMessage[];
}> {
  const runtime = startRuntime();
  const fixture = inject('controlGraphFixture');
  const runId = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
    dependencies: fixture.dependencies
  });
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  return {runtime, messages: runtime.messages};
}

function readFinished(
  messages: readonly RuntimeMessage[],
  cellName: string
): Extract<RuntimeMessage, {type: 'cell-finished'}> | undefined {
  return messages.findLast(
    (message): message is Extract<RuntimeMessage, {type: 'cell-finished'}> =>
      message.type === 'cell-finished' && message.name === cellName
  );
}

/** @sideEffect Waits for the cell's log, which its callback writes after its run. */
async function waitForLog(runtime: Runtime, cellName: string): Promise<string | undefined> {
  const message = await runtime.waitFor(
    candidate => candidate.type === 'cell-log' && candidate.name === cellName
  );
  return message.type === 'cell-log' ? message.entries.map(entry => entry.text).join('\n') : undefined;
}

/** @sideEffect Loads the exact pinned provider so its internal version wording is not a test contract. */
async function readPinnedReactVersion(url: string | undefined): Promise<string> {
  if (url === undefined) {
    throw new Error('The compiled fixture has no pinned React provider.');
  }
  const namespace = await import(/* @vite-ignore */ url);
  const version: unknown = namespace.version;
  if (typeof version !== 'string') {
    throw new Error('The pinned React provider does not export its version.');
  }
  return version;
}

function readModuleUrl(runtime: Runtime, cellName: string): string {
  const preview = runtime.messages.flatMap(message => readExport(message, cellName, 'url') ?? [])[0];
  if (preview === undefined) {
    throw new Error(`Cell ${cellName} did not expose its imported module's URL.`);
  }
  const url: unknown = JSON.parse(preview);
  if (typeof url !== 'string') {
    throw new Error(`Cell ${cellName} did not expose a string module URL.`);
  }
  return url;
}

/** @sideEffect Asks an independent notebook cell to fetch a real sandbox-owned Blob URL. */
async function checkCapturedBlob(runtime: Runtime, url: string): Promise<boolean> {
  const channel = new MessageChannel();
  try {
    const result = new Promise<boolean>((resolve, reject) => {
      channel.port1.onmessage = event => {
        if (typeof event.data !== 'boolean') {
          reject(new Error('The notebook probe did not return a fetch result.'));
          return;
        }
        resolve(event.data);
      };
      channel.port1.onmessageerror = () => reject(new Error('The notebook probe response was unreadable.'));
    });
    const target = runtime.frame.contentWindow;
    if (target === null) {
      throw new Error('The notebook runtime frame has no window.');
    }
    target.postMessage({kind: 'probe-captured-blob', url}, SANDBOX_ORIGIN, [channel.port2]);
    return await result;
  } finally {
    channel.port1.close();
    channel.port2.close();
  }
}

/** The imported notebook's `base` as a compiled module, when it's a TypeScript cell. */
function readBaseModules(module: string, javascript: string | undefined): RunDependencies['modules'] {
  if (javascript === undefined) {
    return [];
  }
  return [{specifier: module, javascript, imports: []}];
}

/** The imported notebook's `base`: a TypeScript cell, or a cell in `language` that runs `source`. */
function readBaseCell(
  module: string,
  javascript: string | undefined,
  language: 'python' | 'r',
  source: string
): RunDependencies['notebooks'][number]['cells'][number] {
  if (javascript !== undefined) {
    return {module, cell: {name: 'base'}};
  }
  return {module, cell: {name: 'base'}, language, source, imports: []};
}
