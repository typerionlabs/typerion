import {fileURLToPath} from 'node:url';

import {build} from 'vite';
import {expect, test} from 'vitest';

/*
 * Constants.
 */

const BUILD_TIMEOUT_MS = 30_000;
const EDITING_STATE = /\/packages\/editor\/src\/state\/(?:cells|check|draft|notebook|store|text)\.ts$/;

/*
 * Tests.
 */

test(
  'the emitted public reader contains no compiler, CodeMirror or author state',
  async () => {
    const entry = fileURLToPath(import.meta.resolve('@typerionlabs/editor/reader'));
    const modules = new Set<string>();
    await build({
      configFile: false,
      root: fileURLToPath(new URL('..', import.meta.url)),
      plugins: [
        {
          name: 'reader-module-boundary',
          generateBundle(_options, bundle) {
            for (const output of Object.values(bundle)) {
              if (output.type === 'chunk') {
                for (const moduleId of output.moduleIds) {
                  modules.add(moduleId.replaceAll('\\', '/'));
                }
              }
            }
          }
        }
      ],
      build: {
        write: false,
        lib: {entry, formats: ['es']},
        rolldownOptions: {external: [/^react(?:-dom)?(?:\/|$)/]}
      }
    });
    expect(modules.has(entry)).toBe(true);
    const forbidden = [...modules].filter(
      moduleId =>
        moduleId.includes('/packages/compiler/') ||
        moduleId.includes('/@codemirror/') ||
        moduleId.includes('/@replit/codemirror-vim/') ||
        moduleId.endsWith('/packages/editor/src/EditorProvider.tsx') ||
        moduleId.endsWith('/packages/editor/src/NotebookView.tsx') ||
        EDITING_STATE.test(moduleId)
    );
    expect(forbidden).toEqual([]);
  },
  BUILD_TIMEOUT_MS
);
