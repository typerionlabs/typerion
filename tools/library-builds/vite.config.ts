import {copyNativeCompilers} from '@typerionlabs/compiler/native-files';
import {defineConfig} from 'vite-plus';

/*
 * Config.
 */

/** The writer runs in Node, with the compiler's native files beside it, as the check CLI does. */
export default defineConfig(({mode}) => ({
  build: {
    // The card writer drives a browser and compiles nothing, so it builds alone, beside the build writer.
    ssr: mode === 'cards' ? 'src/cards.ts' : 'src/write.ts',
    outDir: 'dist',
    emptyOutDir: mode !== 'cards',
    target: 'node22',
    rollupOptions: {output: {entryFileNames: mode === 'cards' ? 'cards.js' : 'write.js'}}
  },
  ssr: {noExternal: true, external: ['playwright-core']},
  plugins: [copyNativeCompilers()],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000
  }
}));
