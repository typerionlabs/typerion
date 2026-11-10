import * as v from 'valibot';

import {PythonPackageError} from '#/packageErrors.ts';
import RESOLVER from '#/resolver.py?raw';
import type {PythonPackageResolution, PythonPackageResolver} from '#/types/packages.ts';
import type {Pyodide} from '#/types/pyodide.ts';

const FETCH_BINDING = '_typerion_fetch_file';
const REQUEST_BINDING = '_typerion_request';
const RESOLVE_REQUEST = 'await _typerion_resolve(_typerion_request)';
const SHA256_PATTERN = /^[a-f\d]{64}$/;
const PACKAGE_NAME_PATTERN = /^[a-z\d]+(?:-[a-z\d]+)*$/;

const namedPinSchema = v.object({
  name: v.pipe(v.string(), v.regex(PACKAGE_NAME_PATTERN)),
  version: v.pipe(v.string(), v.nonEmpty()),
  sha256: v.pipe(v.string(), v.regex(SHA256_PATTERN))
});
const resolutionSchema = v.object({
  wheels: v.array(
    v.object({
      ...namedPinSchema.entries,
      url: v.pipe(
        v.string(),
        v.url(),
        v.check(value => {
          const url = new URL(value);
          return url.protocol === 'https:' && url.username === '' && url.password === '';
        }, 'Expected an HTTPS wheel URL without credentials.')
      ),
      bytes: v.custom<Uint8Array<ArrayBuffer>>(
        value => value instanceof Uint8Array && value.buffer instanceof ArrayBuffer,
        'Expected wheel bytes owned by JavaScript.'
      )
    })
  ),
  pyodide: v.array(namedPinSchema)
});

type NativeRequest = {readonly destroy: () => void};
type NativeResult = {
  readonly toJs: (options: {
    readonly dict_converter: typeof Object.fromEntries;
    readonly create_proxies: false;
  }) => unknown;
  readonly destroy: () => void;
};

/** Creates an inert resolver. Only resolve loads the SDK and asks native micropip to choose packages.
 * @sideEffect resolve serializes requests in one dedicated interpreter and downloads selected wheels.
 */
export function createPythonPackageResolver(fetchFile: typeof fetch = fetch): PythonPackageResolver {
  const state: {initialization: Promise<Pyodide> | undefined; pending: Promise<void>} = {
    initialization: undefined,
    pending: Promise.resolve()
  };

  async function interpreter(): Promise<Pyodide> {
    if (state.initialization !== undefined) {
      return state.initialization;
    }
    const initialization = initialize(fetchFile);
    state.initialization = initialization;
    try {
      return await initialization;
    } catch (cause) {
      // Only a later explicit request can retry a failed initialization.
      state.initialization = undefined;
      throw cause;
    }
  }

  return {
    resolve: (requirements, constraints) => {
      // Capture this request before waiting behind another caller.
      const request = {requirements: [...requirements], constraints: [...constraints]};
      const resolution = state.pending.then(async () => {
        try {
          return await resolveNative(await interpreter(), request);
        } catch (cause) {
          const reason = cause instanceof Error ? cause.message : String(cause);
          throw new PythonPackageError(
            'resolution',
            `Could not resolve Python requirements ${JSON.stringify(request.requirements)}: ${reason}`,
            {cause}
          );
        }
      });
      // A failed check releases the lane without hiding the rejection from its caller.
      state.pending = resolution.then(
        () => undefined,
        () => undefined
      );
      return resolution;
    }
  };
}

/** @sideEffect Loads only the pinned SDK's integrity-checked micropip package. */
async function initialize(fetchFile: typeof fetch): Promise<Pyodide> {
  // Static loading would put the interpreter loader in callers that only inspect an existing lock.
  const {loadPyodide} = await import('#/pyodide.ts');
  const python = await loadPyodide(fetchFile);
  await python.loadPackage('micropip', {checkIntegrity: true});
  python.globals.set(FETCH_BINDING, fetchFile);
  try {
    python.runPython(RESOLVER);
    return python;
  } finally {
    python.globals.delete(FETCH_BINDING);
    python.globals.delete('_typerion_create_resolver');
  }
}

/** @sideEffect Binds native-owned request data and releases both conversion handles after each check. */
async function resolveNative(
  python: Pyodide,
  request: {readonly requirements: readonly string[]; readonly constraints: readonly string[]}
): Promise<PythonPackageResolution> {
  const nativeRequest = python.toPy(request) as NativeRequest;
  try {
    python.globals.set(REQUEST_BINDING, nativeRequest);
    const result = (await python.runPythonAsync(RESOLVE_REQUEST)) as NativeResult;
    try {
      // toJs copies Python buffers out of Wasm once, unlike getBuffer's borrowed view.
      const parsed = v.safeParse(
        resolutionSchema,
        result.toJs({dict_converter: Object.fromEntries, create_proxies: false})
      );
      if (!parsed.success) {
        throw new PythonPackageError(
          'invalid-metadata',
          'Native micropip returned an invalid package resolution.',
          {
            cause: parsed.issues
          }
        );
      }
      return parsed.output;
    } finally {
      result.destroy();
    }
  } finally {
    python.globals.delete(REQUEST_BINDING);
    nativeRequest.destroy();
  }
}
