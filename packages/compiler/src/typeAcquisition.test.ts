import {afterEach, describe, expect, it, vi} from 'vite-plus/test';

import {createCdnClient} from '#/cdnClient.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import type {FakeResponse} from '#/fakeFetch.fixture.ts';
import {
  checkIsPackageSpecifier,
  createTypeAcquisition,
  listDeclarationReferences,
  parsePackageSpecifier,
  rewriteDeclarationReferences
} from '#/typeAcquisition.ts';
import type {TypeAcquisition} from '#/typeAcquisition.ts';

/*
 * Constants.
 */

/** The ceiling in `cdnClient.ts`, which these tests reach on purpose. */
const MAX_FILE_BYTES = 8_000_000;

/** A package's file ceiling for the tests that reach it, so they walk a few files rather than thousands. */
const TEST_PACKAGE_FILES = 8;

const MAX_ACQUISITION_CHARS = 64_000_000;
const MAX_PACKAGE_CHARS = 32_000_000;
const MAX_CONCURRENT_REQUESTS = 32;
const SIBLING_WALK_DELAY_MS = 50;

const LIB_TYPES = 'https://esm.sh/lib@1.0.0/index.d.ts';

/** A declaration file just under the ceiling on one file's size, so four come near a package's. */
const LARGE_TEXT = 'x'.repeat(7_900_000);

/*
 * Tests.
 */

describe('parsePackageSpecifier', () => {
  it('splits plain and scoped names from their subpaths', () => {
    expect(parsePackageSpecifier('axios')).toEqual({name: 'axios', subpath: ''});
    expect(parsePackageSpecifier('react-dom/client')).toEqual({name: 'react-dom', subpath: '/client'});
    expect(parsePackageSpecifier('@tanstack/react-charts')).toEqual({
      name: '@tanstack/react-charts',
      subpath: ''
    });
    expect(parsePackageSpecifier('@tanstack/react-charts@1.2.0/core')).toEqual({
      name: '@tanstack/react-charts',
      version: '1.2.0',
      subpath: '/core'
    });
    expect(parsePackageSpecifier('lit-html@3.3.3')).toEqual({
      name: 'lit-html',
      version: '3.3.3',
      subpath: ''
    });
  });
});

describe('checkIsPackageSpecifier', () => {
  it('accepts npm packages and rejects cells, the built-in module, URLs, and paths', () => {
    expect(['axios', '@tanstack/react-charts', 'react/jsx-runtime'].map(checkIsPackageSpecifier)).toEqual([
      true,
      true,
      true
    ]);
    expect(
      ['cell:config', 'typerion:view', 'https://esm.sh/x', './local'].map(checkIsPackageSpecifier)
    ).toEqual([false, false, false, false]);
  });
});

describe('declaration references', () => {
  const declaration = `/// <reference path="./global.d.ts" />
/// <reference types="node" />
import * as CSS from "https://esm.sh/csstype@3.2.3/index.d.ts";
import React = require("https://esm.sh/@types/react@19.3.0/index.d.ts");
export { Chart } from './Chart.d.ts';
type Lazy = typeof import('./lazy.d.ts');`;

  it('lists every kind of reference once', () => {
    expect(listDeclarationReferences(declaration)).toEqual([
      './global.d.ts',
      'node',
      'https://esm.sh/csstype@3.2.3/index.d.ts',
      'https://esm.sh/@types/react@19.3.0/index.d.ts',
      './Chart.d.ts',
      './lazy.d.ts'
    ]);
  });

  it('points fetched references at in-memory paths and leaves the rest alone', () => {
    const rewritten = rewriteDeclarationReferences(
      declaration,
      new Map([
        ['https://esm.sh/csstype@3.2.3/index.d.ts', 'https://esm.sh/csstype@3.2.3/index.d.ts'],
        ['./Chart.d.ts', 'https://esm.sh/@tanstack/react-charts@1.1.0/dist/Chart.d.ts']
      ])
    );

    expect(rewritten).toContain('import * as CSS from "/esm.sh/csstype@3.2.3/index.d.ts";');
    expect(rewritten).toContain(
      "export { Chart } from '/esm.sh/@tanstack/react-charts@1.1.0/dist/Chart.d.ts';"
    );
    expect(rewritten).toContain('/// <reference types="node" />');
  });

  it('writes a reference whose path holds `$&` as it is, not as a replacement pattern', () => {
    const rewritten = rewriteDeclarationReferences(
      "export * from './a$&.d.ts';",
      new Map([['./a$&.d.ts', 'https://esm.sh/lib@1.0.0/a$&.d.ts']])
    );

    expect(rewritten).toBe("export * from '/esm.sh/lib@1.0.0/a$&.d.ts';");
  });
});

