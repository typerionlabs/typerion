import {readFileSync} from 'node:fs';

import {describe, expect, it} from 'vite-plus/test';

import {copyNativeCompilers} from '#/nativeFiles.ts';

/*
 * Constants.
 */

/** The first bytes of every WebAssembly module. */
const WASM_MAGIC = '0061736d';

/** Each crate's heading in the Lua checker's `LICENSES`, as `# <name> <version> (<SPDX expression>)`. */
const CRATE_HEADING = /^# (\S+) (\S+) \((.+)\)$/gm;

/** Copyleft licenses the published bundle must never carry. */
const BARRED_LICENSE = /\b(A|L)?GPL|SSPL/;

/*
 * Tests.
 */

describe('copyNativeCompilers', () => {
  it('writes the checkers as WebAssembly, each with its license', () => {
    const files = new Map<string, Buffer>();
    copyNativeCompilers().generateBundle.call({
      emitFile: file => {
        files.set(file.fileName, file.source);
        return file.fileName;
      }
    });
    for (const checker of ['tsrs', 'ty']) {
      expect(files.get(`vendor/${checker}/${checker}.wasm`)?.subarray(0, 4).toString('hex')).toBe(WASM_MAGIC);
      expect(files.get(`vendor/${checker}/LICENSE`)?.length).toBeGreaterThan(0);
    }
    expect(files.get('vendor/emmylua/checker_bg.wasm')?.subarray(0, 4).toString('hex')).toBe(WASM_MAGIC);
    expect(files.get('vendor/emmylua/LICENSE')?.length).toBeGreaterThan(0);
    expect(files.get('vendor/emmylua/LICENSES')?.length).toBeGreaterThan(0);
    expect(files.get('vendor/emmylua/SOURCE')?.length).toBeGreaterThan(0);
  });

  it("credits the Lua checker's pinned crates, each with license text and none barred", () => {
    const licenses = readFileSync(new URL('vendor/emmylua/LICENSES', import.meta.url), 'utf8');
    const lockfile = readFileSync(new URL('../scripts/emmylua/Cargo.lock', import.meta.url), 'utf8');
    const crates = [...licenses.matchAll(CRATE_HEADING)];
    const sections = licenses.split(CRATE_HEADING);
    expect(crates.map(([, name]) => name)).toContain('emmy_lsp_types');
    for (const [heading, name, version, license] of crates) {
      expect(lockfile, heading).toContain(`name = "${name}"\nversion = "${version}"\n`);
      expect(license, heading).not.toMatch(BARRED_LICENSE);
    }
    for (const section of sections.slice(1).filter((_, index) => index % 4 === 3)) {
      expect(section).toMatch(/^\n\n## \S/);
    }
  });
});
