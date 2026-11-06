import * as v from 'valibot';

import {PARENT_ORIGIN_PARAM, RUNTIME_CHANNEL, runtimeMessageSchema} from '#/schemas/messages.ts';
import type {HostMessage, RunCell, RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Types.
 */

export type RuntimeHost = {
  /**
   * A run sent before the runtime is ready waits for it. Returns the run's id, which every result carries.
   */
  readonly run: (cells: readonly RunCell[]) => number;
  /** The caller removes the frame. */
  readonly dispose: () => void;
};

/*
 * Constants.
 */

const RUNTIME_PAGE_PATH = '/runtime.html';

/** Scripts as its own origin and nothing else: no navigating the app, opening windows or submitting forms. */
const FRAME_SANDBOX = 'allow-scripts allow-same-origin';

/**
 * Far past what a notebook's own traffic reaches, two messages a cell, so only a flood from cell code
 * meets it. Past it the host reads nothing more until the second ends.
 */
const MAX_MESSAGES_PER_SECOND = 2000;

const SECOND_MS = 1000;

const FLOOD_MESSAGE =
  "The notebook's runtime sent more messages in a second than Typerion reads, so Typerion dropped the rest.";

/** The fields already logged as wrong, so a flood of forged messages logs each once. */
const loggedPaths = new Set<string>();

/*
 * Schemas.
 */

const envelopeSchema = v.looseObject({channel: v.literal(RUNTIME_CHANNEL)});

/**
 * Notebook code runs on the sandbox origin and can post as the runtime, so a message counts only from
 * the frame's window and origin, once its schema reads it whole, and a result only for a run and cell
 * this host sent.
 * @sideEffect Points `frame` at the runtime page and listens for its messages.
 * @throws When `sandboxOrigin` isn't an origin, or could reach the app's own storage or cookies.
 */
export function createRuntimeHost(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  onMessage: (message: RuntimeMessage) => void
): RuntimeHost {
  checkSandboxOrigin(sandboxOrigin, window.location.origin);
  const state: {
    isReady: boolean;
    nextRunId: number;
    waiting: readonly HostMessage[];
    second: {startedAt: number; count: number};
  } = {isReady: false, nextRunId: 0, waiting: [], second: {startedAt: 0, count: 0}};
  /** Each run's cells, until a later run has finished, after which the runtime says nothing of it. */
  const cellsByRun = new Map<number, ReadonlySet<string>>();
  const send = (message: HostMessage): void => {
    frame.contentWindow?.postMessage(message, sandboxOrigin);
  };
  const checkIsWithinRate = (): boolean => {
    const now = performance.now();
    if (now - state.second.startedAt >= SECOND_MS) {
      state.second = {startedAt: now, count: 0};
    }
    state.second.count += 1;
    if (state.second.count === MAX_MESSAGES_PER_SECOND + 1) {
      onMessage({channel: RUNTIME_CHANNEL, type: 'uncaught', error: FLOOD_MESSAGE});
    }
    return state.second.count <= MAX_MESSAGES_PER_SECOND;
  };
  const checkIsExpected = (message: RuntimeMessage): boolean => {
    if (message.type === 'ready') {
      return !state.isReady;
    }
    if (message.type === 'uncaught') {
      return true;
    }
    const cells = cellsByRun.get(message.runId);
    return cells !== undefined && (message.type === 'run-finished' || cells.has(message.name));
  };
  const markRead = (message: RuntimeMessage): void => {
    if (message.type === 'ready') {
      state.isReady = true;
      for (const waiting of state.waiting) {
        send(waiting);
      }
      state.waiting = [];
    }
    if (message.type === 'run-finished') {
      for (const runId of [...cellsByRun.keys()].filter(earlier => earlier < message.runId)) {
        cellsByRun.delete(runId);
      }
    }
  };
  const handleMessage = (event: MessageEvent): void => {
    // The rate is checked before the message's data is read, which is where a huge one costs.
    if (!checkIsFromFrame(event, frame, sandboxOrigin) || !checkIsWithinRate()) {
      return;
    }
    const message = readRuntimeMessage(event.data);
    if (message === undefined || !checkIsExpected(message)) {
      return;
    }
    markRead(message);
    onMessage(message);
  };
  // Listening starts before the frame loads, so the runtime's `ready` is never missed.
  window.addEventListener('message', handleMessage);
  const pageUrl = new URL(RUNTIME_PAGE_PATH, sandboxOrigin);
  pageUrl.searchParams.set(PARENT_ORIGIN_PARAM, window.location.origin);
  frame.setAttribute('sandbox', FRAME_SANDBOX);
  frame.src = pageUrl.href;

  return {
    run: cells => {
      const runId = state.nextRunId;
      state.nextRunId += 1;
      cellsByRun.set(runId, new Set(cells.map(cell => cell.name)));
      const message: HostMessage = {channel: RUNTIME_CHANNEL, type: 'run', runId, cells: [...cells]};
      if (state.isReady) {
        send(message);
      } else {
        state.waiting = [...state.waiting, message];
      }
      return runId;
    },
    dispose: () => window.removeEventListener('message', handleMessage)
  };
}

/*
 * Helpers.
 */

/**
 * The sandbox must be another site's origin to the app. On the app's own origin a cell reaches the
 * app's storage. On the app's host, at another port, it shares the app's cookies. On a subdomain of the
 * app's host, or a parent domain of it, the two can read or set each other's domain cookies.
 * @throws When `sandboxOrigin` is any of them, or isn't an origin.
 */
export function checkSandboxOrigin(sandboxOrigin: string, appOrigin: string): void {
  const sandboxHost = URL.parse(sandboxOrigin)?.hostname;
  if (sandboxHost === undefined || URL.parse(sandboxOrigin)?.origin !== sandboxOrigin) {
    throw new Error(
      `The sandbox origin must be an origin, such as http://sandbox.localhost:5174, not "${sandboxOrigin}".`
    );
  }
  const appHost = new URL(appOrigin).hostname;
  const isShared =
    sandboxHost === appHost || sandboxHost.endsWith(`.${appHost}`) || appHost.endsWith(`.${sandboxHost}`);
  if (isShared) {
    throw new Error(
      `The sandbox at ${sandboxOrigin} shares the app’s host, ${appHost}, so a cell could reach the app’s storage or cookies. Serve it from a host of its own.`
    );
  }
}

/**
 * A message a script made up, as `dispatchEvent` can, or from any other window or origin, isn't the frame's.
 */
function checkIsFromFrame(event: MessageEvent, frame: HTMLIFrameElement, sandboxOrigin: string): boolean {
  return event.isTrusted && event.origin === sandboxOrigin && event.source === frame.contentWindow;
}

/**
 * A message on another channel is someone else's, and is ignored. A rejected
 * one on Typerion's is logged once per field and dropped, never read as a
 * result, since cell code could have forged it to stand for another cell's.
 * @sideEffect Logs a rejected message with `console.error`.
 */
function readRuntimeMessage(data: unknown): RuntimeMessage | undefined {
  if (!v.is(envelopeSchema, data)) {
    return undefined;
  }
  const parsed = v.safeParse(runtimeMessageSchema, data);
  if (parsed.success) {
    return parsed.output;
  }
  const path = v.getDotPath(parsed.issues[0]) ?? 'message';
  if (!loggedPaths.has(path)) {
    loggedPaths.add(path);
    console.error(
      `The notebook's runtime sent a message this page can't read: its ${path} isn't what Typerion expects.`
    );
  }
  return undefined;
}
