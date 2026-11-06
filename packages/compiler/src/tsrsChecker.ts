import type {TypeScriptChecker} from '#/types/compile.ts';
import {createSession, memoryFileSystem} from '#/vendor/tsrs/core.js';
import type {WasmModule} from '#/vendor/tsrs/core.js';

/*
 * Types.
 */

/** Node's `WebAssembly`, which `@types/node` 22 doesn't declare, as far as this module uses it. */
type WebAssemblyApi = {readonly compile: (bytes: Uint8Array) => Promise<WasmModule>};

/*
 * Constants.
 */

const WEB_ASSEMBLY = (globalThis as unknown as {readonly WebAssembly: WebAssemblyApi}).WebAssembly;

/**
 * tsrs behind the checker seam. tsrs's diagnostics already take the TypeScript API's shape.
 * @sideEffect Async: compiles the WebAssembly.
 */
export async function loadTsrsChecker(wasm: Uint8Array): Promise<TypeScriptChecker> {
  const module = await WEB_ASSEMBLY.compile(wasm);
  return {
    startSession: (root, files) => {
      const session = createSession(module, {fs: memoryFileSystem({...files}), cwd: root});
      // tsrs wants each open file's version to rise with every change.
      const versions = new Map<string, number>();
      return {
        open: (path, text) => {
          versions.set(path, 1);
          session.open(path, 1, text);
        },
        change: (path, text) => {
          const version = (versions.get(path) ?? 0) + 1;
          versions.set(path, version);
          session.change(path, version, text);
        },
        close: path => {
          versions.delete(path);
          session.close(path);
        },
        check: async paths => {
          const {diagnostics, files} = session.check([...paths]);
          return {diagnostics, emitted: new Map(Object.entries(files))};
        },
        dispose: () => {
          session.dispose();
        }
      };
    }
  };
}
