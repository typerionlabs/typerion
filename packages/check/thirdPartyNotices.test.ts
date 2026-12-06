import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {describe, expect, it} from 'vite-plus/test';

import {computeThirdPartyNotices} from './thirdPartyNotices.ts';

/*
 * Constants.
 */

/** The DuckDB engine's notices, which the build supplies because its npm package ships none. */
const DUCKDB_NOTICES = new URL('../runtime/src/sandbox/sql/LICENSE-DuckDB.txt', import.meta.url);

/*
 * Tests.
 */

describe('computeThirdPartyNotices', () => {
  it("credits each bundled package once, with its licence text, and none of the workspace's own", () => {
    const root = mkdtempSync(join(tmpdir(), 'check-notices-'));
    const dir = writePackage(root, '@scope/lib', {name: '@scope/lib', version: '1.2.3', license: 'MIT'});
    writeFileSync(join(dir, 'LICENSE.md'), 'The MIT text.\n');

    const notices = computeThirdPartyNotices([
      `${dir}/index.js`,
      `${dir}/lib/more.js`,
      '/repo/packages/format/src/index.ts'
    ]);

    expect(notices).toBe(
      [
        '# Third-party notices',
        '',
        '`cli.js` bundles these npm packages, each under its own licence.',
        '',
        '## @scope/lib@1.2.3 (MIT)',
        '',
        '```text',
        'The MIT text.',
        '```',
        ''
      ].join('\n')
    );
  });

  it('credits the star data only in a bundle that holds the stars notebook', () => {
    const notebook = '/repo/packages/library/src/notebooks/stars.typerion.md?raw';

    expect(computeThirdPartyNotices([notebook])).toContain('https://creativecommons.org/licenses/by-sa/4.0/');
    expect(computeThirdPartyNotices(['/repo/packages/library/src/bindings.ts'])).not.toContain('HYG');
  });

  it('fails the build for a package that names no licence, rather than crediting it as undefined', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-notices-'));
    const dir = writePackage(root, 'unlicensed', {name: 'unlicensed', version: '0.1.0'});
    writeFileSync(join(dir, 'LICENSE'), 'Some text.\n');

    expect(() => computeThirdPartyNotices([`${dir}/index.js`])).toThrow(
      "unlicensed@0.1.0 names no licence in its package.json, so the bundle can't credit it."
    );
  });

  it('fails the build for a package that ships no licence text', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-notices-'));
    const dir = writePackage(root, 'bare', {name: 'bare', version: '0.1.0', license: 'MIT'});

    expect(() => computeThirdPartyNotices([`${dir}/index.js`])).toThrow(
      "bare@0.1.0 ships no licence text, so the bundle can't credit it."
    );
  });

  it('credits a supplied upstream licence only for its pinned version', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-notices-'));
    const dir = writePackage(root, 'native', {name: 'native', version: '1.0.0', license: 'MIT'});
    const modules = [`${dir}/index.js`];
    expect(computeThirdPartyNotices(modules, {'native@1.0.0': 'Upstream MIT text.'})).toContain(
      '## native@1.0.0 (MIT)\n\n```text\nUpstream MIT text.\n```'
    );
    expect(() => computeThirdPartyNotices(modules, {'native@2.0.0': 'Other text.'})).toThrow(
      "native@1.0.0 ships no licence text, so the bundle can't credit it."
    );
  });
});

describe('the DuckDB engine notices', () => {
  it('match the pinned engine and credit the Emscripten runtime linked into it', () => {
    const notices = readFileSync(DUCKDB_NOTICES, 'utf8');
    const {devDependencies} = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')) as {
      readonly devDependencies: Readonly<Record<string, string>>;
    };
    expect(notices.split('\n', 1)[0]).toBe(`DuckDB-Wasm ${devDependencies['@duckdb/duckdb-wasm']}`);
    expect(notices).toContain('\nEmscripten 3.1.71 runtime and system libraries\n');
    expect(notices).toContain('\nmusl libc, as bundled in Emscripten 3.1.71\n');
  });
});

/*
 * Helpers.
 */

/** @sideEffect Writes `root/node_modules/<name>/package.json`. */
function writePackage(root: string, name: string, manifest: Readonly<Record<string, string>>): string {
  const dir = join(root, 'node_modules', name);
  mkdirSync(dir, {recursive: true});
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
  return dir;
}
