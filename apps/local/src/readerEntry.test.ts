import {fileURLToPath} from 'node:url';

import {build} from 'vite';
import {expect, test} from 'vitest';

/*
 * Types.
 */

type BuildMode = 'standalone' | 'paired';

/** Whether a chunk's deferred imports count as loaded, or only what its page loads first. */
type Reach = 'deferred' | 'firstLoad';

type EmittedChunk = {
  readonly facadeModuleId: string | undefined;
  readonly moduleIds: readonly string[];
  readonly imports: readonly string[];
  readonly dynamicImports: readonly string[];
};

/*
 * Constants.
 */

const BUILD_TIMEOUT_MS = 30_000;
/** What only an author's page loads, which a reader's must never reach. */
const AUTHOR_MODULES: readonly RegExp[] = [
  // Run diagnostics use a pure classifier, not the compiler engines.
  /\/packages\/compiler\/(?!src\/runProblems\.ts$)/,
  /\/packages\/check\//,
  /\/@codemirror\//,
  /\/@replit\/codemirror-vim\//,
  /\/packages\/editor\/src\/EditorProvider\.tsx$/,
  /\/packages\/editor\/src\/NotebookView\.tsx$/,
  /\/packages\/editor\/src\/(?:CellEditor|firstCellExample)\.tsx?$/,
  /\/packages\/editor\/src\/(?:HistoryPanel|historyDates)\.tsx?$/,
  /\/packages\/ui\/src\/historyGlyph\.tsx$/,
  /\/packages\/editor\/src\/runCellIdentity\.ts$/,
  /\.stories\.tsx?$/,
  // Imports are captured while a reader is prepared, so their translation never ships to a reader.
  /\/packages\/editor\/src\/runtimeDependencies\.ts$/,
  /\/packages\/editor\/src\/state\//,
  /\/packages\/format\/src\/(?:writeNotebookFile|writeChecks)\.ts$/,
  /\/packages\/ui\/src\/(?:Menu|SidePanel|Sheet)\.tsx$/
];
/**
 * What only a server reads a stored build with: the notebook's file reader and its YAML and TOML
 * parsers. A reader's page gets the page form already read, so it never loads these.
 */
const SERVER_MODULES: readonly RegExp[] = [
  /\/packages\/format\/src\/readNotebookFile\.ts$/,
  /\/packages\/format\/src\/schemas\/notebook\.ts$/,
  /\/packages\/editor\/src\/schemas\//,
  /\/node_modules\/(?:\.bun\/[^/]+\/node_modules\/)?(?:yaml|smol-toml)\//
];
/** What takes a record of a page, and what reads one from storage, which no reader's page does itself. */
const RECORDER_MODULES = /\/packages\/runtime\/src\/recording(?:Capture|Codec)\.ts$/;
/** Settings opens on intent, never as part of an article's first load. */
const SETTINGS_MODULES = /\/packages\/(?:editor\/src\/SettingsDialog|ui\/src\/SectionNavigation)\.tsx$/;
/** What a live reader needs, which an island's host leaves to the island's own chunk. */
const ISLAND_READER_MODULES =
  /\/packages\/(?:editor\/src\/(?:NotebookReader|NotebookArticle|ReadCell|CellControls)\.tsx|runtime\/src\/|ui\/src\/)/;
const ARTICLE_ENTRY = fileURLToPath(new URL('../../../packages/editor/src/LibraryPage.tsx', import.meta.url));
/** The library's own page, which a published notebook's reader never shows. */
const LIBRARY_PAGE = /\/packages\/editor\/src\/LibraryPage\.tsx$/;
const AUTHOR_ENTRY = fileURLToPath(new URL('./reader-boundary-author.ts', import.meta.url));
const AUTHOR_SOURCE = `
export {writeNotebookFile} from '@typerionlabs/format';
export {Menu} from '@typerionlabs/ui';
export {moveRunCellName, removeRunCell} from ${JSON.stringify(fileURLToPath(new URL('../../../packages/editor/src/runCellIdentity.ts', import.meta.url)))};
`;

/*
 * Tests.
 */

test.each(['standalone', 'paired'] as const)(
  'the %s build keeps author code outside the reader and its deferred chunks',
  async mode => {
    const entry = fileURLToPath(import.meta.resolve('@typerionlabs/editor/reader'));
    const chunks = await buildReaderChunks(entry, mode);
    const modules = readReaderModules(chunks, entry, 'deferred');
    const forbidden = [...modules].filter(
      moduleId =>
        checkIsAuthorModule(moduleId) ||
        LIBRARY_PAGE.test(moduleId) ||
        SERVER_MODULES.some(pattern => pattern.test(moduleId))
    );
    expect(forbidden).toEqual([]);
  },
  BUILD_TIMEOUT_MS
);