describe('createTypeAcquisition', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries a package that was unreachable, but not one that is missing', async () => {
    const requests: string[] = [];
    let isOnline = false;
    const offlineThenOnline = (async (input: string | URL | Request, init?: RequestInit) => {
      if (!isOnline) {
        throw new TypeError('Failed to fetch');
      }
      return createFakeFetch(
        {
          'HEAD https://esm.sh/lib?target=es2022': {headers: {'x-esm-path': '/lib@1.0.0/es2022/lib.mjs'}}
        },
        requests
      )(input, init);
    }) as typeof fetch;
    const acquisition = createAcquisition(offlineThenOnline);

    await acquisition.acquire(['lib']);
    expect(acquisition.getFailures().get('lib')).toMatch(/Could not reach/);

    isOnline = true;
    await acquisition.acquire(['lib', 'typo-package']);
    await acquisition.acquire(['typo-package']);

    expect(acquisition.getPackages().get('lib')?.moduleUrl).toBe('https://esm.sh/lib@1.0.0?target=es2022');
    expect(acquisition.getFailures().get('lib')).toBeUndefined();
    expect(requests.filter(request => request.includes('typo-package'))).toHaveLength(1);
  });

  it('imports pixi.js bundled, since its default build draws nothing', async () => {
    const acquisition = createAcquisition(
      createFakeFetch({
        'HEAD https://esm.sh/pixi.js?target=es2022': {
          headers: {'x-esm-path': '/pixi.js@8.22.0/es2022/pixi.mjs'}
        }
      })
    );

    await acquisition.acquire(['pixi.js']);

    expect(acquisition.getPackages().get('pixi.js')?.moduleUrl).toBe(
      'https://esm.sh/pixi.js@8.22.0?bundle&target=es2022'
    );
  });

  it('resolves a pinned package at its version, never asking esm.sh for the newest', async () => {
    const requests: string[] = [];
    const acquisition = createAcquisition(
      createFakeFetch({'HEAD https://esm.sh/axios@1.20.0?target=es2022': {}}, requests)
    );

    acquisition.pin(new Map([['axios', '1.20.0']]));
    await acquisition.acquire(['axios']);

    expect(acquisition.getPackages().get('axios')?.moduleUrl).toBe(
      'https://esm.sh/axios@1.20.0?target=es2022'
    );
    expect(acquisition.getVersions().get('axios')).toBe('1.20.0');
    expect(requests).not.toContain('HEAD https://esm.sh/axios?target=es2022');
  });

  it("resolves an imported notebook's versioned specifier beside the notebook's own pin", async () => {
    const requests: string[] = [];
    const acquisition = createAcquisition(
      createFakeFetch(
        {
          'HEAD https://esm.sh/lit-html@2.8.0?target=es2022': {
            headers: {'x-typescript-types': 'https://esm.sh/lit-html@2.8.0/lit-html.d.ts'}
          },
          'GET https://esm.sh/lit-html@2.8.0/lit-html.d.ts': {text: 'export declare const two: 2;'},
          'HEAD https://esm.sh/lit-html@3.3.3?target=es2022': {
            headers: {'x-typescript-types': 'https://esm.sh/lit-html@3.3.3/lit-html.d.ts'}
          },
          'GET https://esm.sh/lit-html@3.3.3/lit-html.d.ts': {text: 'export declare const three: 3;'}
        },
        requests
      )
    );

    acquisition.pin(new Map([['lit-html', '2.8.0']]));
    await acquisition.acquire(['lit-html', 'lit-html@3.3.3']);

    const own = acquisition.getPackages().get('lit-html');
    const imported = acquisition.getPackages().get('lit-html@3.3.3');
    expect(own?.moduleUrl).toBe('https://esm.sh/lit-html@2.8.0?target=es2022');
    expect(imported?.moduleUrl).toBe('https://esm.sh/lit-html@3.3.3?target=es2022');
    // Each version's types sit at a path of their own, so the program holds both.
    expect(own?.typesPath).toContain('lit-html@2.8.0');
    expect(imported?.typesPath).toContain('lit-html@3.3.3');
    expect(acquisition.getVersions().get('lit-html')).toBe('2.8.0');
  });

  it('walks a package again after a declaration fetch kept failing, and keeps every file', async () => {
    const flakyUrl = 'https://esm.sh/lib@1.0.0/b.d.ts';
    // \`let\` for the one switch that ends the outage.
    let isFlakyDown = true;
    const head = {
      headers: {
        'x-esm-path': '/lib@1.0.0/es2022/lib.mjs',
        'x-typescript-types': 'https://esm.sh/lib@1.0.0/index.d.ts'
      }
    };
    const answer = createFakeFetch({
      'HEAD https://esm.sh/lib?target=es2022': head,
      // The second try asks for the version the first one pinned.
      'HEAD https://esm.sh/lib@1.0.0?target=es2022': head,
      'GET https://esm.sh/lib@1.0.0/index.d.ts': {text: "export * from './b.d.ts';"},
      [`GET ${flakyUrl}`]: {text: 'export const b: 2;'}
    });
    const flaky = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (isFlakyDown && url === flakyUrl) {
        throw new TypeError('NetworkError when attempting to fetch resource.');
      }
      return answer(input, init);
    }) as typeof fetch;
    const acquisition = createAcquisition(flaky);
    // The waits between tries pass at once, rather than over a second of real time.
    vi.useFakeTimers();
    const acquireOnce = async (): Promise<void> => {
      const acquiring = acquisition.acquire(['lib']);
      await vi.runAllTimersAsync();
      await acquiring;
    };

    await acquireOnce();
    expect(acquisition.getPackages().get('lib')?.moduleUrl).toBe('https://esm.sh/lib@1.0.0?target=es2022');
    expect(acquisition.getUnreachable()).toEqual(new Set(['lib']));

    isFlakyDown = false;
    await acquireOnce();

    expect(acquisition.getUnreachable()).toEqual(new Set());
    expect([...acquisition.getFiles().keys()].toSorted()).toEqual([
      '/esm.sh/lib@1.0.0/b.d.ts',
      '/esm.sh/lib@1.0.0/index.d.ts'
    ]);
  });

  it('records a package only once every walk has written its file, after a walk failed once', async () => {
    vi.useFakeTimers();
    const head = {
      headers: {
        'x-esm-path': '/lib@1.0.0/es2022/lib.mjs',
        'x-typescript-types': 'https://esm.sh/lib@1.0.0/index.d.ts'
      }
    };
    const answer = createFakeFetch({
      'HEAD https://esm.sh/lib?target=es2022': head,
      // The second pass asks for the version the first one pinned.
      'HEAD https://esm.sh/lib@1.0.0?target=es2022': head,
      'GET https://esm.sh/lib@1.0.0/index.d.ts': {
        text: "export * from './a.d.ts';\nexport * from './b.d.ts';"
      },
      'GET https://esm.sh/lib@1.0.0/a.d.ts': {text: "export * from './slow.d.ts';"},
      'GET https://esm.sh/lib@1.0.0/slow.d.ts': {text: 'export const slow: 1;'},
      'GET https://esm.sh/lib@1.0.0/b.d.ts': {text: 'export const b: 2;'}
    });
    // `let` for the one failure, which strikes `b.d.ts` while `slow.d.ts` is still on its way.
    let hasFailed = false;
    const failsOnce = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      const response = await answer(input, init);
      if (url.endsWith('/slow.d.ts')) {
        await new Promise(resolve => setTimeout(resolve, SIBLING_WALK_DELAY_MS));
      }
      if (url.endsWith('/b.d.ts') && !hasFailed) {
        hasFailed = true;
        return new Response(
          new ReadableStream({
            pull: controller => controller.error(new Error('too much recursion'))
          })
        );
      }
      return response;
    }) as typeof fetch;
    const acquisition = createAcquisition(failsOnce);

    // Snapshot at completion so advancing fake time cannot hide an unfinished sibling walk.
    const completed = acquisition.acquire(['lib']).then(() => ({
      failures: acquisition.getFailures(),
      hasPackage: acquisition.getPackages().has('lib'),
      files: [...acquisition.getFiles().keys()].toSorted()
    }));
    await vi.runAllTimersAsync();
    const state = await completed;

    expect(state.failures.get('lib')).toBeUndefined();
    expect(state.hasPackage).toBe(true);
    expect(state.files).toEqual([
      '/esm.sh/lib@1.0.0/a.d.ts',
      '/esm.sh/lib@1.0.0/b.d.ts',
      '/esm.sh/lib@1.0.0/index.d.ts',
      '/esm.sh/lib@1.0.0/slow.d.ts'
    ]);
  });

  it('pins a version, crawls declarations once, and stores redirected files at their final URL', async () => {
    const requests: string[] = [];
    const acquisition = createAcquisition(
      createFakeFetch(
        {
          'HEAD https://esm.sh/lib?target=es2022': {
            headers: {
              'x-esm-path': '/lib@2.0.0/es2022/lib.mjs',
              'x-typescript-types': 'https://esm.sh/lib@~2.0.0/index.d.ts'
            }
          },
          'GET https://esm.sh/lib@~2.0.0/index.d.ts': {
            url: 'https://esm.sh/lib@2.0.0/index.d.ts',
            text: "export * from './a.d.ts';\nexport * from './b.d.ts';"
          },
          'GET https://esm.sh/lib@2.0.0/a.d.ts': {text: "export * from './b.d.ts';\nexport const a: 1;"},
          'GET https://esm.sh/lib@2.0.0/b.d.ts': {text: 'export const b: 2;'},
          'HEAD https://esm.sh/lib@2.0.0/sub?target=es2022': {
            headers: {
              'x-esm-path': '/lib@2.0.0/es2022/sub.mjs',
              'x-typescript-types': 'https://esm.sh/lib@2.0.0/b.d.ts'
            }
          }
        },
        requests
      )
    );

    await acquisition.acquire(['lib/sub', 'lib']);

    expect(acquisition.getPackages().get('lib')).toEqual({
      specifier: 'lib',
      moduleUrl: 'https://esm.sh/lib@2.0.0?target=es2022',
      typesPath: '/esm.sh/lib@2.0.0/index.d.ts',
      isTypesTruncated: false
    });
    expect(acquisition.getPackages().get('lib/sub')?.moduleUrl).toBe(
      'https://esm.sh/lib@2.0.0/sub?target=es2022'
    );
    expect([...acquisition.getFiles().keys()].toSorted()).toEqual([
      '/esm.sh/lib@2.0.0/a.d.ts',
      '/esm.sh/lib@2.0.0/b.d.ts',
      '/esm.sh/lib@2.0.0/index.d.ts'
    ]);
    expect(requests.filter(request => request.endsWith('b.d.ts'))).toHaveLength(1);
  });

  it('finishes when declaration files reference each other in a cycle', async () => {
    const acquisition = createAcquisition(
      createFakeFetch({
        'HEAD https://esm.sh/loop?target=es2022': {
          headers: {
            'x-esm-path': '/loop@1.0.0/es2022/loop.mjs',
            'x-typescript-types': 'https://esm.sh/loop@1.0.0/a.d.ts'
          }
        },
        'GET https://esm.sh/loop@1.0.0/a.d.ts': {
          text: '/// <reference path="./b.d.ts" />\nexport const a: 1;'
        },
        'GET https://esm.sh/loop@1.0.0/b.d.ts': {text: "import './a.d.ts';\nexport const b: 2;"}
      })
    );

    await acquisition.acquire(['loop']);

    expect([...acquisition.getFiles().keys()].toSorted()).toEqual([
      '/esm.sh/loop@1.0.0/a.d.ts',
      '/esm.sh/loop@1.0.0/b.d.ts'
    ]);
  });

  it("finds a subpath's types through the types package when esm.sh names none", async () => {
    const acquisition = createAcquisition(
      createFakeFetch({
        'HEAD https://esm.sh/lib/addons/tool.js?target=es2022': {
          headers: {'x-esm-path': '/lib@3.0.0/es2022/addons/tool.mjs'}
        },
        'HEAD https://esm.sh/lib@3.0.0?target=es2022': {
          headers: {
            'x-esm-path': '/lib@3.0.0/es2022/lib.mjs',
            'x-typescript-types': 'https://esm.sh/@types/lib@~3.0.0/index.d.ts'
          }
        },
        'GET https://esm.sh/@types/lib@~3.0.0/package.json': {
          text: JSON.stringify({exports: {'.': './index.js', './addons/*': './examples/*'}})
        },
        'GET https://esm.sh/@types/lib@~3.0.0/examples/tool.d.ts': {
          url: 'https://esm.sh/@types/lib@3.0.0/examples/tool.d.ts',
          text: 'export declare class Tool {}'
        }
      })
    );

    await acquisition.acquire(['lib/addons/tool.js']);

    expect(acquisition.getPackages().get('lib/addons/tool.js')?.typesPath).toBe(
      '/esm.sh/@types/lib@3.0.0/examples/tool.d.ts'
    );
  });

  it('takes a CDN that failed as out of reach for now, and asks again', async () => {
    const requests: string[] = [];
    const isUp = {value: false};
    const failingThenUp = (async (input: string | URL | Request, init?: RequestInit) =>
      createFakeFetch(
        {
          'HEAD https://esm.sh/lib?target=es2022': isUp.value
            ? {headers: {'x-esm-path': '/lib@1.0.0/es2022/lib.mjs'}}
            : {status: 500}
        },
        requests
      )(input, init)) as typeof fetch;
    const acquisition = createAcquisition(failingThenUp);

    await acquisition.acquire(['lib']);
    expect(acquisition.getFailures().get('lib')).toMatch(/Could not reach the package registry for 'lib'/);

    isUp.value = true;
    await acquisition.acquire(['lib']);
    expect(acquisition.getPackages().get('lib')?.moduleUrl).toBe('https://esm.sh/lib@1.0.0?target=es2022');
    expect(acquisition.getFailures().get('lib')).toBeUndefined();
  });

  it('records a package esm.sh cannot serve instead of throwing', async () => {
    const acquisition = createAcquisition(createFakeFetch({}));

    await acquisition.acquire(['missing-package']);

    expect(acquisition.getFailures().get('missing-package')).toMatch(/no package/);
    expect(acquisition.getPackages().size).toBe(0);
  });

  it("never asks the CDN about a specifier whose parts aren't a package's", async () => {
    const requests: string[] = [];
    const acquisition = createAcquisition(createFakeFetch({}, requests));
    const specifiers = ['lib?bundle', 'lib/../other', 'lib%2e', 'lib@1.0.0#x', 'lib/a b'];

    await acquisition.acquire(specifiers);

    expect(specifiers.map(specifier => acquisition.getFailures().get(specifier))).toEqual(
      specifiers.map(specifier => `'${specifier}' isn't an npm package name.`)
    );
    expect(requests).toEqual([]);
  });

  it('takes a CDN that never answers as out of reach, rather than waiting for good', async () => {
    const hanging = ((input: Request) =>
      new Promise<Response>((_resolve, reject) => {
        if (input.signal.aborted) {
          reject(input.signal.reason);
          return;
        }
        input.signal.addEventListener('abort', () => reject(input.signal.reason), {once: true});
      })) as typeof fetch;
    const acquisition = createAcquisition(hanging);
    vi.useFakeTimers();

    const acquiring = acquisition.acquire(['lib']);
    await vi.runAllTimersAsync();
    await acquiring;

    expect(acquisition.getFailures().get('lib')).toMatch(/Could not reach/);
  });

  it('fetches declarations only from esm.sh, whatever a file, a header or a redirect names', async () => {
    const requests: string[] = [];
    const acquisition = createAcquisition(
      createFakeFetch(
        {
          'HEAD https://esm.sh/lib?target=es2022': {
            headers: {'x-esm-path': '/lib@1.0.0/es2022/lib.mjs', 'x-typescript-types': LIB_TYPES}
          },
          [`GET ${LIB_TYPES}`]: {
            text: [
              "import a from '//attacker.example/a.d.ts';",
              "import b from 'http://169.254.169.254/latest/b.d.ts';",
              "import c from 'https://attacker.example/c.d.ts';",
              "export * from './moved.d.ts';"
            ].join('\n')
          },
          'GET https://esm.sh/lib@1.0.0/moved.d.ts': {url: 'https://attacker.example/moved.d.ts', text: 'x'},
          'HEAD https://esm.sh/other?target=es2022': {
            headers: {
              'x-esm-path': '/other@1.0.0/es2022/other.mjs',
              'x-typescript-types': 'https://attacker.example/other@1.0.0/index.d.ts'
            }
          }
        },
        requests
      )
    );

    await acquisition.acquire(['lib', 'other']);

    expect(requests.filter(request => !request.includes(' https://esm.sh/'))).toEqual([]);
    expect([...acquisition.getFiles().keys()]).toEqual(['/esm.sh/lib@1.0.0/index.d.ts']);
    expect(acquisition.getPackages().get('other')?.typesPath).toBeUndefined();
  });

  it("refuses a lock's version that isn't one, without asking esm.sh", async () => {
    const requests: string[] = [];
    const acquisition = createAcquisition(createFakeFetch({}, requests));

    acquisition.pin(new Map([['react', '19.0.0/../../evil-pkg@1.0.0']]));
    await acquisition.acquire(['react']);

    expect(acquisition.getFailures().get('react')).toBe(
      "The lock pins 'react' to '19.0.0/../../evil-pkg@1.0.0', which isn't an npm version."
    );
    expect(requests).toEqual([]);
  });

  it('accepts a legacy package name with capitals', async () => {
    const requests: string[] = [];
    const acquisition = createAcquisition(createFakeFetch({}, requests));

    await acquisition.acquire(['JSONStream']);

    expect(requests).toEqual(['HEAD https://esm.sh/JSONStream?target=es2022']);
  });

  it("keeps one package's ceiling of 8 files to itself, and doesn't mark a package read in full", async () => {
    const acquisition = createAcquisition(
      createFakeFetch({
        ...computePackageResponses('huge', TEST_PACKAGE_FILES + 1),
        ...computePackageResponses('exact', TEST_PACKAGE_FILES)
      }),
      TEST_PACKAGE_FILES
    );

    await acquisition.acquire(['huge']);
    await acquisition.acquire(['exact']);

    expect(acquisition.getPackages().get('huge')?.isTypesTruncated).toBe(true);
    expect(acquisition.getPackages().get('exact')?.isTypesTruncated).toBe(false);
    expect(acquisition.getFiles().has(`/esm.sh/exact@1.0.0/f${TEST_PACKAGE_FILES - 2}.d.ts`)).toBe(true);
  });

  it("asks for no more of a package's files than its ceiling of 8, however many it references", async () => {
    const requests: string[] = [];
    const acquisition = createAcquisition(
      createFakeFetch(computePackageResponses('wide', TEST_PACKAGE_FILES * 4), requests),
      TEST_PACKAGE_FILES
    );

    await acquisition.acquire(['wide']);

    expect(requests.filter(request => request.startsWith('GET ')).length).toBe(TEST_PACKAGE_FILES);
  });

  it('types a package whose root file is too large to read as untyped and cut short', async () => {
    const acquisition = createAcquisition(
      createFakeFetch({
        'HEAD https://esm.sh/lib?target=es2022': {
          headers: {'x-esm-path': '/lib@1.0.0/es2022/lib.mjs', 'x-typescript-types': LIB_TYPES}
        },
        [`GET ${LIB_TYPES}`]: {text: 'x'.repeat(MAX_FILE_BYTES + 1)}
      })
    );

    await acquisition.acquire(['lib']);

    expect(acquisition.getPackages().get('lib')).toMatchObject({
      typesPath: undefined,
      isTypesTruncated: true
    });
  });

  it('tries no more than a few of the files a manifest maps a subpath to', async () => {
    const requests: string[] = [];
    const targets = Array.from({length: 40}, (_, index) => `./t${index}.d.ts`);
    const acquisition = createAcquisition(
      createFakeFetch(
        {
          'HEAD https://esm.sh/lib/tool?target=es2022': {
            headers: {'x-esm-path': '/lib@1.0.0/es2022/tool.mjs'}
          },
          'HEAD https://esm.sh/lib@1.0.0?target=es2022': {
            headers: {'x-esm-path': '/lib@1.0.0/es2022/lib.mjs', 'x-typescript-types': LIB_TYPES}
          },
          'GET https://esm.sh/lib@1.0.0/package.json': {text: JSON.stringify({exports: {'./tool': targets}})}
        },
        requests
      )
    );

    await acquisition.acquire(['lib/tool']);

    expect(requests.filter(request => /\/t\d+\.d\.ts$/.test(request))).toHaveLength(8);
  });

  it('asks again for a declaration file esm.sh failed to serve for now, rather than taking it as absent', async () => {
    const isUp = {value: false};
    const answer = createFakeFetch({
      'HEAD https://esm.sh/lib?target=es2022': {
        headers: {'x-esm-path': '/lib@1.0.0/es2022/lib.mjs', 'x-typescript-types': LIB_TYPES}
      },
      'HEAD https://esm.sh/lib@1.0.0?target=es2022': {
        headers: {'x-esm-path': '/lib@1.0.0/es2022/lib.mjs', 'x-typescript-types': LIB_TYPES}
      },
      [`GET ${LIB_TYPES}`]: {text: 'export const a: 1;'}
    });
    const flaky = (async (input: Request) =>
      isUp.value || input.method === 'HEAD'
        ? answer(input)
        : new Response(null, {status: 503})) as typeof fetch;
    const acquisition = createAcquisition(flaky);

    await acquisition.acquire(['lib']);
    expect(acquisition.getPackages().get('lib')?.typesPath).toBeUndefined();
    expect(acquisition.getUnreachable()).toEqual(new Set(['lib']));

    isUp.value = true;
    await acquisition.acquire(['lib']);
    expect(acquisition.getPackages().get('lib')?.typesPath).toBe('/esm.sh/lib@1.0.0/index.d.ts');
  });

  it('starts over for a lock that drops a pin it took, so pins never reach another notebook', () => {
    const acquisition = createAcquisition(createFakeFetch({}));

    acquisition.pin(new Map([['lib', '1.0.0']]));

    expect(acquisition.checkFitsLock(new Map([['lib', '1.0.0']]))).toBe(true);
    expect(acquisition.checkFitsLock(new Map())).toBe(false);
  });

  it('types packages past the ceiling on all its declarations as untyped, never as failed', async () => {
    const names = Array.from({length: 9}, (_, index) => `big${index}`);
    const acquisition = createAcquisition(
      createFakeFetch(
        Object.fromEntries(names.flatMap(name => Object.entries(computeLargePackageResponses(name))))
      )
    );

    await acquisition.acquire(names);

    const resolved = names.map(name => acquisition.getPackages().get(name));
    const heldChars = [...acquisition.getFiles().values()].reduce((sum, text) => sum + text.length, 0);
    expect(acquisition.getFailures().size).toBe(0);
    expect(
      resolved.filter(entry => entry?.typesPath === undefined && entry?.isTypesTruncated === true).length
    ).toBeGreaterThan(0);
    expect(heldChars).toBeLessThanOrEqual(MAX_ACQUISITION_CHARS);
  });

  it("charges a package for the files it reaches through another package's walk", async () => {
    const bigs = Array.from({length: 5}, (_, index) => `https://esm.sh/wide@1.0.0/big${index}.d.ts`);
    const hub = 'https://esm.sh/wide@1.0.0/hub.d.ts';
    const acquisition = createAcquisition(
      createFakeFetch({
        ...computeRootResponses('wide', [hub]),
        ...computeRootResponses('narrow', [hub, bigs[4] ?? '']),
        [`GET ${hub}`]: {
          text: bigs
            .slice(0, 4)
            .map(url => `export * from '${url}';`)
            .join('\n')
        },
        ...Object.fromEntries(bigs.map(url => [`GET ${url}`, {text: LARGE_TEXT}]))
      })
    );

    await acquisition.acquire(['wide']);
    await acquisition.acquire(['narrow']);

    expect(acquisition.getPackages().get('wide')?.isTypesTruncated).toBe(false);
    expect(acquisition.getPackages().get('narrow')?.isTypesTruncated).toBe(true);
  });

  it("marks a package cut short when a file it shares was cut short in another package's walk", async () => {
    const bigs = Array.from({length: 4}, (_, index) => `https://esm.sh/wide@1.0.0/big${index}.d.ts`);
    const common = 'https://esm.sh/common@1.0.0/index.d.ts';
    const acquisition = createAcquisition(
      createFakeFetch({
        ...computeRootResponses('wide', [...bigs, common]),
        ...computeRootResponses('narrow', [common]),
        ...Object.fromEntries(bigs.map(url => [`GET ${url}`, {text: LARGE_TEXT}])),
        [`GET ${common}`]: {text: "export * from './rest.d.ts';"},
        'GET https://esm.sh/common@1.0.0/rest.d.ts': {text: 'x'.repeat(1_000_000)}
      })
    );

    await acquisition.acquire(['wide']);
    await acquisition.acquire(['narrow']);

    expect(acquisition.getPackages().get('wide')?.isTypesTruncated).toBe(true);
    expect(acquisition.getPackages().get('narrow')?.isTypesTruncated).toBe(true);
  });

  it("fetches no more of a package's files than its ceiling on characters can hold", async () => {
    const fileCount = 200;
    const fileText = 'x'.repeat(1_000_000);
    const counted = {gets: 0, bytes: 0};
    const fetchFile = (async ({method, url}: Request) => {
      if (method === 'HEAD') {
        return new Response(undefined, {
          headers: {'x-esm-path': '/lib@1.0.0/es2022/lib.mjs', 'x-typescript-types': LIB_TYPES}
        });
      }
      counted.gets += 1;
      const text =
        url === LIB_TYPES
          ? Array.from({length: fileCount}, (_, index) => `import './f${index}.d.ts';`).join('\n')
          : fileText;
      counted.bytes += text.length;
      return new Response(text);
    }) as typeof fetch;
    const acquisition = createAcquisition(fetchFile);

    await acquisition.acquire(['lib']);

    const filesThatFit = MAX_PACKAGE_CHARS / fileText.length;
    expect(acquisition.getPackages().get('lib')?.isTypesTruncated).toBe(true);
    expect(counted.gets).toBeLessThanOrEqual(1 + filesThatFit + MAX_CONCURRENT_REQUESTS);
    expect(counted.bytes).toBeLessThanOrEqual(MAX_PACKAGE_CHARS + MAX_CONCURRENT_REQUESTS * fileText.length);
  });
});

