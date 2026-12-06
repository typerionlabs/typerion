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
  'vendor/tsrs/LICENSES',
  'vendor/tsrs/NOTICE',
  'vendor/ty/ty.wasm',
  'vendor/ty/LICENSE',
  'vendor/ty/LICENSES',
  'vendor/ty/COMMIT',
  'vendor/ty/SOURCE',
  'vendor/emmylua/checker_bg.wasm',
  'vendor/emmylua/LICENSE',
  'vendor/emmylua/LICENSES',
  'vendor/emmylua/SOURCE'
] as const;

const SCIENTIFIC_TYPE_FILES = [
  'vendor/python-types/pandas-numpy.json.gz',
  'vendor/python-types/LICENSES',
  'vendor/python-types/SOURCE'
] as const;

/*
 * Helpers.
 */

/** A build plugin that ships each selected checker's files, licenses and source pins beside its bundle. */
export function copyNativeCompilers(options: {readonly pythonPackageTypes?: 'scientific'} = {}): {
  readonly name: string;
  readonly generateBundle: (this: AssetEmitter) => void;
} {
  const files =
    options.pythonPackageTypes === 'scientific' ? [...NATIVE_FILES, ...SCIENTIFIC_TYPE_FILES] : NATIVE_FILES;
  return {
    name: 'copy-native-compilers',
    generateBundle() {
      for (const fileName of files) {
        this.emitFile({type: 'asset', fileName, source: readFileSync(new URL(fileName, import.meta.url))});
      }
    }
  };
}
