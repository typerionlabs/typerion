import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {afterEach, beforeAll, describe, expect, it, vi} from 'vite-plus/test';

import {createCheckerClient} from '#/checkerClient.ts';
import type {NotebookChecker} from '#/checkerClient.ts';
import {serveNotebookChecker} from '#/checkerService.ts';
import type {CompileTools} from '#/compileTools.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import {loadCompileTools} from '#/node.ts';
import type {CheckerPort, CheckerReply, CheckerRequest, CheckerWorker} from '#/types/checker.ts';
import type {DependencyResolver} from '#/types/compile.ts';

/*
 * Types.
 */

// A worker that answers only when a test makes it, and that a test kills or stops by hand.
type SilentWorker = CheckerWorker & {
  readonly sent: readonly CheckerRequest[];
  readonly reply: (reply: CheckerReply) => void;
  readonly die: () => void;
  readonly isTerminated: () => boolean;
};

/*
 * Constants.
 */

const NOTEBOOK = readNotebook(`---
typerion: 1
title: 'Checked in a worker'
summary: ''
---

\`\`\`ts {#speed}
import {speedOfLight} from 'typerion:physics/constants';

export const doubled: number = speedOfLight * 2;
\`\`\`
`);

const MARKDOWN = readNotebook(`---
typerion: 1
title: 'Asked through the worker'
summary: ''
---

\`\`\`ts {#calc}
export const period = 365.25;
\`\`\`

<!-- cell text -->
🧭 A year lasts \${cell.calc.period} days.
`);

const COMPLETION_REGIONS = readNotebook(`---
typerion: 1
title: 'Completion region replacement'
summary: ''
---

\`\`\`ts {#calc}
/** Original orbital period. */
export const period = 365.25;
\`\`\`

\`\`\`ts {#mars}
/** Inserted destination period. */
export const period = 687;
\`\`\`

<!-- cell text -->
Draft.
`);

const AT = {notebook: NOTEBOOK, cell: 'speed', offset: NOTEBOOK.cells[0]?.source.indexOf('doubled') ?? 0};

const HOVERED = {from: 0, to: 0, markdown: 'const doubled: number'};

const resolveConstants: DependencyResolver = () =>
  Promise.resolve({kind: 'found', source: 'export const speedOfLight = 299_792_458;\n'});

/*
 * Tests.
 */

