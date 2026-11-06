import type {TypeScriptChecker} from '#/types/compile.ts';
import type {TypeScriptRename, TypeScriptTextEdit} from '#/types/language.ts';
import {createSession, memoryFileSystem} from '#/vendor/tsrs/core.js';
import type {CompletionItem, Session, WasmModule} from '#/vendor/tsrs/core.js';

/*
 * Types.
 */

/** `WebAssembly`, which `@types/node` 22 doesn't declare, as far as this module uses it. */
type WebAssemblyApi = {
  readonly compile: (bytes: Uint8Array) => Promise<WasmModule>;
  readonly compileStreaming: (response: Response) => Promise<WasmModule>;
};

/*
 * Constants.
 */

const WEB_ASSEMBLY = (globalThis as unknown as {readonly WebAssembly: WebAssemblyApi}).WebAssembly;

const WASM_CONTENT_TYPE = 'application/wasm';

/** How tsrs words an error that ended its session, as against one about a single request. */
const SESSION_ENDED_PREFIX = 'tsrs: the session ';

const REQUEST_ERROR_PREFIX = 'tsrs: ';

const FILE_URL_PREFIX = 'file://';

/**
 * tsrs behind the checker seam, from its WebAssembly's bytes or the response that serves them. A
 * response compiles as it streams in when the server names its type, as browsers require.
 * tsrs's diagnostics already take the TypeScript API's shape.
 * @sideEffect Async: compiles the WebAssembly.
 */
export async function loadTsrsChecker(wasm: Uint8Array | Response): Promise<TypeScriptChecker> {
  return createTsrsChecker(await compileWasm(wasm));
}

/*
 * Helpers.
 */

async function compileWasm(wasm: Uint8Array | Response): Promise<WasmModule> {
  if (wasm instanceof Uint8Array) {
    return WEB_ASSEMBLY.compile(wasm);
  }
  if (!wasm.ok) {
    throw new Error(`Couldn't load the TypeScript checker: ${wasm.url} answered ${wasm.status}.`);
  }
  if ((wasm.headers.get('content-type') ?? '').startsWith(WASM_CONTENT_TYPE)) {
    return WEB_ASSEMBLY.compileStreaming(wasm);
  }
  return WEB_ASSEMBLY.compile(new Uint8Array(await wasm.arrayBuffer()));
}

/** tsrs throws when it won't rename a symbol, such as a library's, which isn't a crash. */
function renameOrRefuse(
  session: Session,
  path: string,
  position: {readonly line: number; readonly character: number},
  newName: string
): TypeScriptRename {
  try {
    const edit = session.rename(path, position, newName);
    if (edit === null) {
      return {kind: 'refused', reason: "There's nothing here this notebook can rename."};
    }
    const entries = Object.entries(edit.changes ?? {}).map(
      ([uri, edits]) => [readFilePath(uri), edits as readonly TypeScriptTextEdit[]] as const
    );
    return {kind: 'renamed', editsByPath: new Map(entries)};
  } catch (error) {
    if (checkEndsSession(error)) {
      throw error;
    }
    return {kind: 'refused', reason: describeError(error).slice(REQUEST_ERROR_PREFIX.length)};
  }
}

/** tsrs words a request it couldn't serve `tsrs: …`, and anything else ends its session. */
function checkEndsSession(error: unknown): boolean {
  const message = describeError(error);
  return message.startsWith(SESSION_ENDED_PREFIX) || !message.startsWith(REQUEST_ERROR_PREFIX);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** tsrs names files by `file://` URL, and the program by absolute path. */
function readFilePath(uri: string): string {
  return uri.startsWith(FILE_URL_PREFIX) ? decodeURIComponent(new URL(uri).pathname) : uri;
}

function createTsrsChecker(module: WasmModule): TypeScriptChecker {
  return {
    startSession: (root, files) => {
      const session = createSession(module, {fs: memoryFileSystem({...files}), cwd: root});
      // tsrs wants each open file's version to rise with every change.
      const versions = new Map<string, number>();
      // `let` for the one switch a crash flips.
      let isCrashed = false;
      const guard = <T>(request: () => T): T => {
        try {
          return request();
        } catch (error) {
          isCrashed ||= checkEndsSession(error);
          throw error;
        }
      };
      return {
        open: (path, text) => {
          guard(() => session.open(path, 1, text));
          versions.set(path, 1);
        },
        change: (path, text) => {
          const version = (versions.get(path) ?? 0) + 1;
          guard(() => session.change(path, version, text));
          versions.set(path, version);
        },
        close: path => {
          guard(() => session.close(path));
          versions.delete(path);
        },
        check: async paths => {
          const {diagnostics, files} = guard(() => session.check([...paths]));
          return {diagnostics, emitted: new Map(Object.entries(files))};
        },
        hover: (path, position) => guard(() => session.hover(path, position)) ?? undefined,
        complete: (path, position, triggerCharacter) =>
          guard(() => session.completion(path, position, triggerCharacter)) ?? undefined,
        resolveCompletion: item => guard(() => session.resolve(item as CompletionItem)),
        signatureHelp: (path, position, triggerCharacter) =>
          guard(() => session.signatureHelp(path, position, triggerCharacter)) ?? undefined,
        definition: (path, position) =>
          guard(() => session.definition(path, position)).map(location => ({
            path: readFilePath(location.uri),
            range: location.range
          })),
        references: (path, position) =>
          guard(() => session.references(path, position)).map(location => ({
            path: readFilePath(location.uri),
            range: location.range
          })),
        rename: (path, position, newName) => guard(() => renameOrRefuse(session, path, position, newName)),
        hasCrashed: () => isCrashed,
        dispose: () => {
          session.dispose();
        }
      };
    }
  };
}
