import {fileURLToPath} from 'node:url';

import {build} from 'vite';
import {expect, test} from 'vitest';

/*
 * Types.
 */

type BuildMode = 'standalone' | 'paired';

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
  /\/packages\/compiler\//,
  /\/packages\/check\//,
  /\/@codemirror\//,
  /\/@replit\/codemirror-vim\//,
  /\/packages\/editor\/src\/EditorProvider\.tsx$/,
  /\/packages\/editor\/src\/NotebookView\.tsx$/,
  // Imports are captured while a reader is prepared, so their translation never ships to a reader.
  /\/packages\/editor\/src\/runtimeDependencies\.ts$/,
  /\/packages\/editor\/src\/state\//,
  /\/packages\/format\/src\/(?:writeNotebookFile|writeChecks)\.ts$/,
  /\/packages\/ui\/src\/(?:Menu|SidePanel|Sheet|MultiSelect)\.tsx$/
];
/**
 * What only a server reads a stored build with: the notebook's file reader and its YAML and TOML
 * parsers. A reader's page gets the page form already read, so it never loads these.
 */
const SERVER_MODULES: readonly RegExp[] = [
  /\/packages\/format\/src\/readNotebookFile\.ts$/,
  /\/packages\/editor\/src\/schemas\//,
  /\/node_modules\/(?:\.bun\/[^/]+\/node_modules\/)?(?:yaml|smol-toml)\//
];
const AUTHOR_ENTRY = fileURLToPath(new URL('./reader-boundary-author.ts', import.meta.url));
const AUTHOR_SOURCE = `
export {writeNotebookFile} from '@typerionlabs/format';
export {Menu} from '@typerionlabs/ui';
`;

/*
 * Tests.
 */

test.each(['standalone', 'paired'] as const)(
  'the %s build keeps author code outside the reader and its deferred chunks',
  async mode => {
    const entry = fileURLToPath(import.meta.resolve('@typerionlabs/editor/reader'));
    const chunks = await buildReaderChunks(entry, mode);
    const modules = readReaderModules(chunks, entry);
    const forbidden = [...modules].filter(
      moduleId => checkIsAuthorModule(moduleId) || SERVER_MODULES.some(pattern => pattern.test(moduleId))
    );
    expect(forbidden).toEqual([]);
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
function readReaderModules(chunks: ReadonlyMap<string, EmittedChunk>, entry: string): ReadonlySet<string> {
  const normalizedEntry = entry.replaceAll('\\', '/');
  let readerFile: string | undefined;
  for (const [fileName, chunk] of chunks) {
    if (chunk.facadeModuleId?.replaceAll('\\', '/') === normalizedEntry) {
      readerFile = fileName;
      break;
    }
  }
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
    for (const dependency of chunk.imports) {
      pending.add(dependency);
    }
    for (const dependency of chunk.dynamicImports) {
      pending.add(dependency);
    }
  }
  return modules;
}

function checkIsAuthorModule(moduleId: string): boolean {
  return AUTHOR_MODULES.some(pattern => pattern.test(moduleId));
}
