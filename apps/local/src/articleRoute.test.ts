import {fileURLToPath} from 'node:url';

import {createBuilder} from 'vite';
import type {Plugin} from 'vite';
import {expect, test} from 'vitest';

/*
 * Types.
 */

type EmittedChunk = {
  readonly facadeModuleId: string | undefined;
  readonly moduleIds: readonly string[];
  readonly imports: readonly string[];
  readonly dynamicImports: readonly string[];
};

/*
 * Constants.
 */

/** The app's client build, which runs Start's route splitting as `vp build` does. */
const BUILD_TIMEOUT_MS = 180_000;

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The library article's route, whose split parts carry this path before their query. */
const ARTICLE_ROUTE = '/src/routes/_shell/$workspace/$name/index.tsx';

/** A route's split part, which loads only once the reader goes to that route's page. */
const ROUTE_PART = '?tsr-split=';

/** What only the server prepares an article with, which a reader's page must never load. */
const SERVER_ONLY_MODULES: readonly RegExp[] = [
  /\/packages\/compiler\//,
  /\/apps\/local\/src\/server\//,
  /\/packages\/library\/src\/articles\.ts$/,
  /\/packages\/library\/src\/builds\//
];

/*
 * Tests.
 */

test(
  "the article page's code, and everything it loads later, holds none of what prepares an article",
  async () => {
    const chunks = await buildClientChunks();
    const roots = [...chunks].filter(([, chunk]) =>
      chunk.facadeModuleId?.replaceAll('\\', '/').includes(ARTICLE_ROUTE)
    );

    expect(roots.length).toBeGreaterThan(0);
    const modules = collectModules(
      chunks,
      roots.map(([fileName]) => fileName)
    );
    expect(
      [...modules].filter(moduleId => SERVER_ONLY_MODULES.some(pattern => pattern.test(moduleId)))
    ).toEqual([]);
  },
  BUILD_TIMEOUT_MS
);

/*
 * Helpers.
 */

/** @sideEffect Runs the app's client build, writing nothing. */
async function buildClientChunks(): Promise<ReadonlyMap<string, EmittedChunk>> {
  const chunks = new Map<string, EmittedChunk>();
  const recorder: Plugin = {
    name: 'record-client-chunks',
    applyToEnvironment: environment => environment.name === 'client',
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk') {
          chunks.set(output.fileName, {
            facadeModuleId: output.facadeModuleId ?? undefined,
            moduleIds: output.moduleIds,
            imports: output.imports,
            dynamicImports: output.dynamicImports
          });
        }
      }
    }
  };
  const builder = await createBuilder({
    root: APP_ROOT,
    configFile: `${APP_ROOT}vite.config.ts`,
    logLevel: 'silent',
    plugins: [recorder],
    build: {write: false}
  });
  await builder.build(builder.environments.client!);
  return chunks;
}

/**
 * Every module the chunks `roots` hold, and every chunk they import, at once or later. The router sits in
 * the chunk every page shares and imports each page lazily, so another route's part is another page,
 * which this page never loads.
 */
function collectModules(
  chunks: ReadonlyMap<string, EmittedChunk>,
  roots: readonly string[]
): ReadonlySet<string> {
  const pending = new Set(roots);
  const modules = new Set<string>();
  for (const fileName of pending) {
    const chunk = chunks.get(fileName);
    if (chunk === undefined) {
      continue;
    }
    for (const moduleId of chunk.moduleIds) {
      modules.add(moduleId.replaceAll('\\', '/'));
    }
    for (const dependency of [...chunk.imports, ...chunk.dynamicImports]) {
      if (!checkIsOtherRoutePart(chunks.get(dependency))) {
        pending.add(dependency);
      }
    }
  }
  return modules;
}

function checkIsOtherRoutePart(chunk: EmittedChunk | undefined): boolean {
  const facade = chunk?.facadeModuleId?.replaceAll('\\', '/');
  return facade !== undefined && facade.includes(ROUTE_PART) && !facade.includes(ARTICLE_ROUTE);
}
