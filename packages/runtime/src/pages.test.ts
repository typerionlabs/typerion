import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {afterAll, describe, expect, it} from 'vite-plus/test';

import {readFramePagesText, readSandboxFile} from '#/pages.ts';
import {CHART_FONT_FACES} from '#/theme.ts';

/*
 * Constants.
 */

/** A staged build and a sibling whose name starts with the build's, as `sandbox-x` beside `sandbox`. */
const PARENT = mkdtempSync(join(tmpdir(), 'sandbox-root-'));
const ROOT = join(PARENT, 'sandbox');
const SIBLING = join(PARENT, 'sandbox-x');

/*
 * Tests.
 */

describe('readSandboxFile under a given root', () => {
  mkdirSync(ROOT);
  mkdirSync(SIBLING);
  writeFileSync(join(ROOT, 'runtime.html'), '<p>runtime</p>');
  writeFileSync(join(ROOT, 'engine.wasm'), Uint8Array.of(0, 97, 115, 109));
  writeFileSync(join(PARENT, 'outside.html'), '<p>outside</p>');
  writeFileSync(join(SIBLING, 'runtime.html'), '<p>sibling</p>');
  afterAll(() => {
    rmSync(PARENT, {recursive: true, force: true});
  });

  it('reads a file of the root by the path it is served at', () => {
    expect(readSandboxFile('/runtime.html', ROOT)?.content.toString('utf8')).toBe('<p>runtime</p>');
  });

  it('serves Wasm bytes with the streaming compilation content type', () => {
    const file = readSandboxFile('/engine.wasm', ROOT);
    expect(file?.contentType).toBe('application/wasm');
    expect(file?.content).toEqual(Buffer.from([0, 97, 115, 109]));
  });

  it('serves the built-in TopoJSON as JSON', () => {
    const file = readSandboxFile('/data/countries-110m.json');
    expect(file?.contentType).toBe('application/json; charset=utf-8');
    const topology = JSON.parse(file?.content.toString('utf8') ?? '{}') as {
      objects: {countries: {geometries: readonly unknown[]}};
    };
    expect(topology.objects.countries.geometries).toHaveLength(177);
  });

  it('serves built-in CSV data as CSV', () => {
    const file = readSandboxFile('/data/exoplanets.csv');
    expect(file?.contentType).toBe('text/csv; charset=utf-8');
    expect(file?.content.toString('utf8').split('\n')[0]).toContain('pl_name,hostname,discoverymethod');
  });

  it('invalidates a recorded frame when font bytes change at the same URL', () => {
    const build = join(ROOT, 'frames');
    mkdirSync(join(build, 'fonts'), {recursive: true});
    writeFileSync(join(build, 'view.html'), '<p>view</p>');
    writeFileSync(join(build, 'display.html'), '<p>display</p>');
    for (const face of CHART_FONT_FACES) {
      writeFileSync(join(build, face.path), Uint8Array.of(0, 128));
    }
    const before = readFramePagesText(build);
    writeFileSync(join(build, CHART_FONT_FACES[0]!.path), Uint8Array.of(0, 129));
    expect(readFramePagesText(build)).not.toBe(before);
  });

  it('reads nothing outside the root through `..`', () => {
    expect(readSandboxFile('/../outside.html', ROOT)).toBeUndefined();
  });

  it('reads nothing from a sibling whose name starts with the root', () => {
    expect(readSandboxFile('/../sandbox-x/runtime.html', ROOT)).toBeUndefined();
  });
});
