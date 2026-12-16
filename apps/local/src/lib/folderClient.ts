/*
 * The page's one way to the app server's folder of notebooks. Every answer is parsed before it's used,
 * and a refusal the server words is raised as a `StoreRefusal`, which the editor says as it is and never
 * retries.
 */

import {StoreRefusal} from '@typerionlabs/editor/app';
import * as v from 'valibot';

import {refusalSchema} from '#/schemas/notebookFolder.ts';

/*
 * Constants.
 */

export const FOLDER_API_PATH = '/api/folder/';

/** A local disk answers at once, so a request this slow has stalled. */
const REQUEST_TIMEOUT_MS = 30_000;

const NOT_FOUND = 404;

/** The statuses whose body is the server's own words for why it refused. */
const REFUSAL_STATUSES: readonly number[] = [400, 403, 422];

/*
 * Helpers.
 */

/**
 * Asks the folder for `operation` and parses its answer with `schema`, or `undefined` for a 404.
 * @sideEffect Sends a request, which for a `json` body may write the folder.
 * @throws `StoreRefusal` with the server's words when it refuses, or an `Error` when it fails.
 */
export async function askFolder<Schema extends v.GenericSchema>(
  schema: Schema,
  operation: string,
  options: {readonly searchParams?: Record<string, string>; readonly json?: unknown} = {}
): Promise<v.InferOutput<Schema> | undefined> {
  // `ky` is the heaviest module the page's entry would otherwise carry, so it loads on the first ask.
  const {default: ky} = await import('ky');
  const response = await ky(operation, {
    baseUrl: FOLDER_API_PATH,
    retry: 0,
    timeout: REQUEST_TIMEOUT_MS,
    throwHttpErrors: false,
    method: options.json === undefined ? 'get' : 'post',
    searchParams: options.searchParams,
    json: options.json
  });
  if (response.status === NOT_FOUND) {
    return undefined;
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (REFUSAL_STATUSES.includes(response.status)) {
    const refusal = v.safeParse(refusalSchema, body);
    throw new StoreRefusal(refusal.success ? refusal.output.message : `The folder refused ${operation}.`);
  }
  if (!response.ok) {
    throw new Error(`The folder couldn't answer ${operation}: ${response.status}.`);
  }
  const parsed = v.safeParse(schema, body);
  if (!parsed.success) {
    throw new Error(
      `The folder's answer to ${operation} isn't one this page reads: ${parsed.issues[0].message}`
    );
  }
  return parsed.output;
}