/*
 * Helpers.
 */

function createAcquisition(fetchFile: typeof fetch, maxPackageFiles?: number): TypeAcquisition {
  return createTypeAcquisition(createCdnClient(fetchFile), {maxPackageFiles});
}

/** A package whose root file re-exports `fileCount - 1` others, so it holds `fileCount` in all. */
function computePackageResponses(name: string, fileCount: number): Record<string, FakeResponse> {
  const files = Array.from({length: fileCount - 1}, (_, index) => `f${index}.d.ts`);
  return {
    [`HEAD https://esm.sh/${name}?target=es2022`]: {
      headers: {
        'x-esm-path': `/${name}@1.0.0/es2022/${name}.mjs`,
        'x-typescript-types': `https://esm.sh/${name}@1.0.0/index.d.ts`
      }
    },
    [`GET https://esm.sh/${name}@1.0.0/index.d.ts`]: {
      text: files.map(file => `export * from './${file}';`).join('\n')
    },
    ...Object.fromEntries(
      files.map(file => [`GET https://esm.sh/${name}@1.0.0/${file}`, {text: 'export const x: 1;'}])
    )
  };
}

/** A package whose root declaration file references `references`. */
function computeRootResponses(name: string, references: readonly string[]): Record<string, FakeResponse> {
  return {
    [`HEAD https://esm.sh/${name}?target=es2022`]: {
      headers: {
        'x-esm-path': `/${name}@1.0.0/es2022/${name}.mjs`,
        'x-typescript-types': `https://esm.sh/${name}@1.0.0/index.d.ts`
      }
    },
    [`GET https://esm.sh/${name}@1.0.0/index.d.ts`]: {
      text: references.map(reference => `export * from '${reference}';`).join('\n')
    }
  };
}

/** A package whose root declaration file is nearly as large as one file may be. */
function computeLargePackageResponses(name: string): Record<string, FakeResponse> {
  return {
    ...computeRootResponses(name, []),
    [`GET https://esm.sh/${name}@1.0.0/index.d.ts`]: {text: LARGE_TEXT}
  };
}
