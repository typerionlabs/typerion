import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

import {pandacss} from '@pandacss/vite';
import babel from '@rolldown/plugin-babel';
import {tanstackStart} from '@tanstack/react-start/plugin/vite';
import {shareAppPandaRuntime} from '@typerionlabs/config/pandaRuntime';
import {computeAllowedHosts, readTailnet} from '@typerionlabs/config/tailnet';
import react, {reactCompilerPreset} from '@vitejs/plugin-react';
import {defineConfig} from 'vite-plus';
import type {Plugin} from 'vite-plus';

import {APP_HOSTNAME} from '#/lib/origins.ts';
import {localServers} from '#/server/localServers.ts';

/*
 * Constants.
 */

/**
 * Apart from the port the `typerion` command serves on, so both can run at once. Its sandboxes take the
 * next port.
 */
const DEV_PORT = 5380;

const NOTICES_FILE_NAME = 'THIRD_PARTY_NOTICES.txt';

/** This app's generated style runtime, which its design systems' code shares. */
const STYLED_SYSTEM_DIR = fileURLToPath(new URL('./styled-system', import.meta.url));

/** Set when the repo's dev script also serves this machine's tailnet name, on a proxy to the loopback. */
const tailnet = readTailnet(process.env);

/*
 * Config.
 */

export default defineConfig({
  build: {license: {fileName: NOTICES_FILE_NAME}},
  worker: {format: 'es'},
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              // Everything the entry imports ships as one chunk. Split automatically, it came as dozens
              // of small files, and over the six connections a browser opens to an HTTP/1.1 host each
              // extra wave of them costs a phone a round trip before the page settles.
              groups: [
                {name: 'initial', tags: ['$initial']},
                // Sharing the article renderer must not add requests to a notebook's first view.
                {name: 'reader', test: /\/packages\/editor\/src\/LibraryPage\.tsx$/}
              ]
            }
          }
        }
      }
    }
  },
  server: {
    host: APP_HOSTNAME,
    port: DEV_PORT,
    strictPort: true,
    allowedHosts: computeAllowedHosts(tailnet),
    // Vite answers any origin by default, which would let a notebook's sandbox, another site on this
    // machine, read the app's pages and source.
    cors: false
  },
  // The checker's and the format's dependencies, found only once a page runs a check. Bundled at the
  // start, since a dependency found later reloads the page under the reader.
  optimizeDeps: {
    include: [
      '@typerionlabs/editor > @codemirror/lang-markdown',
      '@typerionlabs/editor > @viz-js/viz',
      '@typerionlabs/editor > dompurify',
      '@typerionlabs/editor > markdown-it',
      '@typerionlabs/editor > mdurl',
      '@typerionlabs/editor > mermaid',
      '@typerionlabs/editor > mermaid > katex',
      '@typerionlabs/editor > punycode.js',
      '@typerionlabs/editor > @typerionlabs/compiler > acorn',
      '@typerionlabs/editor > @typerionlabs/compiler > ky',
      '@typerionlabs/editor > @typerionlabs/compiler > @typerionlabs/python > @lezer/python',
      '@typerionlabs/editor > @typerionlabs/compiler > @typerionlabs/python > fflate',
      '@typerionlabs/editor > @typerionlabs/format > es-module-lexer/js',
      '@typerionlabs/editor > @typerionlabs/format > katex',
      // The reader island's test page paints its notebook in the browser, as a host's server would.
      'react-dom/server',
      'react-dom/static'
    ]
  },
  plugins: [
    isolateDependencyCache(),
    selfContainedServer(),
    localServers(tailnet),
    textRenderingNotices(),
    shareAppPandaRuntime(STYLED_SYSTEM_DIR),
    pandacss(),
    tanstackStart(),
    // React's plugin comes after Start's.
    react(),
    babel({presets: [reactCompilerPreset()]})
  ],
  // Playwright runs the specs under `e2e`.
  test: {include: ['src/**/*.test.{ts,tsx}']}
});

/*
 * Helpers.
 */

/** The optimizer replaces its files, so simultaneous servers keep a cache per listening port. */
function isolateDependencyCache(): Plugin {
  return {
    name: 'port-scoped-dependency-cache',
    config(config) {
      return {cacheDir: `node_modules/.vite/${config.server?.port ?? DEV_PORT}`};
    }
  };
}

/**
 * The built server carries its dependencies, so it runs from any folder, such as a published package,
 * with nothing installed beside it. Development keeps them external, as Vite's module runner expects.
 */
function selfContainedServer(): Plugin {
  return {
    name: 'self-contained-server',
    apply: 'build',
    config() {
      return {environments: {ssr: {resolve: {noExternal: true}}}};
    }
  };
}

/** Fonts, embedded Wasm and vendored stubs carry notices beyond npm's package-level inventory. */
function textRenderingNotices(): Plugin {
  const supplementUrls = [
    new URL(import.meta.resolve('@typerionlabs/editor/text-notice')),
    new URL(import.meta.resolve('@typerionlabs/compiler/python-license')),
    new URL(import.meta.resolve('@typerionlabs/compiler/python-types-license')),
    new URL(import.meta.resolve('@typerionlabs/ui/fonts/LICENSE-NebulaSans.txt')),
    new URL(import.meta.resolve('@typerionlabs/ui/fonts/OFL-Michroma.txt')),
    new URL(import.meta.resolve('@typerionlabs/ui/fonts/OFL-IoskeleyMono.txt'))
  ];
  return {
    name: 'text-rendering-notices',
    applyToEnvironment(environment) {
      return environment.config.consumer === 'client';
    },
    async configureServer(server) {
      const noticesPath = `${server.config.base}${NOTICES_FILE_NAME}`;
      const supplement = await readNoticeSupplement(supplementUrls);
      const text =
        'Development rendering supplement. Production builds also include the dependency inventory.\n\n' +
        supplement;
      server.middlewares.use((request, response, next) => {
        if (request.url !== noticesPath) {
          next();
          return;
        }
        response.setHeader('Content-Type', 'text/plain; charset=utf-8');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.end(text);
      });
    },
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        const notice = bundle[NOTICES_FILE_NAME];
        if (notice?.type !== 'asset') {
          throw new Error('The native dependency notice was not emitted.');
        }
        const inventory =
          typeof notice.source === 'string' ? notice.source : new TextDecoder().decode(notice.source);
        const supplement = await readNoticeSupplement(supplementUrls);
        notice.source = `${inventory}\n\n${supplement}`;
      }
    }
  };
}

/** @sideEffect Reads the renderer and font notice files. */
async function readNoticeSupplement(supplementUrls: readonly URL[]): Promise<string> {
  const notices = await Promise.all(supplementUrls.map(url => readFile(url, 'utf8')));
  return notices.join('\n\n');
}
