import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {installRPackages} from '#/sandbox/r/rInstall.ts';
import type {WebR} from '#/sandbox/r/webR.ts';

/*
 * Constants.
 */

const REPO_URL = 'https://repo.r-wasm.org/bin/emscripten/contrib/4.6/';

/** A made-up package store, keyed as `<R release>/<package>_<version>.tgz`. */
const STORE_URL = 'https://store.example.test/r';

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
  ['iota', '9.0'],
  ['kappa', '1.0'],
  ['rho', '2.0'],
  ['sigma', '3.0'],
  ['tau', '4.0']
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
    const phases: unknown[] = [];

    const result = await installRPackages(webR.webR, 'library(alpha)', {}, undefined, phase =>
      phases.push(phase)
    );

    expect(result).toEqual({
      installed: {
        alpha: {version: '1.0', sha256: await computeSha256Hex(alpha), needs: ['beta']},
        beta: {version: '2.0', sha256: await computeSha256Hex(beta), needs: []}
      },
      bytes: alpha.byteLength + beta.byteLength,
      error: undefined
    });
    expect(webR.mountpoints).toEqual(['/library/alpha', '/library/beta']);
    expect(asked.filter(url => url.endsWith('.tgz'))).toEqual([
      `${REPO_URL}alpha_1.0.tgz`,
      `${REPO_URL}beta_2.0.tgz`
    ]);
    expect(phases).toEqual([
      {phase: 'packages', names: ['alpha']},
      {phase: 'archive-download', name: 'alpha', installed: 0},
      {phase: 'archive-install', name: 'alpha', installed: 0},
      {phase: 'archive-download', name: 'beta', installed: 1},
      {phase: 'archive-install', name: 'beta', installed: 1}
    ]);
    phases.length = 0;
    expect(
      await installRPackages(webR.webR, 'alpha::f()', {}, undefined, phase => phases.push(phase))
    ).toEqual({
      installed: {},
      bytes: 0,
      error: undefined
    });
    expect(phases).toEqual([]);
  });

  test("refuses an archive that isn't the pin's bytes, before R sees it", async () => {
    serve({'gamma_3.1.tgz': await writeArchive('gamma', '3.1')});
    const webR = createWebR();

    const result = await installRPackages(webR.webR, 'gamma::f()', {
      gamma: {version: '3.1', sha256: '0'.repeat(64)}
    });

    expect(result).toEqual({
      installed: {},
      bytes: 0,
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

  test('keeps what a run installed before a mount refuses, for the lock to pin, and installs it once', async () => {
    const psi = await writeArchive('psi', '1.0', 'Imports: omega');
    const omega = await writeArchive('omega', '2.0');
    serve({'psi_1.0.tgz': psi, 'omega_2.0.tgz': omega});
    const pins = {
      psi: {version: '1.0', sha256: await computeSha256Hex(psi)},
      omega: {version: '2.0', sha256: await computeSha256Hex(omega)}
    };
    const webR = createWebR();
    const mount = webR.webR.FS.mount.bind(webR.webR.FS);
    vi.spyOn(webR.webR.FS, 'mount')
      .mockImplementationOnce(mount)
      .mockRejectedValueOnce(new Error('mount refused'))
      .mockImplementation(mount);

    const failed = await installRPackages(webR.webR, 'library(psi)', pins).catch((error: unknown) => error);
    const retried = await installRPackages(webR.webR, 'library(psi)', pins);

    expect(failed).toMatchObject({
      package: {ecosystem: 'cran', name: 'omega'},
      installed: {psi: {...pins.psi, needs: ['omega']}},
      bytes: psi.byteLength
    });
    expect(retried).toEqual({
      installed: {omega: {...pins.omega, needs: []}},
      bytes: omega.byteLength,
      error: undefined
    });
    expect(webR.mountpoints).toEqual(['/library/psi', '/library/omega']);
  });

  test("installs a pinned build from the store when webR's file changed, and says so when no copy matches", async () => {
    const pinned = await writeArchive('kappa', '1.0', 'Depends: R (>= 4.0)');
    const changed = await writeArchive('kappa', '1.0', 'Imports: utils');
    serve({'kappa_1.0.tgz': changed}, url =>
      Promise.resolve(
        url === `${STORE_URL}/4.6/kappa_1.0.tgz` ? new Response(pinned) : new Response('', {status: 404})
      )
    );
    const webR = createWebR();
    const pins = {kappa: {version: '1.0', sha256: await computeSha256Hex(pinned)}};

    const result = await installRPackages(webR.webR, 'library(kappa)', pins, STORE_URL);

    expect(result).toEqual({
      installed: {kappa: {version: '1.0', sha256: await computeSha256Hex(pinned), needs: []}},
      bytes: pinned.byteLength,
      error: undefined
    });
    expect(webR.mountpoints).toEqual(['/library/kappa']);

    serve({'rho_2.0.tgz': changed});
    const missed = await installRPackages(
      createWebR().webR,
      'library(rho)',
      {rho: {version: '2.0', sha256: await computeSha256Hex(pinned)}},
      STORE_URL
    );
    expect(missed).toMatchObject({package: {ecosystem: 'cran', name: 'rho'}});
  });

  test("falls back to the store when webR's repository refuses the file, then names webR's refusal without one", async () => {
    const archive = await writeArchive('sigma', '3.0');
    const refuse = (url: string): Promise<Response> =>
      Promise.resolve(
        url === `${STORE_URL}/4.6/sigma_3.0.tgz` ? new Response(archive) : new Response('', {status: 403})
      );
    serve({}, refuse);
    const pins = {sigma: {version: '3.0', sha256: await computeSha256Hex(archive)}};

    const bare = await installRPackages(createWebR().webR, 'library(sigma)', pins);
    const stored = await installRPackages(createWebR().webR, 'library(sigma)', pins, STORE_URL);

    expect(bare).toMatchObject({package: {ecosystem: 'cran', name: 'sigma'}, installed: {}});
    expect(stored.error).toBeUndefined();
  });

  test("checks the pin's hash on every install, so a package from one store isn't reused for another hash", async () => {
    const first = await writeArchive('upsilon', '1.0');
    const other = await writeArchive('upsilon', '1.0', 'Imports: utils');
    serve({}, url =>
      Promise.resolve(
        url.endsWith('/4.6/upsilon_1.0.tgz') ? new Response(first) : new Response('', {status: 404})
      )
    );
    const webR = createWebR();

    await installRPackages(
      webR.webR,
      'library(upsilon)',
      {upsilon: {version: '1.0', sha256: await computeSha256Hex(first)}},
      STORE_URL
    );
    const rechecked = await installRPackages(
      webR.webR,
      'library(upsilon)',
      {upsilon: {version: '1.0', sha256: await computeSha256Hex(other)}},
      'https://other-store.example.test'
    );

    expect(rechecked.error).toContain('changed since it was pinned');
    expect(webR.mountpoints).toEqual(['/library/upsilon']);
  });

  test("says neither webR nor the store has a hashed pin's version, and reads a store down as one without the file", async () => {
    const asked = serve({});

    const result = await installRPackages(
      createWebR().webR,
      'library(tau)',
      {tau: {version: '3.9', sha256: '0'.repeat(64)}},
      `${STORE_URL}/`
    );

    expect(result).toMatchObject({package: {ecosystem: 'cran', name: 'tau'}, installed: {}});
    expect(asked).toContain(`${STORE_URL}/4.6/tau_3.9.tgz`);
  });

  test('never asks the store for a package whose pin holds no hash, since it could not be checked', async () => {
    const asked = serve({});
    const webR = createWebR();

    const unpinned = await installRPackages(webR.webR, 'library(phi)', {}, STORE_URL);
    const versionOnly = await installRPackages(webR.webR, 'library(chi)', {chi: {version: '1.5'}}, STORE_URL);

    expect(unpinned).toMatchObject({package: {ecosystem: 'cran', name: 'phi'}});
    expect(versionOnly).toMatchObject({package: {ecosystem: 'cran', name: 'chi'}});
    expect(asked.filter(url => url.startsWith(STORE_URL))).toEqual([]);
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
