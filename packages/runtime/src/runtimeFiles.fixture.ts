/*
 * One runtime file whose pin is of short known bytes, for suites that replace the real list, whose
 * files are megabytes each.
 */

import type {RuntimeFile} from '#/runtimeFiles.ts';

/*
 * Constants.
 */

export const PINNED_BYTES = new TextEncoder().encode('wasm bytes');

export const OTHER_BYTES = new TextEncoder().encode('other bytes');

export const TEST_FILE: RuntimeFile = {
  url: 'https://webr.cdn.example/v0.6.0/R.wasm',
  sha256: 'qB0W8pb/Lr2y3+LuD7tTK6YC2h7595f4se2z6Yf89ds=',
  key: 'webr/R.wasm',
  servedPath: '/webr/0.6.0/R.wasm'
};

/*
 * Helpers.
 */

/** A fresh copy, since a transfer or a test may detach the one it is given. */
export function copyBytes(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}
