import {copyNativeCompilers} from '@typerionlabs/compiler/native-files';
import {defineConfig} from 'vite-plus';

/*
 * Config.
 */

/** The writer runs in Node, with the compiler's native files beside it, as the check CLI does. */
export default defineConfig({
  build: {
    ssr: 'src/write.ts',
    outDir: 'dist',
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: {output: {entryFileNames: 'write.js'}}
  },
  ssr: {noExternal: true},
  plugins: [copyNativeCompilers()],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000
  }
});
