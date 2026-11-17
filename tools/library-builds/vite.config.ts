import {copyNativeCompilers} from '@typerionlabs/compiler/native-files';
import {defineConfig} from 'vite-plus';

/*
 * Constants.
 */

/**
 * Each writer's entry by the mode it builds in. The card and record writers drive a browser and compile
 * nothing, so each builds alone, beside the build writer.
 */
const ENTRIES: Readonly<Record<string, string>> = {cards: 'cards', records: 'records'};

const BUILD_WRITER = 'write';

/** The runtime's build, whose frame pages a record's identity is taken from, run first and cached. */
const PAGES_BUILD = '@typerionlabs/runtime#build';

/*
 * Config.
 */

/** The writer runs in Node, with the compiler's native files beside it, as the check CLI does. */
export default defineConfig(({mode}) => {
  const entry = ENTRIES[mode] ?? BUILD_WRITER;
  return {
    build: {
      ssr: `src/${entry}.ts`,
      outDir: 'dist',
      emptyOutDir: entry === BUILD_WRITER,
      target: 'node22',
      rollupOptions: {output: {entryFileNames: `${entry}.js`}}
    },
    ssr: {noExternal: true, external: ['playwright-core']},
    plugins: [copyNativeCompilers()],
    run: {tasks: {suites: {command: 'vp test', dependsOn: [PAGES_BUILD]}}},
    test: {
      include: ['src/**/*.test.ts'],
      environment: 'node',
      // A record measured with other frames passes with a warning, which must show on every run.
      silent: false,
      testTimeout: 60_000
    }
  };
});