test(
  "a reader's first load carries no Settings, recorder, import parser or dialog focus",
  async () => {
    const entry = fileURLToPath(import.meta.resolve('@typerionlabs/editor/reader'));
    const chunks = await buildReaderChunks(entry, 'standalone');
    const modules = readReaderModules(chunks, entry, 'firstLoad');
    expect(
      [...modules].filter(
        moduleId =>
          RECORDER_MODULES.test(moduleId) ||
          SETTINGS_MODULES.test(moduleId) ||
          /\/packages\/editor\/src\/(?:(?:SidebarInteractions|ColumnPanel)\.tsx|lib\/sidebar(?:Peek|Preference)\.ts)$/.test(
            moduleId
          ) ||
          /\/packages\/ui\/src\/(?:ResizeHandle|deferredGlyphs|socialGlyphs)\.tsx$/.test(moduleId) ||
          /\/packages\/(?:format\/src\/cells\/nativeNotebookSpecifier|ui\/src\/overlayFocus)\.ts$/.test(
            moduleId
          ) ||
          /\/@tanstack\/hotkeys\/dist\/(?:format|display-labels)\.js$/.test(moduleId) ||
          moduleId.endsWith('/packages/editor/src/runCellImports.ts') ||
          /\/packages\/editor\/src\/(?:readerProgram|importSpellings)\.ts$/.test(moduleId) ||
          /\/node_modules\/(?:\.bun\/[^/]+\/node_modules\/)?markdown-it\//.test(moduleId)
      )
    ).toEqual([]);
  },
  BUILD_TIMEOUT_MS
);

test(
  "a library article's first load reads no notebook file, which only its copy does",
  async () => {
    const chunks = await buildReaderChunks(ARTICLE_ENTRY, 'standalone');
    const modules = readReaderModules(chunks, ARTICLE_ENTRY, 'firstLoad');
    const forbidden = [...modules].filter(
      moduleId => SETTINGS_MODULES.test(moduleId) || SERVER_MODULES.some(pattern => pattern.test(moduleId))
    );
    expect(forbidden).toEqual([]);
  },
  BUILD_TIMEOUT_MS
);

test(
  "a reader island's host loads none of the reader until the island starts",
  async () => {
    const entry = fileURLToPath(import.meta.resolve('@typerionlabs/editor/reader-island'));
    const chunks = await buildReaderChunks(entry, 'standalone');
    const firstLoad = readReaderModules(chunks, entry, 'firstLoad');
    const deferred = readReaderModules(chunks, entry, 'deferred');
    expect([...firstLoad].filter(moduleId => ISLAND_READER_MODULES.test(moduleId))).toEqual([]);
    expect(
      [...deferred].filter(moduleId => moduleId.endsWith('/packages/editor/src/NotebookReader.tsx'))
    ).toHaveLength(1);
  },
  BUILD_TIMEOUT_MS
);

/*
 * Helpers.
 */

/** @sideEffect Runs a write-free Vite build. */
async function buildReaderChunks(entry: string, mode: BuildMode): Promise<ReadonlyMap<string, EmittedChunk>> {
  const chunks = new Map<string, EmittedChunk>();
  const entries: Record<string, string> = {reader: entry};
  if (mode === 'paired') {
    entries.author = AUTHOR_ENTRY;
  }
  await build({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    plugins: [
      {
        name: 'reader-module-boundary',
        resolveId(source) {
          if (source === AUTHOR_ENTRY) {
            return `\0${AUTHOR_ENTRY}`;
          }
        },
        load(moduleId) {
          if (moduleId === `\0${AUTHOR_ENTRY}`) {
            return AUTHOR_SOURCE;
          }
        },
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
      }
    ],
    build: {
      write: false,
      lib: {entry: entries, formats: ['es']},
      rolldownOptions: {external: [/^react(?:-dom)?(?:\/|$)/]}
    }
  });
  return chunks;
}

/** Other entries may contain author code, but every deferred reader dependency belongs to its boundary. */
function readReaderModules(
  chunks: ReadonlyMap<string, EmittedChunk>,
  entry: string,
  reach: Reach
): ReadonlySet<string> {
  const normalizedEntry = entry.replaceAll('\\', '/');
  const readerFile = [...chunks].find(
    ([, chunk]) => chunk.facadeModuleId?.replaceAll('\\', '/') === normalizedEntry
  )?.[0];
  if (readerFile === undefined) {
    throw new Error('The build did not emit the requested public reader.');
  }
  const pending = new Set([readerFile]);
  const modules = new Set<string>();
  for (const fileName of pending) {
    const chunk = chunks.get(fileName);
    if (chunk === undefined) {
      continue;
    }
    for (const moduleId of chunk.moduleIds) {
      modules.add(moduleId.replaceAll('\\', '/'));
    }
    const followed = reach === 'deferred' ? [...chunk.imports, ...chunk.dynamicImports] : chunk.imports;
    for (const dependency of followed) {
      pending.add(dependency);
    }
  }
  return modules;
}

function checkIsAuthorModule(moduleId: string): boolean {
  return AUTHOR_MODULES.some(pattern => pattern.test(moduleId));
}
