import {readFileSync} from 'node:fs';

import {describe, expect, it} from 'vite-plus/test';

import {copyNativeCompilers} from '#/nativeFiles.ts';

/*
 * Constants.
 */

/** The first bytes of every WebAssembly module. */
const WASM_MAGIC = '0061736d';

/** Each crate's heading in a Rust checker's `LICENSES`, as `# <name> <version> (<SPDX expression>)`. */
const CRATE_HEADING = /^# (\S+) (\S+) \((.+)\)$/gm;

/** The heading that opens the standard library's part of a `LICENSES`, after the resolved crates. */
const STD_HEADING = '\n# rust-std ';

/** Copyleft licenses the published bundle must never carry. */
const BARRED_LICENSE = /\b(A|L)?GPL|SSPL/;

/** Each Rust checker's `LICENSES`, with a part it links that an incomplete list tends to miss. */
const RUST_CHECKERS = [
  {licenses: 'vendor/emmylua/LICENSES', linked: 'emmy_lsp_types'},
  {licenses: 'vendor/ty/LICENSES', linked: 'typeshed'},
  {licenses: 'vendor/tsrs/LICENSES', linked: 'wasi-libc'}
] as const;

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
      expect(files.get(`vendor/${checker}/LICENSES`)?.length).toBeGreaterThan(0);
    }
    expect(files.get('vendor/emmylua/checker_bg.wasm')?.subarray(0, 4).toString('hex')).toBe(WASM_MAGIC);
    expect(files.get('vendor/emmylua/LICENSE')?.length).toBeGreaterThan(0);
    expect(files.get('vendor/emmylua/LICENSES')?.length).toBeGreaterThan(0);
    expect(files.get('vendor/emmylua/SOURCE')?.length).toBeGreaterThan(0);
  });

  it.each(RUST_CHECKERS)(
    'credits each part $licenses covers with its text, none barred',
    ({licenses, linked}) => {
      const text = readFileSync(new URL(licenses, import.meta.url), 'utf8');
      const crates = [...text.matchAll(CRATE_HEADING)];
      expect(text).toContain(STD_HEADING);
      expect(crates.map(([, name]) => name)).toContain(linked);
      for (const [heading, , , license] of crates) {
        expect(license, heading).not.toMatch(BARRED_LICENSE);
      }
      const bodies = text.split(CRATE_HEADING).filter((_, index) => index % 4 === 0);
      for (const section of bodies.slice(1)) {
        expect(section).toMatch(/^\n\n## \S/);
      }
    }
  );

  it("credits only the Lua checker's pinned crates", () => {
    const licenses = readFileSync(new URL('vendor/emmylua/LICENSES', import.meta.url), 'utf8');
    const lockfile = readFileSync(new URL('../scripts/emmylua/Cargo.lock', import.meta.url), 'utf8');
    const resolved = licenses.slice(0, licenses.indexOf(STD_HEADING));
    for (const [heading, name, version] of resolved.matchAll(CRATE_HEADING)) {
      expect(lockfile, heading).toContain(`name = "${name}"\nversion = "${version}"\n`);
    }
  });
});
