import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {installRPackages} from '#/sandbox/r/rInstall.ts';
import type {WebR} from '#/sandbox/r/webR.ts';

/*
 * Constants.
 */

const REPO_URL = 'https://repo.r-wasm.org/bin/emscripten/contrib/4.6/';

const TAR_BLOCK = 512;

/** The repository's index. Each test uses packages of its own, since a webR keeps what it installed. */
const INDEX = [
  ['alpha', '1.0'],
  ['beta', '2.0'],
  ['gamma', '3.1'],
  ['delta', '4.0'],
  ['epsilon', '5.0'],
  ['zeta', '6.0'],
  ['eta', '7.0'],
  ['theta', '8.0'],
  ['iota', '9.0']
]
  .map(([name, version]) => `Package: ${name}\nVersion: ${version}`)
  .join('\n\n');

/*
 * Tests.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('installRPackages', () => {
  test('does not attribute a repository index failure to a package', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));

    const result = await installRPackages(createWebR().webR, 'library(alpha)', {});

    expect(result.error).toEqual(expect.any(String));
    expect(result.installed).toEqual({});
    expect(result).not.toHaveProperty('package');
  });

  test("mounts each package and what its own description says it needs, and reports each archive's hash", async () => {
    const alpha = await writeArchive('alpha', '1.0', 'Imports: beta (>= 1.0), utils');
    const beta = await writeArchive('beta', '2.0');
    const asked = serve({'alpha_1.0.tgz': alpha, 'beta_2.0.tgz': beta});
    const webR = createWebR();

    const result = await installRPackages(webR.webR, 'library(alpha)', {});

    expect(result).toEqual({
      installed: {
        alpha: {version: '1.0', sha256: await computeSha256Hex(alpha)},
        beta: {version: '2.0', sha256: await computeSha256Hex(beta)}
      },
      error: undefined
    });
    expect(webR.mountpoints).toEqual(['/library/alpha', '/library/beta']);
    expect(asked.filter(url => url.endsWith('.tgz'))).toEqual([
      `${REPO_URL}alpha_1.0.tgz`,
      `${REPO_URL}beta_2.0.tgz`
    ]);
    expect(await installRPackages(webR.webR, 'alpha::f()', {})).toEqual({installed: {}, error: undefined});
  });

  test("refuses an archive that isn't the pin's bytes, before R sees it", async () => {
    serve({'gamma_3.1.tgz': await writeArchive('gamma', '3.1')});
    const webR = createWebR();

    const result = await installRPackages(webR.webR, 'gamma::f()', {
      gamma: {version: '3.1', sha256: '0'.repeat(64)}
    });

    expect(result).toEqual({
      installed: {},
      error: expect.any(String),
      package: {ecosystem: 'cran', name: 'gamma'}
    });
    expect(webR.mountpoints).toEqual([]);
  });

  test('installs nothing unpinned for a cell whose packages the lock pins, nor reads the index', async () => {
    const zeta = await writeArchive('zeta', '6.0', 'Imports: eta');
    const asked = serve({'zeta_6.0.tgz': zeta, 'eta_7.0.tgz': await writeArchive('eta', '7.0')});
    const webR = createWebR();

    const result = await installRPackages(webR.webR, 'library(zeta)', {
      zeta: {version: '6.0', sha256: await computeSha256Hex(zeta)}
    });

    expect(result.error).toEqual(expect.any(String));
    expect(result).toMatchObject({package: {ecosystem: 'cran', name: 'eta'}});
    expect(webR.mountpoints).toEqual(['/library/zeta']);
    expect(asked).toEqual([`${REPO_URL}zeta_6.0.tgz`]);
  });

  test('installs a package again when the lock pins another version than this webR has', async () => {
    serve({
      'theta_8.0.tgz': await writeArchive('theta', '8.0'),
      'theta_7.9.tgz': await writeArchive('theta', '7.9')
    });
    const webR = createWebR();

    await installRPackages(webR.webR, 'library(theta)', {});
    const repinned = await installRPackages(webR.webR, 'library(theta)', {theta: {version: '7.9'}});

    expect(Object.keys(repinned.installed)).toEqual(['theta']);
    expect(webR.mountpoints).toEqual(['/library/theta', '/library/theta']);
  });

  test('refuses an archive that holds another package than its name says', async () => {
    serve({'iota_9.0.tgz': await writeArchive('alpha', '9.0')});
    const webR = createWebR();

    const result = await installRPackages(webR.webR, 'library(iota)', {});

    expect(result.error).toEqual(expect.any(String));
    expect(result).toMatchObject({package: {ecosystem: 'cran', name: 'iota'}});
    expect(webR.mountpoints).toEqual([]);
  });

  test('says when a pinned version is gone, and which the repository serves now', async () => {
    serve({});

    const result = await installRPackages(createWebR().webR, 'library(delta)', {delta: {version: '3.9'}});

    expect(result.error).toEqual(expect.any(String));
    expect(result).toMatchObject({package: {ecosystem: 'cran', name: 'delta'}});
  });

  test("names a download that failed, so the cell's error says why", async () => {
    serve({}, () => Promise.reject(new TypeError('Failed to fetch')));

    const result = await installRPackages(createWebR().webR, 'library(epsilon)', {});

    expect(result.error).toEqual(expect.any(String));
    expect(result).toMatchObject({package: {ecosystem: 'cran', name: 'epsilon'}});
  });

  test.each(['direct', 'dependency'] as const)(
    'attributes a corrupt package archive to its %s request',
    async kind => {
      const corrupt = new Uint8Array([0, 1, 2]).buffer;
      const parent = await writeArchive('mu', '1.0', 'Imports: nu');
      serve({'mu_1.0.tgz': parent, 'nu_1.0.tgz': corrupt});
      const webR = createWebR();
      const pins = {
        mu: {version: '1.0', sha256: await computeSha256Hex(parent)},
        nu: {version: '1.0', sha256: await computeSha256Hex(corrupt)}
      };
      const source = kind === 'direct' ? 'library(nu)' : 'library(mu)';

      const result = await installRPackages(webR.webR, source, pins).catch((error: unknown) => error);

      expect(result).toBeInstanceOf(Error);
      expect(result).toMatchObject({
        package: {ecosystem: 'cran', name: 'nu'}
      });
      expect(webR.mountpoints).toEqual(kind === 'direct' ? [] : ['/library/mu']);
    }
  );

  test('keeps the package identity when its mount refuses', async () => {
    const archive = await writeArchive('lambda', '1.0');
    serve({'lambda_1.0.tgz': archive});
    const webR = createWebR();
    vi.spyOn(webR.webR.FS, 'mount').mockRejectedValue(new Error('mount refused'));

    const result = await installRPackages(webR.webR, 'library(lambda)', {
      lambda: {version: '1.0', sha256: await computeSha256Hex(archive)}
    }).catch((error: unknown) => error);

    expect(result).toBeInstanceOf(Error);
    expect(result).toMatchObject({
      package: {ecosystem: 'cran', name: 'lambda'}
    });
    expect(webR.mountpoints).toEqual([]);
  });
});

/*
 * Helpers.
 */

