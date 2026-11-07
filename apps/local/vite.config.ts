import {pandacss} from '@pandacss/vite';
import babel from '@rolldown/plugin-babel';
import {tanstackStart} from '@tanstack/react-start/plugin/vite';
import react, {reactCompilerPreset} from '@vitejs/plugin-react';
import {defineConfig} from 'vite-plus';

import {APP_HOSTNAME} from '#/lib/origins.ts';
import {localServers} from '#/server/localServers.ts';
import {readTailnet} from '#/server/tailnet.ts';

/*
 * Constants.
 */

/**
 * Apart from the port the `typerion` command serves on, so both can run at once. Its sandboxes take the
 * next port.
 */
const DEV_PORT = 5380;

/** Set when the repo's dev script also serves this machine's tailnet name, on a proxy to the loopback. */
const tailnet = readTailnet(process.env);

/*
 * Config.
 */

export default defineConfig({
  server: {
    host: APP_HOSTNAME,
    port: DEV_PORT,
    strictPort: true,
    // Vite refuses a name it doesn't know, which keeps DNS rebinding out, so the tailnet's is named.
    allowedHosts: tailnet === undefined ? [] : [tailnet.hostname],
    // Vite answers any origin by default, which would let a notebook's sandbox, another site on this
    // machine, read the app's pages and source.
    cors: false
  },
  // The checker's and the format's dependencies, found only once a page runs a check. Bundled at the
  // start, since a dependency found later reloads the page under the reader.
  optimizeDeps: {
    include: [
      '@typerionlabs/editor > @typerionlabs/compiler > acorn',
      '@typerionlabs/editor > @typerionlabs/compiler > ky',
      '@typerionlabs/editor > @typerionlabs/format > es-module-lexer/js'
    ]
  },
  plugins: [
    localServers(tailnet),
    pandacss(),
    tanstackStart(),
    // React's plugin comes after Start's.
    react(),
    babel({presets: [reactCompilerPreset()]})
  ],
  // Playwright runs the specs under `e2e`.
  test: {include: ['src/**/*.test.{ts,tsx}']}
});
