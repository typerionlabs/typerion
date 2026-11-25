import {fileURLToPath} from 'node:url';

import {defineConfig} from 'vite-plus';

export default defineConfig({
  build: {
    ssr: fileURLToPath(new URL('./src/testAssetsEntry.ts', import.meta.url)),
    outDir: 'dist',
    target: 'node22',
    rollupOptions: {output: {entryFileNames: 'testAssets.js'}}
  },
  ssr: {noExternal: true},
  test: {include: ['src/**/*.test.ts']}
});