/**
 * @sideEffect Stubs `fetch` with the index and `archives`, by file name, and `onArchive` for any other.
 * @returns Each URL asked for, in order.
 */
function serve(
  archives: Readonly<Record<string, ArrayBuffer>>,
  onArchive: (url: string) => Promise<Response> = () => Promise.resolve(new Response('', {status: 404}))
): readonly string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    if (url === `${REPO_URL}PACKAGES.gz`) {
      return new Response(await gzip(new TextEncoder().encode(INDEX)));
    }
    const archive = archives[url.slice(REPO_URL.length)];
    return archive === undefined ? onArchive(url) : new Response(archive);
  });
  return asked;
}

/** A webR that records where each build mounts, with its library at `/library`. */
function createWebR(): {readonly webR: WebR; readonly mountpoints: string[]} {
  const mountpoints: string[] = [];
  const shelter = {
    REnvironment: function (bindings: Readonly<Record<string, string>>) {
      return Promise.resolve(bindings);
    },
    captureR: (_code: string, options: {readonly env: unknown}) =>
      Promise.resolve({
        result: {toJs: () => Promise.resolve({values: [`/library/${(options.env as {name: string}).name}`]})},
        output: []
      }),
    purge: () => Promise.resolve()
  };
  const webR = {
    Shelter: function () {
      return Promise.resolve(shelter);
    },
    FS: {
      mount: (_type: string, _options: unknown, mountpoint: string) => {
        mountpoints.push(mountpoint);
        return Promise.resolve();
      },
      writeFile: () => Promise.resolve()
    }
  } as unknown as WebR;
  return {webR, mountpoints};
}

/** A gzipped webR build holding only its `DESCRIPTION`, whose index the hint at its end points to. */
async function writeArchive(name: string, version: string, needs = ''): Promise<ArrayBuffer> {
  const description = new TextEncoder().encode(`Package: ${name}\nVersion: ${version}\n${needs}\n`);
  const tar = new Uint8Array(TAR_BLOCK * 6);
  tar.set(description, TAR_BLOCK);
  const index = {
    files: [{filename: '/DESCRIPTION', start: TAR_BLOCK, end: TAR_BLOCK + description.byteLength}]
  };
  const json = new TextEncoder().encode(JSON.stringify(index));
  tar.set(json, TAR_BLOCK * 3);
  const hint = new DataView(tar.buffer, tar.byteLength - 16);
  hint.setInt32(0, 2003133010);
  hint.setInt32(8, 3);
  hint.setInt32(12, json.byteLength);
  return gzip(tar);
}

async function gzip(bytes: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

async function computeSha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}
