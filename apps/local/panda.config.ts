import {defineConfig} from '@pandacss/dev';

/*
 * Config.
 */

export default defineConfig({
  designSystem: '@typerionlabs/editor',
  include: ['src/**/*.{ts,tsx}'],
  exclude: ['src/routeTree.gen.ts'],
  outdir: 'styled-system'
});
