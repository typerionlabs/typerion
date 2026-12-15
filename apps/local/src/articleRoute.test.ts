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

type Reach = 'deferred' | 'firstLoad';

/*
 * Constants.
 */

/** The app's client build, which runs Start's route splitting as `vp build` does. */
const BUILD_TIMEOUT_MS = 180_000;

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));

const ROUTES_FOLDER = '/src/routes/';

/** The library article's route, whose split parts carry this path before their query. */
const ARTICLE_ROUTE = `${ROUTES_FOLDER}_shell/$workspace/$name/index.tsx`;

/**
 * The files of every route the article page renders: the root, each layout above the article, and the
 * article. Its page loads each one's split parts, such as the shell layout's component.
 */
const ARTICLE_PATH_ROUTES = computeRouteFiles(ARTICLE_ROUTE);

/** A route's split part, which loads only once the reader goes to that route's page. */
const ROUTE_PART = '?tsr-split=';

/**
 * Preparation stays on the server. The pure diagnostic classifier and the transformed keyboard, folder
 * and page origin RPC stubs carry no preparation code.
 */
const SERVER_ONLY_MODULES: readonly RegExp[] = [
  /\/packages\/compiler\/(?!src\/runProblems\.ts$)/,
  /\/apps\/local\/src\/server\/(?!(keyboardPlatform|notebookFolderMount|pageOrigin)\.ts$)/,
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
    const roots = [...chunks].filter(([, chunk]) => checkIsArticlePathPart(chunk));

    expect(roots.length).toBeGreaterThan(0);
    const modules = collectModules(
      chunks,
      roots.map(([fileName]) => fileName),
      'deferred'
    );
    expect(
      [...modules].filter(moduleId => SERVER_ONLY_MODULES.some(pattern => pattern.test(moduleId)))
    ).toEqual([]);
    const initial = collectModules(
      chunks,
      roots.map(([fileName]) => fileName),
      'firstLoad'
    );
    expect(
      [...initial].filter(
        moduleId =>
          moduleId.endsWith('/packages/editor/src/LibraryIndex.tsx') ||
          moduleId.endsWith('/packages/library/src/recordedImages.ts')
      )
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
 * the chunk every page shares and imports each route's parts lazily, so a part of a route off the
 * article's path belongs to another page, which this page never loads.
 */
function collectModules(
  chunks: ReadonlyMap<string, EmittedChunk>,
  roots: readonly string[],
  reach: Reach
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
    const dependencies = reach === 'deferred' ? [...chunk.imports, ...chunk.dynamicImports] : chunk.imports;
    for (const dependency of dependencies) {
      if (!checkIsOffPathPart(chunks.get(dependency))) {
        pending.add(dependency);
      }
    }
  }
  return modules;
}

/**
 * The files TanStack's file routes could hold each route above `route` in: for each folder on its way, a
 * layout beside the folder or a `route.tsx` inside it, under the root.
 */
function computeRouteFiles(route: string): readonly string[] {
  const folders = route.slice(ROUTES_FOLDER.length).split('/').slice(0, -1);
  const layouts = folders.flatMap((_, index) => {
    const folder = `${ROUTES_FOLDER}${folders.slice(0, index + 1).join('/')}`;
    return [`${folder}.tsx`, `${folder}/route.tsx`];
  });
  return [`${ROUTES_FOLDER}__root.tsx`, ...layouts, route];
}

function checkIsArticlePathPart(chunk: EmittedChunk | undefined): boolean {
  const part = readRoutePart(chunk);
  return part !== undefined && ARTICLE_PATH_ROUTES.some(file => part.endsWith(file));
}

function checkIsOffPathPart(chunk: EmittedChunk | undefined): boolean {
  return readRoutePart(chunk) !== undefined && !checkIsArticlePathPart(chunk);
}

/** The route file a chunk is a split part of, or `undefined` for a chunk that is no route's part. */
function readRoutePart(chunk: EmittedChunk | undefined): string | undefined {
  const facade = chunk?.facadeModuleId?.replaceAll('\\', '/');
  if (facade === undefined || !facade.includes(ROUTE_PART)) {
    return undefined;
  }
  return facade.slice(0, facade.indexOf(ROUTE_PART));
}
