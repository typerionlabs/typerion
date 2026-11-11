/*
 * The native checkers' files, which a bundled Node entry ships beside itself so `loadCompileTools`
 * finds its Wasm at the same relative path. Their licenses and source pins travel with the binaries.
 * This module imports nothing of the package's own, so a build config can load it as source.
 */

import {readFileSync} from 'node:fs';

/*
 * Types.
 */

/** The part of a bundler's plugin context the copy needs, which Vite's and Rollup's both satisfy. */
export type AssetEmitter = {
  readonly emitFile: (file: {
    readonly type: 'asset';
    readonly fileName: string;
    readonly source: Buffer;
  }) => string;
};

/*
 * Constants.
 */

const NATIVE_FILES = [
  'vendor/tsrs/tsrs.wasm',
  'vendor/tsrs/LICENSE',
  'vendor/tsrs/NOTICE',
  'vendor/ty/ty.wasm',
  'vendor/ty/LICENSE',
  'vendor/ty/COMMIT',
  'vendor/ty/SOURCE'
] as const;

/*
 * Helpers.
 */

/** A build plugin that writes every native file beside the bundle, at the path it has here. */
export function copyNativeCompilers(): {
  readonly name: string;
  readonly generateBundle: (this: AssetEmitter) => void;
} {
  return {
    name: 'copy-native-compilers',
    generateBundle() {
      for (const fileName of NATIVE_FILES) {
        this.emitFile({type: 'asset', fileName, source: readFileSync(new URL(fileName, import.meta.url))});
      }
    }
  };
}
