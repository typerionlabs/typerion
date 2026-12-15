/*
 * The app's folder of notebooks, when the `typerion` command was given one, and the page's requests for
 * it. Only the app's own page may ask: each request must come to the app's own address and, when the
 * browser names where it came from, from the app's own origin, so another site or a page reached through
 * a name it points at this machine can't read or write the folder. Sandboxes sit on other origins, so
 * they can't ask either.
 */

import {homedir} from 'node:os';
import {isAbsolute} from 'node:path';

import * as v from 'valibot';

import {
  captureRequestSchema,
  createRequestSchema,
  notebookPathSchema,
  removeRequestSchema,
  revertRequestSchema,
  saveRequestSchema
} from '#/schemas/notebookFolder.ts';
import type {NotebookFolderSummary} from '#/schemas/notebookFolder.ts';
import {computeHomePath} from '#/server/homePath.ts';
import {FolderRefusal, openNotebookFolder} from '#/server/notebookFolder.ts';
import type {NotebookFolder} from '#/server/notebookFolder.ts';

/*
 * Types.
 */

/** What the page needs to show the folder before it asks for anything: its name, place and notebooks. */
export type NotebookFolderMount = {
  readonly name: string;
  /** Where the folder is, with the home folder written as `~`. */
  readonly path: string;
  readonly notebooks: readonly NotebookFolderSummary[];
};

/** What a request may reach: a page that shows the folder, or the folder's own requests. */
export type Guard = 'page' | 'request';

/*
 * Constants.
 */

const FOLDER_VARIABLE = 'TYPERION_NOTEBOOK_FOLDER';

const HISTORY_VARIABLE = 'TYPERION_NOTEBOOK_HISTORY';

const ORIGIN_VARIABLE = 'TYPERION_APP_ORIGIN';

const BAD_REQUEST = 400;

const FORBIDDEN = 403;

const NOT_FOUND = 404;

const UNPROCESSABLE = 422;

const SAFE_METHODS: readonly string[] = ['GET', 'HEAD'];

/** Only the page itself, never another site's, a sandbox's or a navigation's. */
const SAME_ORIGIN_FETCH = 'same-origin';

/** The reads of one notebook, by operation, each given its checked id. */
const READS: ReadonlyMap<
  string,
  (folder: NotebookFolder, id: string, search: URLSearchParams) => Promise<Response>
> = new Map(
  Object.entries({
    notebook: async (folder, id) => {
      const file = await folder.read(id);
      return file === undefined ? new Response(null, {status: NOT_FOUND}) : Response.json(file);
    },
    versions: async (folder, id) => Response.json(await folder.versions.list(id)),
    version: async (folder, id, search) =>
      Response.json(await folder.versions.read(id, search.get('version') ?? ''))
  })
);

/** The writes, by operation, each given the request's body to parse. */
const WRITES: ReadonlyMap<string, (folder: NotebookFolder, body: unknown) => Promise<Response>> = new Map(
  Object.entries({
    save: (folder, body) =>
      answerParsed(saveRequestSchema, body, input =>
        folder.save(input.id, input.text, input.over, readSaveCapture(input.capture))
      ),
    create: (folder, body) =>
      answerParsed(createRequestSchema, body, input => folder.create(input.text, input.id)),
    remove: (folder, body) =>
      answerParsed(removeRequestSchema, body, input => folder.remove(input.id, input)),
    capture: (folder, body) =>
      answerParsed(captureRequestSchema, body, input =>
        folder.versions.capture(input.id, input.text, input.over, input.capture)
      ),
    revert: (folder, body) =>
      answerParsed(revertRequestSchema, body, input =>
        folder.versions.revert(input.id, input.versionId, input.over)
      )
  })
);

/*
 * Schemas.
 */

const absolutePathSchema = v.pipe(v.string(), v.check(isAbsolute, 'It must be an absolute path.'));

