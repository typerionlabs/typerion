import {expect, test} from 'vitest';

import {computeDifferingFiles, parseToolchainChannel, parseWasmOptVersion} from '#/tsrs/tsrsFacts.ts';

/*
 * Tests.
 */

test('the wasm-opt version is the major number after "version"', () => {
  expect(parseWasmOptVersion('wasm-opt version 133 (version_133)\n')).toBe('133');
  expect(parseWasmOptVersion('wasm-opt version 1330 (version_1330)')).toBe('1330');
});

test('output that is not wasm-opt’s version has no version', () => {
  expect(parseWasmOptVersion('command not found')).toBeUndefined();
  expect(parseWasmOptVersion('wasm-opt version nightly')).toBeUndefined();
});

test('the toolchain channel is the quoted value of `channel`', () => {
  const toml = '[toolchain]\nchannel = "1.93.0"\ncomponents = ["rustfmt"]\ntargets = ["wasm32-wasip1"]\n';
  expect(parseToolchainChannel(toml)).toBe('1.93.0');
});

test('a toml without a channel has none, and a commented channel is ignored', () => {
  expect(parseToolchainChannel('[toolchain]\n# channel = "1.0.0"\n')).toBeUndefined();
});

test('the differing files are those whose bytes changed or that either side lacks', () => {
  const bytes = (...values: number[]) => Uint8Array.from(values);
  const fresh = new Map([
    ['same', bytes(1, 2)],
    ['changed', bytes(1, 2)],
    ['longer', bytes(1, 2, 3)],
    ['missing', bytes(1)]
  ]);
  const vendored = new Map([
    ['same', bytes(1, 2)],
    ['changed', bytes(1, 3)],
    ['longer', bytes(1, 2)]
  ]);
  expect(computeDifferingFiles(['same', 'changed', 'longer', 'missing', 'unbuilt'], fresh, vendored)).toEqual(
    ['changed', 'longer', 'missing', 'unbuilt']
  );
});

test('identical sets differ nowhere', () => {
  const files = new Map([['a', Uint8Array.from([1])]]);
  expect(computeDifferingFiles(['a'], files, files)).toEqual([]);
});
