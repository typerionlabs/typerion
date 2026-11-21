import {computePosition} from '#/sourcePositions.ts';
import type {TypeScriptChecker, TypeScriptDiagnostic, TypeScriptFix} from '#/types/compile.ts';
import type {TypeScriptRename, TypeScriptTextEdit} from '#/types/language.ts';
import {createSession, memoryFileSystem} from '#/vendor/tsrs/core.js';
import type {CodeAction, CompletionItem, Session, WasmModule} from '#/vendor/tsrs/core.js';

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
 * The codes the language service has quick fixes for: a name it can't find, or a type used as a value,
 * which an import resolves, and a class missing an interface's members. Only these are asked about, so a
 * check with many other problems makes no extra requests.
 */
const FIXABLE_CODES: ReadonlySet<number> = new Set([
  1361, 2304, 2420, 2503, 2552, 2662, 2663, 2686, 2693, 18004
]);

/** The most fixes a diagnostic offers, so a common name doesn't bury the problem under imports. */
const MAX_FIXES = 3;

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
      // Each open file's text, which places a diagnostic's offsets for the fixes it asks about.
      const texts = new Map<string, string>();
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
          texts.set(path, text);
        },
        change: (path, text) => {
          const version = (versions.get(path) ?? 0) + 1;
          guard(() => session.change(path, version, text));
          versions.set(path, version);
          texts.set(path, text);
        },
        close: path => {
          guard(() => session.close(path));
          versions.delete(path);
          texts.delete(path);
        },
        check: async paths => {
          const {diagnostics, files} = guard(() => session.check([...paths]));
          const fixed = diagnostics.map(diagnostic =>
            addFixes(diagnostic, texts, (path, range, code) =>
              askFixes(() => guard(() => session.fixes(path, range, code)))
            )
          );
          return {diagnostics: fixed, emitted: new Map(Object.entries(files))};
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
        declarations: paths => new Map(Object.entries(guard(() => session.declarations([...paths])))),
        readHasCrashed: () => isCrashed,
        dispose: () => {
          session.dispose();
        }
      };
    }
  };
}

/**
 * A diagnostic with the language service's fixes for it, when its code has any: only those that edit its
 * own file, since a cell's fix can't reach another, and a few at most.
 */
function addFixes(
  diagnostic: TypeScriptDiagnostic,
  texts: ReadonlyMap<string, string>,
  askFixes: (path: string, range: Parameters<Session['fixes']>[1], code: number) => readonly CodeAction[]
): TypeScriptDiagnostic {
  const path = diagnostic.fileName;
  const text = path === undefined ? undefined : texts.get(path);
  if (path === undefined || text === undefined || !FIXABLE_CODES.has(diagnostic.code)) {
    return diagnostic;
  }
  const range = {start: computePosition(text, diagnostic.pos), end: computePosition(text, diagnostic.end)};
  const uri = `${FILE_URL_PREFIX}${path}`;
  const fixes = askFixes(path, range, diagnostic.code)
    .flatMap((action): readonly TypeScriptFix[] => {
      const targets = Object.keys(action.edit?.changes ?? {});
      const edits = action.edit?.changes?.[uri] ?? [];
      return targets.length === 1 && edits.length > 0 ? [{title: action.title, edits}] : [];
    })
    .slice(0, MAX_FIXES);
  return fixes.length === 0 ? diagnostic : {...diagnostic, fixes};
}

/** A failed request for fixes costs the problem its fixes, never the check. A crash is still recorded. */
function askFixes(request: () => readonly CodeAction[]): readonly CodeAction[] {
  try {
    return request();
  } catch {
    return [];
  }
}
