/*
 * Runs in a frame on the sandbox origin, so notebook code can never reach the app's document, storage
 * or cookies.
 */

import * as v from 'valibot';

import {BUILT_IN_EXPORTS, createBuiltInModules} from '#/sandbox/builtInModules.ts';
import {
  computeBodyPreludeSource,
  computeCellModuleSource,
  computeModulePreludeSource,
  listAffectedCells,
  listCellImports,
  RUNTIME_BRIDGE_KEY
} from '#/sandbox/cellModules.ts';
import {formatError, formatPreview} from '#/sandbox/formatValue.ts';
import {installLoopCheck} from '#/sandbox/loopCheck.ts';
import {beginTracking, checkIsSignal, effect, setEffectErrorHandler, untrack} from '#/sandbox/signals.ts';
import type {Signal} from '#/sandbox/signals.ts';
import {readAllowedAppOrigins} from '#/sandboxConfig.ts';
import {
  hostMessageSchema,
  MAX_ERROR_LENGTH,
  MAX_EXPORTS,
  PARENT_ORIGIN_PARAM,
  RUNTIME_CHANNEL
} from '#/schemas/messages.ts';
import type {RunCell, RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Types.
 */

type CellStep = RunCell & {readonly cellImports: readonly string[] | undefined};

type StepOutcome = 'finished' | 'failed' | 'skipped';

type RuntimeMessageBody = RuntimeMessage extends infer Message
  ? Message extends RuntimeMessage
    ? Omit<Message, 'channel'>
    : never
  : never;

type Invalidation = Parameters<Parameters<typeof beginTracking>[0]>[0];

type CellRun = {
  readonly beginBody: () => void;
  readonly readModule: (specifier: string) => Readonly<Record<string, unknown>>;
  readonly endBody: () => void;
  readonly stopEffects: () => void;
  readonly dispose: () => void;
};

/*
 * Constants.
 */

/**
 * How many times in a row a cell may start its own next run, by setting a signal its body read, before
 * it's stopped as a loop. A body that settles does so in a run or two.
 */
const MAX_SELF_RERUNS = 100;

/*
 * Script.
 */

const parentOrigin = readParentOrigin(window.location.href, readAllowedAppOrigins(document));

const moduleUrlByCell = new Map<string, string>();

/** Names the frames of an error's stack. */
const cellNameByModuleUrl = new Map<string, string>();

const runByCell = new Map<string, CellRun>();

const outcomeByCell = new Map<string, StepOutcome>();

const notebook: {runId: number; steps: readonly CellStep[]} = {runId: -1, steps: []};

const invalidated = new Set<string>();

/** How many runs in a row each cell started itself. */
const selfRerunsByCell = new Map<string, number>();

/** Each exported signal's name, which a loop's problem names it by. */
const exportNameBySignal = new WeakMap<Signal<unknown>, string>();

/** Every run and re-run, one after another, so each sees the cells as the one before left them. */
const work = {tail: Promise.resolve()};

installLoopCheck();
Object.defineProperty(globalThis, RUNTIME_BRIDGE_KEY, {
  value: {
    beginBody: (cellName: string) => readCellRun(cellName).beginBody(),
    readModule: (cellName: string, specifier: string) => readCellRun(cellName).readModule(specifier)
  }
});
setEffectErrorHandler(error => postToHost({type: 'uncaught', error: describeError(error)}));
window.addEventListener('error', event => postToHost({type: 'uncaught', error: describeError(event.error)}));
window.addEventListener('unhandledrejection', event =>
  postToHost({type: 'uncaught', error: describeError(event.reason)})
);
window.addEventListener('message', handleHostMessage);
postToHost({type: 'ready'});

/*
 * Helpers.
 */

/**
 * The parent the page's URL names, which must be one its server allows. Any page can frame the sandbox
 * and name itself, so the URL alone proves nothing.
 * @throws When the URL names none, or one the server doesn't allow, so the page never starts.
 */
function readParentOrigin(pageUrl: string, allowedOrigins: readonly string[]): string {
  const named = new URL(pageUrl).searchParams.get(PARENT_ORIGIN_PARAM) ?? '';
  if (!allowedOrigins.includes(named)) {
    throw new Error(
      `This sandbox takes messages only from ${allowedOrigins.join(', ')}, and refuses "${named}".`
    );
  }
  return named;
}

/** @sideEffect Posts to the parent window. */
function postToHost(message: RuntimeMessageBody): void {
  window.parent.postMessage({...message, channel: RUNTIME_CHANNEL}, parentOrigin);
}

/** @sideEffect Queues the host's run. */
function handleHostMessage(event: MessageEvent): void {
  if (!checkIsFromParent(event)) {
    return;
  }
  const parsed = v.safeParse(hostMessageSchema, event.data);
  if (!parsed.success) {
    reportUnreadable(event.data, parsed.issues[0].message);
    return;
  }
  const message = parsed.output;
  queueWork(() => runNotebook(message.runId, message.cells));
}

/**
 * A message a script made up, as `dispatchEvent` can, or from any other window or origin, isn't the host's.
 */
function checkIsFromParent(event: MessageEvent): boolean {
  return event.isTrusted && event.origin === parentOrigin && event.source === window.parent;
}

/**
 * Other channels are not the host's, so only Typerion's own unreadable message is a bug.
 * @sideEffect Logs with `console.error`.
 */
function reportUnreadable(data: unknown, reason: string): void {
  if ((data as {readonly channel?: unknown} | undefined)?.channel === RUNTIME_CHANNEL) {
    console.error(`The runtime got a message from its host that it can't read: ${reason}`);
  }
}

/** @sideEffect Queues `job` after every job before it. A job that throws reports it and lets the rest run. */
function queueWork(job: () => Promise<void>): void {
  work.tail = work.tail.then(job).catch((error: unknown) => {
    postToHost({type: 'uncaught', error: describeError(error)});
  });
}

/** @sideEffect Runs every cell, and posts their results and the run's end. */
async function runNotebook(runId: number, cells: readonly RunCell[]): Promise<void> {
  const steps = cells.map(cell => ({...cell, cellImports: listCellImports(cell.javascript)}));
  const names = new Set(steps.map(step => step.name));
  for (const cellName of runByCell.keys()) {
    if (!names.has(cellName)) {
      dropCell(cellName);
    }
  }
  notebook.runId = runId;
  notebook.steps = steps;
  invalidated.clear();
  selfRerunsByCell.clear();
  await runSteps(runId, steps);
  postToHost({type: 'run-finished', runId});
}

/** @sideEffect Runs the cells, and posts their results. */
async function rerunInvalidated(): Promise<void> {
  const affected = listAffectedCells(notebook.steps, new Set(invalidated));
  invalidated.clear();
  await runSteps(
    notebook.runId,
    notebook.steps.filter(step => affected.has(step.name))
  );
}

/**
 * A step whose import didn't finish is skipped and its last run stops, since it no longer follows its
 * inputs.
 * @sideEffect Runs the cells, and posts their results.
 */
async function runSteps(runId: number, steps: readonly CellStep[]): Promise<void> {
  for (const step of steps) {
    const blockedBy = step.cellImports?.find(name => outcomeByCell.get(name) !== 'finished');
    if (blockedBy === undefined) {
      outcomeByCell.set(step.name, await runCell(runId, step));
      continue;
    }
    dropCell(step.name);
    outcomeByCell.set(step.name, 'skipped');
    postToHost({type: 'cell-skipped', runId, name: step.name, blockedBy});
  }
}

/**
 * The cell's last run stops first, so none of its effects outlive it. A run that fails keeps its
 * tracker, so a change to what it read runs it again.
 * @sideEffect Evaluates the cell, replaces its module, and posts its result.
 */
async function runCell(runId: number, step: CellStep): Promise<StepOutcome> {
  const {name} = step;
  postToHost({type: 'cell-started', runId, name});
  runByCell.get(name)?.dispose();
  const cellRun = createCellRun(change => invalidateCell(name, change));
  runByCell.set(name, cellRun);
  const startedAt = performance.now();
  const bodyPreludeUrl = createModuleUrl(computeBodyPreludeSource(name));
  const preludeUrlByModule = new Map(
    Object.entries(BUILT_IN_EXPORTS).map(([specifier, names]) => [
      specifier,
      createModuleUrl(computeModulePreludeSource(name, specifier, names))
    ])
  );
  const created: {moduleUrl: string | undefined} = {moduleUrl: undefined};
  try {
    const source = computeCellModuleSource({
      cellName: name,
      javascript: step.javascript,
      bodyPreludeUrl,
      preludeUrlByModule,
      moduleUrlByCell
    });
    const moduleUrl = createModuleUrl(source);
    created.moduleUrl = moduleUrl;
    cellNameByModuleUrl.set(moduleUrl, name);
    const namespace = (await import(/* @vite-ignore */ moduleUrl)) as Readonly<Record<string, unknown>>;
    cellRun.endBody();
    replaceModuleUrl(name, moduleUrl);
    const exports = Object.keys(namespace)
      .slice(0, MAX_EXPORTS)
      .map(exportName => ({name: exportName, preview: describeExport(exportName, namespace[exportName])}));
    postToHost({type: 'cell-finished', runId, name, durationMs: performance.now() - startedAt, exports});
    return 'finished';
  } catch (error) {
    cellRun.endBody();
    cellRun.stopEffects();
    const durationMs = performance.now() - startedAt;
    postToHost({type: 'cell-failed', runId, name, durationMs, error: describeError(error)});
    removeModuleUrl(name);
    if (created.moduleUrl !== undefined) {
      revokeModuleUrl(created.moduleUrl);
    }
    return 'failed';
  } finally {
    // A module, once linked, keeps what it imported, so its preludes' URLs are no longer needed.
    for (const preludeUrl of [bodyPreludeUrl, ...preludeUrlByModule.values()]) {
      URL.revokeObjectURL(preludeUrl);
    }
  }
}

/** An effect made after the run ended, as by a timer it left behind, stops at once. */
function createCellRun(onInvalidate: (change: Invalidation) => void): CellRun {
  const stops = new Set<() => void>();
  const state: {
    tracking: ReturnType<typeof beginTracking> | undefined;
    isBodyDone: boolean;
    isStopped: boolean;
  } = {tracking: undefined, isBodyDone: false, isStopped: false};
  const runEffect: typeof effect = run => {
    const stop = effect(run);
    if (state.isStopped) {
      stop();
      return stop;
    }
    stops.add(stop);
    return () => {
      stops.delete(stop);
      stop();
    };
  };
  const modules = createBuiltInModules(runEffect);
  const stopEffects = (): void => {
    state.isStopped = true;
    for (const stop of stops) {
      stop();
    }
    stops.clear();
  };
  const endBody = (): void => {
    if (state.tracking === undefined || state.isBodyDone) {
      return;
    }
    state.isBodyDone = true;
    state.tracking.end();
  };
  return {
    beginBody: () => {
      state.tracking ??= beginTracking(onInvalidate);
    },
    readModule: specifier => {
      const values = modules[specifier];
      if (values === undefined) {
        throw new Error(`\`${specifier}\` isn't a built-in module.`);
      }
      return values;
    },
    endBody,
    stopEffects,
    dispose: () => {
      endBody();
      state.tracking?.dispose();
      stopEffects();
    }
  };
}

/** @throws For a cell with no run, which only a module evaluated outside one gives. */
function readCellRun(cellName: string): CellRun {
  const cellRun = runByCell.get(cellName);
  if (cellRun === undefined) {
    throw new Error(`cell:${cellName} isn't running.`);
  }
  return cellRun;
}

/**
 * Gathers the cells whose reads changed, so one change that several cells read becomes one re-run. A
 * change the cell's own body made starts its next run too, until too many in a row stop it as a loop.
 * @sideEffect Queues a re-run when none is waiting, or posts the loop's failure.
 */
function invalidateCell(cellName: string, change: Invalidation): void {
  if (!notebook.steps.some(step => step.name === cellName)) {
    return;
  }
  if (countSelfReruns(cellName, change.timing) > MAX_SELF_RERUNS) {
    stopLoop(cellName, change.signals);
    return;
  }
  const isFirst = invalidated.size === 0;
  invalidated.add(cellName);
  if (isFirst) {
    queueWork(rerunInvalidated);
  }
}

/**
 * How many runs in a row the cell has started itself, counting this one. A change from outside its body
 * ends the streak.
 * @sideEffect Writes `selfRerunsByCell`.
 */
function countSelfReruns(cellName: string, timing: Invalidation['timing']): number {
  const selfReruns = timing === 'during-body' ? (selfRerunsByCell.get(cellName) ?? 0) + 1 : 0;
  selfRerunsByCell.set(cellName, selfReruns);
  return selfReruns;
}

/** @sideEffect Stops the cell's effects, and posts its failure. */
function stopLoop(cellName: string, signals: readonly Signal<unknown>[]): void {
  runByCell.get(cellName)?.stopEffects();
  outcomeByCell.set(cellName, 'failed');
  const names = [...new Set(signals.map(read => exportNameBySignal.get(read)))];
  const named = names.map(name => (name === undefined ? 'a signal of its own' : `\`${name}\``)).join(' and ');
  const error = `This cell sets ${named}, which it also reads, so each run started the next. It stopped after ${MAX_SELF_RERUNS} runs in a row. Set it in an effect, or read it with \`untrack\`.`;
  postToHost({type: 'cell-failed', runId: notebook.runId, name: cellName, durationMs: 0, error});
}

/** @sideEffect Stops the cell's run and drops its module. */
function dropCell(cellName: string): void {
  runByCell.get(cellName)?.dispose();
  runByCell.delete(cellName);
  outcomeByCell.delete(cellName);
  removeModuleUrl(cellName);
}

/**
 * Reads a signal's value without subscribing anything. A value that throws as it's read, as a getter
 * or a proxy may, says so rather than failing the cell.
 * @sideEffect Records an exported signal's name.
 */
function describeExport(exportName: string, value: unknown): string {
  try {
    if (!checkIsSignal(value)) {
      return formatPreview(value);
    }
    exportNameBySignal.set(value, exportName);
    return `signal ${formatPreview(untrack(() => value.get()))}`;
  } catch {
    return checkIsSignal(value) ? 'signal' : 'a value that throws as it is read';
  }
}

/** @sideEffect Creates a blob URL. */
function createModuleUrl(source: string): string {
  return URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
}

/**
 * Modules that already imported the old URL keep their linked instance, so freeing it is safe.
 * @sideEffect Writes `moduleUrlByCell` and revokes a blob URL.
 */
function replaceModuleUrl(cellName: string, moduleUrl: string): void {
  removeModuleUrl(cellName);
  moduleUrlByCell.set(cellName, moduleUrl);
}

/** @sideEffect Deletes the cell's module URL and revokes its blob. */
function removeModuleUrl(cellName: string): void {
  const moduleUrl = moduleUrlByCell.get(cellName);
  moduleUrlByCell.delete(cellName);
  if (moduleUrl !== undefined) {
    revokeModuleUrl(moduleUrl);
  }
}

/** @sideEffect Revokes a cell module's blob, and forgets its name. */
function revokeModuleUrl(moduleUrl: string): void {
  URL.revokeObjectURL(moduleUrl);
  cellNameByModuleUrl.delete(moduleUrl);
}

/** Cut to the cap a message holds, so a cell's huge error still reaches the host. */
function describeError(error: unknown): string {
  return formatError(error, cellNameByModuleUrl).slice(0, MAX_ERROR_LENGTH);
}