describe('createCheckerClient', () => {
  // `let` because the compiler loads once for the suite, and each test closes its checker.
  let tools: CompileTools;
  let checker: NotebookChecker | undefined;

  beforeAll(async () => {
    tools = await loadCompileTools({fetch: createFakeFetch({})});
  });

  afterEach(() => {
    checker?.dispose();
    checker = undefined;
  });

  it("checks in the worker, and asks the page's resolver for the nodes a notebook imports", async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);

    const outcome = await checker.check(NOTEBOOK);

    expect(outcome.kind === 'checked' ? outcome.result.problems : outcome).toEqual([]);
  });

  it("fails a node's import in the resolver's words when the resolver throws", async () => {
    const throwing: DependencyResolver = () => Promise.reject(new Error('The library is offline.'));
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), throwing);

    const outcome = await checker.check(NOTEBOOK);

    expect(
      outcome.kind === 'checked' ? outcome.result.problems.map(problem => problem.message) : outcome
    ).toEqual(["Couldn't load typerion:physics/constants: The library is offline."]);
  });

  it('answers a check whose compilers failed to load as crashed, and loads them again for the next', async () => {
    const loads = [() => Promise.reject(new Error('tsrs.wasm answered 503.')), () => Promise.resolve(tools)];
    const worker = startChannelWorker(() =>
      (loads.shift() ?? (() => Promise.reject(new Error('Loaded too often.'))))()
    );
    checker = createCheckerClient(() => worker, resolveConstants);

    const first = await checker.check(NOTEBOOK);
    const second = await checker.check(NOTEBOOK);

    expect(first).toEqual({kind: 'crashed', message: 'tsrs.wasm answered 503.'});
    expect(second.kind).toBe('checked');
  });

  it('settles a check held by a worker that died, and starts a new worker for the next', async () => {
    const silent = createSilentWorker();
    const workers: CheckerWorker[] = [silent, startChannelWorker(() => Promise.resolve(tools))];
    checker = createCheckerClient(() => workers.shift() ?? silent, resolveConstants);

    const held = checker.check(NOTEBOOK);
    silent.die();

    expect(await held).toEqual({
      kind: 'crashed',
      message: 'The checker stopped unexpectedly. The next check starts it again.'
    });
    expect((await checker.check(NOTEBOOK)).kind).toBe('checked');
  });

  it("fails a node's import when the resolver's answer can't be sent to the worker", async () => {
    const unsendable: DependencyResolver = () =>
      Promise.resolve({kind: 'found', source: 'export const speedOfLight = 1;', toString: () => ''} as never);
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), unsendable);

    const outcome = await checker.check(NOTEBOOK);

    expect(
      outcome.kind === 'checked' ? outcome.result.problems.map(problem => problem.code) : outcome
    ).toEqual(['dependency-failed']);
  });

  it('gives up on a check the worker never answers, and stops the worker', async () => {
    vi.useFakeTimers();
    try {
      const silent = createSilentWorker();
      const stuck = createCheckerClient(() => silent, resolveConstants);

      const held = stuck.check(NOTEBOOK);
      await vi.runAllTimersAsync();

      expect(await held).toEqual({
        kind: 'crashed',
        message: 'The checker made no progress for 60 s. The next check starts it again.'
      });
      expect(silent.isTerminated()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for a slow check for as long as the worker keeps making progress', async () => {
    vi.useFakeTimers();
    try {
      const silent = createSilentWorker();
      const slow = createCheckerClient(() => silent, resolveConstants);

      const held = slow.check(NOTEBOOK);
      for (let elapsed = 0; elapsed < 600_000; elapsed += 30_000) {
        await vi.advanceTimersByTimeAsync(30_000);
        silent.reply({kind: 'progress'});
      }
      silent.reply({kind: 'crashed', id: 0, message: 'Done at last.'});

      expect(await held).toEqual({kind: 'crashed', message: 'Done at last.'});
      expect(silent.isTerminated()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers a question in the worker, from the cells and the nodes the last check found', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    await checker.check(NOTEBOOK);

    const outcome = await checker.hover({...AT, offset: AT.offset + 1});

    expect(outcome.kind === 'answered' ? outcome.value?.markdown : outcome).toContain(
      'const doubled: number'
    );
  });

  it('answers a Markdown definition through the real worker service and native compiler', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const text = MARKDOWN.cells.find(cell => cell.name === 'text');
    const calc = MARKDOWN.cells.find(cell => cell.name === 'calc');
    if (text === undefined || calc === undefined) {
      throw new Error('Expected the authored text and calculation cells.');
    }
    const from = calc.source.indexOf('period');

    const outcome = await checker.definition({
      notebook: MARKDOWN,
      cell: text.name,
      offset: text.source.indexOf('period') + 1
    });

    expect(outcome).toEqual({
      kind: 'answered',
      value: [{kind: 'cell', cell: calc.name, from, to: from + 'period'.length}]
    });
  });

  it('resolves a real Markdown completion after its native item crosses the worker channel', async () => {
    checker = createCheckerClient(() => startChannelWorker(() => Promise.resolve(tools)), resolveConstants);
    const source = '🧭 A year lasts ${cell.calc.per';
    const notebook = {
      ...MARKDOWN,
      cells: MARKDOWN.cells.map(cell => (cell.name === 'text' ? {...cell, source} : cell))
    };
    const offered = await checker.complete({notebook, cell: 'text', offset: source.length});
    if (offered.kind !== 'answered') {
      throw new Error(`Expected a native Markdown completion, not ${offered.kind}.`);
    }
    const completion = offered.value?.items.find(item => item.label === 'period');
    if (completion === undefined) {
      throw new Error('Expected the native period completion.');
    }

    const resolved = await checker.resolveCompletion({notebook, cell: 'text'}, completion.item);

    expect(offered.value?.cellSource).toBe(source);
    expect(completion.edit).toEqual({
      from: source.length - 'per'.length,
      to: source.length,
      insert: 'period'
    });
    expect(resolved).toMatchObject({
      kind: 'answered',
      value: {cellSource: source, additionalEdits: []}
    });
  });

  it('review ownership refuses an old native completion after a same-length region is inserted', async () => {
    const client = createCheckerClient(
      () => startChannelWorker(() => Promise.resolve(tools)),
      resolveConstants
    );
    checker = client;
    const prefix = '🧭 Live ${cell.mars.period} then ';
    const originalFragment = '${cell.calc.pe';
    const source = prefix + originalFragment;
    const notebook = {
      ...COMPLETION_REGIONS,
      cells: COMPLETION_REGIONS.cells.map(cell => (cell.name === 'text' ? {...cell, source} : cell))
    };
    const original = await readPeriodCompletion(client, notebook, source.length);
    expect(
      await client.resolveCompletion({notebook, cell: 'text'}, structuredClone(original.item))
    ).toMatchObject({
      kind: 'answered',
      value: {documentation: expect.stringContaining('Original orbital period.')}
    });

    const insertedFragment = '${cell.mars.pe\n`opaque boundary` then ';
    const shiftedSource = prefix + insertedFragment + originalFragment;
    const shifted = {
      ...notebook,
      cells: notebook.cells.map(cell => (cell.name === 'text' ? {...cell, source: shiftedSource} : cell))
    };
    const inserted = await readPeriodCompletion(client, shifted, prefix.length + '${cell.mars.pe'.length);
    expect(
      await client.resolveCompletion({notebook: shifted, cell: 'text'}, structuredClone(inserted.item))
    ).toMatchObject({
      kind: 'answered',
      value: {documentation: expect.stringContaining('Inserted destination period.')}
    });

    const stale = await client.resolveCompletion(
      {notebook: shifted, cell: 'text'},
      structuredClone(original.item)
    );
    if (stale.kind === 'answered') {
      expect(stale.value.documentation).not.toEqual(expect.stringContaining('Inserted destination period.'));
    }
    expect(stale.kind).not.toBe('answered');

    const current = await readPeriodCompletion(client, shifted, shiftedSource.length);
    expect(
      await client.resolveCompletion({notebook: shifted, cell: 'text'}, structuredClone(current.item))
    ).toMatchObject({
      kind: 'answered',
      value: {documentation: expect.stringContaining('Original orbital period.')}
    });
  });

  it('sends the worker one question per feature at a time, cancelling each one a newer one replaces', async () => {
    const silent = createSilentWorker();
    checker = createCheckerClient(() => silent, resolveConstants);

    const asking = checker;
    const hovers = Array.from({length: 10}, (_, index) => asking.hover({...AT, offset: index}));
    const signatureHelp = asking.signatureHelp(AT);
    const [first, second] = silent.sent.map(request => (request.kind === 'ask' ? request.id : -1));
    silent.reply({kind: 'answered', id: first ?? -1, answer: {feature: 'hover', value: HOVERED}});
    const [, , last] = silent.sent;

    expect(await Promise.all(hovers.slice(0, -1))).toEqual(
      Array.from({length: 9}, () => ({kind: 'cancelled'}))
    );
    expect(silent.sent).toHaveLength(3);
    expect(second).toBeDefined();
    expect(last).toMatchObject({kind: 'ask', question: {feature: 'hover', offset: 9}});
    silent.reply({
      kind: 'answered',
      id: last?.kind === 'ask' ? last.id : -1,
      answer: {feature: 'hover', value: HOVERED}
    });
    silent.reply({kind: 'answered', id: second ?? -1, answer: {feature: 'signatureHelp', value: undefined}});
    expect(await hovers.at(-1)).toEqual({kind: 'answered', value: HOVERED});
    expect(await signatureHelp).toEqual({kind: 'answered', value: undefined});
  });

  it("cancels a question when the caller's signal aborts, and drops the worker's late answer", async () => {
    const silent = createSilentWorker();
    checker = createCheckerClient(() => silent, resolveConstants);
    const controller = new AbortController();

    const held = checker.hover(AT, {signal: controller.signal});
    controller.abort();
    const [asked] = silent.sent;
    silent.reply({
      kind: 'answered',
      id: asked?.kind === 'ask' ? asked.id : -1,
      answer: {feature: 'hover', value: HOVERED}
    });

    expect(await held).toEqual({kind: 'cancelled'});
  });

  it('settles the questions a dead worker held or had waiting, and sends none of them to the next worker', async () => {
    const silent = createSilentWorker();
    const startWorker = vi.fn(() => silent);
    checker = createCheckerClient(startWorker, resolveConstants);

    const hover = checker.hover(AT);
    const replaced = checker.complete(AT);
    const waiting = checker.complete({...AT, offset: 1});
    silent.die();

    const crashed = {
      kind: 'crashed',
      message: 'The checker stopped unexpectedly. The next check starts it again.'
    };
    expect(await hover).toEqual(crashed);
    expect(await replaced).toEqual({kind: 'cancelled'});
    expect(await waiting).toEqual(crashed);
    expect(startWorker).toHaveBeenCalledTimes(1);
  });

  it('rejects a question about a missing cell', async () => {
    checker = createCheckerClient(createSilentWorker, resolveConstants);

    await expect(checker.hover({...AT, cell: 'missing'})).rejects.toThrow();
  });

  it('settles a waiting check when it stops, and stops its worker', async () => {
    const silent = createSilentWorker();
    const stopped = createCheckerClient(() => silent, resolveConstants);

    const held = stopped.check(NOTEBOOK);
    stopped.dispose();

    expect(await held).toEqual({kind: 'crashed', message: 'The checker was stopped.'});
    expect(silent.isTerminated()).toBe(true);
  });
});

/*
 * Helpers.
 */

function readNotebook(text: string): Notebook {
  const read = readNotebookFile(text);
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0].code}.`);
  }
  return read.notebook;
}

/** @sideEffect Requests a native completion through the worker channel. */
async function readPeriodCompletion(client: NotebookChecker, notebook: Notebook, offset: number) {
  const offered = await client.complete({notebook, cell: 'text', offset});
  if (offered.kind !== 'answered') {
    throw new Error(`Expected a native period completion, not ${offered.kind}.`);
  }
  const completion = offered.value?.items.find(item => item.label === 'period');
  if (completion === undefined) {
    throw new Error('Expected the native period completion.');
  }
  return completion;
}

/** The real service behind a `MessageChannel`, which clones messages as a worker's channel does. */
function startChannelWorker(loadTools: () => Promise<CompileTools>): CheckerWorker {
  const {port1, port2} = new MessageChannel();
  serveNotebookChecker(port2 as unknown as CheckerPort, loadTools);
  port1.start();
  port2.start();
  return {
    postMessage: request => {
      port1.postMessage(request);
    },
    addEventListener: (type: string, listener: (event: never) => void) => {
      port1.addEventListener(type, listener as () => void);
    },
    terminate: () => {
      port1.close();
    }
  };
}

function createSilentWorker(): SilentWorker {
  const events = new EventTarget();
  // `let` for the one switch `terminate` flips.
  let isTerminated = false;
  const sent: CheckerRequest[] = [];
  return {
    sent,
    postMessage: request => {
      sent.push(request);
    },
    addEventListener: (type: string, listener: (event: never) => void) => {
      events.addEventListener(type, listener as () => void);
    },
    terminate: () => {
      isTerminated = true;
    },
    reply: reply => {
      events.dispatchEvent(new MessageEvent('message', {data: reply}));
    },
    die: () => {
      events.dispatchEvent(new Event('error'));
    },
    isTerminated: () => isTerminated
  };
}