const originSchema = v.pipe(
  v.string(),
  v.check(text => URL.parse(text)?.origin === text, 'It must be an origin, such as http://127.0.0.1:5280.')
);

const configSchema = v.union([
  v.strictObject({
    [FOLDER_VARIABLE]: absolutePathSchema,
    [HISTORY_VARIABLE]: absolutePathSchema,
    [ORIGIN_VARIABLE]: originSchema
  }),
  v.strictObject({
    [FOLDER_VARIABLE]: v.undefined(),
    [HISTORY_VARIABLE]: v.undefined(),
    [ORIGIN_VARIABLE]: v.undefined()
  })
]);

/*
 * Config.
 */

/** The folder, its history and the app's origin, set together by the command, or none at all. */
const CONFIG = readConfig();

const opened: {folder: Promise<NotebookFolder> | undefined} = {folder: undefined};

/*
 * Helpers.
 */

/**
 * The folder's name, place and notebooks for the page being rendered, or `undefined` when the app has no
 * folder or the page was asked for under another name.
 */
export async function readFolderMount(request: Request): Promise<NotebookFolderMount | undefined> {
  const folder = await readFolder();
  if (folder === undefined || findRefusal(request, 'page') !== undefined) {
    return undefined;
  }
  return {
    name: folder.name,
    path: computeHomePath(folder.path, homedir(), process.platform),
    notebooks: await folder.list()
  };
}

/**
 * Answers one of the page's requests for the folder, named by `operation`.
 * @sideEffect Reads or writes the folder, or holds a stream of its changes open.
 */
export async function answerFolderRequest(request: Request, operation: string): Promise<Response> {
  const folder = await readFolder();
  if (folder === undefined) {
    return new Response(null, {status: NOT_FOUND});
  }
  const refusal = findRefusal(request, 'request');
  if (refusal !== undefined) {
    return Response.json({message: refusal}, {status: FORBIDDEN});
  }
  try {
    return await answerOperation(folder, request, operation);
  } catch (error) {
    if (error instanceof FolderRefusal) {
      return Response.json({message: error.message}, {status: UNPROCESSABLE});
    }
    throw error;
  }
}

/**
 * Why a request may not reach the folder, or `undefined` when it may. It must name the app's own host,
 * and an origin it names must be the app's. A request that changes anything must name it, and a page's
 * request must say it came from the app's own page.
 */
export function findRefusal(request: Request, guard: Guard, appOrigin = CONFIG?.origin): string | undefined {
  if (appOrigin === undefined) {
    return 'This app has no folder.';
  }
  const host = request.headers.get('host');
  if (host === null || `${new URL(appOrigin).protocol}//${host}` !== appOrigin) {
    return 'The folder answers only at the app’s own address.';
  }
  const origin = request.headers.get('origin');
  if (origin !== null && origin !== appOrigin) {
    return 'The folder answers only the app’s own page.';
  }
  if (guard === 'page') {
    return undefined;
  }
  if (origin === null && !SAFE_METHODS.includes(request.method)) {
    return 'The folder answers only the app’s own page.';
  }
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== SAME_ORIGIN_FETCH) {
    return 'The folder answers only the app’s own page.';
  }
  return undefined;
}

async function answerOperation(
  folder: NotebookFolder,
  request: Request,
  operation: string
): Promise<Response> {
  if (request.method === 'GET') {
    return answerRead(folder, request, operation);
  }
  const write = WRITES.get(operation);
  if (request.method !== 'POST' || write === undefined) {
    return new Response(null, {status: NOT_FOUND});
  }
  return write(folder, await request.json().catch(() => undefined));
}

