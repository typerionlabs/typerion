import {builtinModules} from 'node:module';
import {fileURLToPath} from 'node:url';

import {build} from 'vite-plus';
import {expect, test} from 'vite-plus/test';

/*
 * Constants.
 */

const BUILD_TIMEOUT_MS = 30_000;

const ENTRY = fileURLToPath(new URL('./sandboxConfig.ts', import.meta.url));

/** Node's built-in modules, by either name, which a Worker or a page can't load. */
const NODE_BUILT_INS: ReadonlySet<string> = new Set([
  ...builtinModules,
  ...builtinModules.map(name => `node:${name}`)
]);

/*
 * Tests.
 */

test(
  'the sandbox config subpath imports no Node built-in, anywhere in its module graph',
  async () => {
    const imported = new Set<string>();
    await build({
      configFile: false,
      root: fileURLToPath(new URL('..', import.meta.url)),
      logLevel: 'silent',
      plugins: [
        {
          name: 'sandbox-config-boundary',
          generateBundle(_options, bundle) {
            for (const output of Object.values(bundle)) {
              if (output.type === 'chunk') {
                for (const name of [...output.imports, ...output.moduleIds]) {
                  imported.add(name);
                }
              }
            }
          }
        }
      ],
      build: {
        write: false,
        lib: {entry: ENTRY, formats: ['es']},
        rolldownOptions: {external: [...NODE_BUILT_INS]}
      }
    });
    expect([...imported].filter(name => NODE_BUILT_INS.has(name))).toEqual([]);
    expect([...imported].some(name => name.endsWith('/src/sandboxConfig.ts'))).toBe(true);
  },
  BUILD_TIMEOUT_MS
);

test('the sandbox config subpath loads where there is no document and no window, as in a Worker', async () => {
  expect(typeof document).toBe('undefined');
  expect(typeof window).toBe('undefined');
  const config = await import('@typerionlabs/runtime/sandbox-config');
  expect(config.computeSandboxPolicy('/runtime.html', {appOrigins: ['https://app.example']})).toContain(
    'frame-ancestors https://app.example'
  );
});
