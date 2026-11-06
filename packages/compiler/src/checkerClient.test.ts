import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {afterEach, beforeAll, describe, expect, it, vi} from 'vite-plus/test';

import {createCheckerClient} from '#/checkerClient.ts';
import type {NotebookChecker} from '#/checkerClient.ts';
import {serveNotebookChecker} from '#/checkerService.ts';
import type {CompileTools} from '#/compileTools.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import {loadCompileTools} from '#/node.ts';
import type {CheckerPort, CheckerReply, CheckerWorker} from '#/types/checker.ts';
import type {DependencyResolver} from '#/types/compile.ts';

/*
 * Types.
 */

// A worker that answers only when a test makes it, and that a test kills or stops by hand.
type SilentWorker = CheckerWorker & {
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
  return {
    postMessage: () => undefined,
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