async function answerRead(folder: NotebookFolder, request: Request, operation: string): Promise<Response> {
  if (operation === 'notebooks') {
    return Response.json({notebooks: await folder.list()});
  }
  if (operation === 'events') {
    return streamChanges(folder, request.signal);
  }
  const read = READS.get(operation);
  if (read === undefined) {
    return new Response(null, {status: NOT_FOUND});
  }
  const search = new URL(request.url).searchParams;
  const id = v.safeParse(notebookPathSchema, search.get('id'));
  if (!id.success) {
    return Response.json({message: id.issues[0].message}, {status: BAD_REQUEST});
  }
  return read(folder, id.output, search);
}

async function answerParsed<Schema extends v.GenericSchema>(
  schema: Schema,
  body: unknown,
  work: (input: v.InferOutput<Schema>) => Promise<unknown>
): Promise<Response> {
  const parsed = v.safeParse(schema, body);
  if (!parsed.success) {
    return Response.json({message: parsed.issues[0].message}, {status: BAD_REQUEST});
  }
  return Response.json(await work(parsed.output));
}

/** Only the reasons a save gives its predecessor. Any other falls back to the automatic cadence. */
function readSaveCapture(
  capture: v.InferOutput<typeof saveRequestSchema>['capture']
): Parameters<NotebookFolder['save']>[3] {
  if (capture === undefined) {
    return undefined;
  }
  const {reason, origin} = capture;
  if (reason === 'automatic' || reason === 'conflict' || reason === 'other-writer') {
    return {reason, origin};
  }
  return {reason: 'automatic', origin};
}

/**
 * The folder's changes as Server-Sent Events, each naming the notebooks it touched, until the page goes.
 * @sideEffect Listens to the folder while the stream is open.
 */
function streamChanges(folder: NotebookFolder, signal: AbortSignal): Response {
  const encoder = new TextEncoder();
  const listening = {stop: (): void => undefined};
  const body = new ReadableStream<Uint8Array>({
    start: controller => {
      // A first line, so the page knows the stream is open before anything changes.
      controller.enqueue(encoder.encode(': open\n\n'));
      const unsubscribe = folder.subscribe(ids => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ids})}\n\n`));
      });
      listening.stop = () => {
        unsubscribe();
        try {
          controller.close();
        } catch {
          // The page may already have closed it.
        }
      };
      signal.addEventListener('abort', () => listening.stop(), {once: true});
    },
    cancel: () => listening.stop()
  });
  return new Response(body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

/** @sideEffect Opens and watches the folder the first time it's asked for. */
function readFolder(): Promise<NotebookFolder | undefined> {
  if (CONFIG === undefined) {
    return Promise.resolve(undefined);
  }
  opened.folder ??= openNotebookFolder({
    root: CONFIG.root,
    historyRoot: CONFIG.historyRoot,
    trash: {platform: process.platform, home: homedir(), env: process.env}
  });
  return opened.folder;
}

/** @throws When the three variables aren't all set, or one is malformed, naming them. */
function readConfig():
  | {readonly root: string; readonly historyRoot: string; readonly origin: string}
  | undefined {
  const parsed = v.safeParse(configSchema, {
    [FOLDER_VARIABLE]: emptyToUndefined(process.env[FOLDER_VARIABLE]),
    [HISTORY_VARIABLE]: emptyToUndefined(process.env[HISTORY_VARIABLE]),
    [ORIGIN_VARIABLE]: emptyToUndefined(process.env[ORIGIN_VARIABLE])
  });
  if (!parsed.success) {
    throw new Error(
      `${FOLDER_VARIABLE}, ${HISTORY_VARIABLE} and ${ORIGIN_VARIABLE} are set together, or not at all: ${parsed.issues[0].message}`
    );
  }
  const config = parsed.output;
  if (config[FOLDER_VARIABLE] === undefined) {
    return undefined;
  }
  return {
    root: config[FOLDER_VARIABLE],
    historyRoot: config[HISTORY_VARIABLE],
    origin: config[ORIGIN_VARIABLE]
  };
}

/** An empty variable is an unset one, as `.env.example` leaves it. */
function emptyToUndefined(value: string | undefined): string | undefined {
  return value === '' ? undefined : value;
}
