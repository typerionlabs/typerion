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
const EDITOR_STATE_DIRECTORY = '/packages/editor/src/state/';
const FORMAT_AUTHOR_MODULE = /\/packages\/format\/src\/(?:writeNotebookFile|writeChecks)\.ts$/;
const UI_AUTHOR_MODULE = /\/packages\/ui\/src\/(?:Menu|SidePanel|Sheet|MultiSelect)\.tsx$/;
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
    const forbidden = [...modules].filter(checkIsAuthorModule);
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
  return (
    moduleId.includes('/packages/compiler/') ||
    moduleId.includes('/packages/check/') ||
    moduleId.includes('/@codemirror/') ||
    moduleId.includes('/@replit/codemirror-vim/') ||
    moduleId.endsWith('/packages/editor/src/EditorProvider.tsx') ||
    moduleId.endsWith('/packages/editor/src/NotebookView.tsx') ||
    moduleId.includes(EDITOR_STATE_DIRECTORY) ||
    FORMAT_AUTHOR_MODULE.test(moduleId) ||
    UI_AUTHOR_MODULE.test(moduleId)
  );
}
