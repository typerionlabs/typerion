import {describe, expect, it, vi} from 'vite-plus/test';

import {acquireNotebookImports} from '#/notebookImportAcquisition.ts';
import {selectImportedNotebook} from '#/notebookImportModules.ts';
import {
  publishImportNotebook,
  readFixtureNotebookImports,
  readImportNotebook
} from '#/notebookImports.fixture.ts';
import type {DependencyResolver} from '#/types/compile.ts';

const LEFT = 'typerion:lab/left';
const RIGHT = 'typerion:lab/right';
const SHARED = 'typerion:lab/shared';
const MODULE = 'typerion:lab/module';
const MIDDLE = 'typerion:lab/middle';
/** The pin a publisher kept for a notebook since removed. */
const GONE = 'b'.repeat(64);

/*
 * Tests.
 */

describe('acquireNotebookImports', () => {
  it('keeps separately pinned versions and deduplicates repeated requests', async () => {
    const first = await publishImportNotebook(source('export const value = 1;'));
    const second = await publishImportNotebook(source('export const value = 2;'));
    const left = await publishImportNotebook(
      source(`import '${SHARED}'; import '${MODULE}';`, {[SHARED]: first.sha256})
    );
    const right = await publishImportNotebook(source(`import '${SHARED}';`, {[SHARED]: second.sha256}));
    const root = readImportNotebook(source(`import '${LEFT}'; import '${LEFT}'; import '${RIGHT}';`));
    const resolve = vi.fn<DependencyResolver>(async (specifier, pin) => {
      if (specifier === MODULE) {
        return {kind: 'found', source: 'export const standard = 1;'};
      }
      if (specifier === SHARED) {
        return {kind: 'notebook', snapshot: pin === first.sha256 ? first : second};
      }
      if (specifier === LEFT) {
        return {kind: 'notebook', snapshot: left};
      }
      return {kind: 'notebook', snapshot: right};
    });
    const result = await acquireNotebookImports(
      root,
      await readFixtureNotebookImports(root),
      resolve,
      readFixtureNotebookImports,
      selectImportedNotebook
    );

    expect(result.failures.size).toBe(0);
    expect(result.nodes.map(node => [node.specifier, node.snapshot.sha256])).toEqual([
      [SHARED, first.sha256],
      [LEFT, left.sha256],
      [SHARED, second.sha256],
      [RIGHT, right.sha256]
    ]);
    expect(result.nodes[1]?.imports.get(MODULE)).toEqual({
      kind: 'module',
      specifier: MODULE,
      source: 'export const standard = 1;'
    });
    expect(result.pins).toEqual({[LEFT]: left.sha256, [RIGHT]: right.sha256});
    expect(resolve).toHaveBeenCalledTimes(5);
  });

  it('names a removed notebook from each import that reaches it, however deep', async () => {
    const middle = await publishImportNotebook(source(`import '${SHARED}';`, {[SHARED]: GONE}));
    const left = await publishImportNotebook(source(`import '${SHARED}';`, {[SHARED]: GONE}));
    const right = await publishImportNotebook(source(`import '${MIDDLE}';`, {[MIDDLE]: middle.sha256}));
    const root = readImportNotebook(source(`import '${LEFT}'; import '${RIGHT}';`));
    const snapshots = new Map([
      [LEFT, left],
      [RIGHT, right],
      [MIDDLE, middle]
    ]);
    const resolve: DependencyResolver = async specifier => {
      const snapshot = snapshots.get(specifier);
      return snapshot === undefined ? {kind: 'removed'} : {kind: 'notebook', snapshot};
    };

    const result = await acquireNotebookImports(
      root,
      await readFixtureNotebookImports(root),
      resolve,
      readFixtureNotebookImports,
      selectImportedNotebook
    );

    expect(result.failures.get(LEFT)?.message).toBe(
      `${LEFT} imports ${SHARED}, which is no longer available. Remove this import or import another notebook.`
    );
    expect(result.failures.get(RIGHT)?.message).toBe(
      `${RIGHT} imports ${SHARED}, which is no longer available. Remove this import or import another notebook.`
    );
  });

  it('rejects an unpinned child without capturing its parent', async () => {
    const shared = await publishImportNotebook(source('export const value = 1;'));
    const left = await publishImportNotebook(source(`import '${MODULE}'; import '${SHARED}';`));
    const root = readImportNotebook(source(`import '${LEFT}';`));
    const resolve: DependencyResolver = async specifier => {
      if (specifier === MODULE) {
        return {kind: 'found', source: 'export {};'};
      }
      return {kind: 'notebook', snapshot: specifier === LEFT ? left : shared};
    };
    const result = await acquireNotebookImports(
      root,
      await readFixtureNotebookImports(root),
      resolve,
      readFixtureNotebookImports,
      selectImportedNotebook
    );

    expect(result.failures.get(LEFT)?.code).toBe('notebook-import-unpinned');
    expect(result.imports.size).toBe(0);
    expect(result.nodes).toEqual([]);
    expect(result.pins).toEqual({});
  });

  it('rejects tampering and updates only the root pin when requested', async () => {
    const old = await publishImportNotebook(source('export const value = 1;'));
    const latest = await publishImportNotebook(source('export const value = 2;'));
    const root = readImportNotebook(source(`import '${LEFT}';`, {[LEFT]: old.sha256}));
    const resolve = vi.fn<DependencyResolver>(async (_specifier, pin) => ({
      kind: 'notebook',
      snapshot: pin === undefined ? latest : {...old, source: latest.source}
    }));
    const pinned = await acquireNotebookImports(
      root,
      await readFixtureNotebookImports(root),
      resolve,
      readFixtureNotebookImports,
      selectImportedNotebook
    );
    expect(pinned.failures.get(LEFT)?.code).toBe('notebook-hash-mismatch');
    const updated = await acquireNotebookImports(
      root,
      await readFixtureNotebookImports(root),
      resolve,
      readFixtureNotebookImports,
      selectImportedNotebook,
      'update'
    );
    expect(updated.failures.size).toBe(0);
    expect(updated.pins).toEqual({[LEFT]: latest.sha256});
    expect(resolve).toHaveBeenNthCalledWith(1, LEFT, old.sha256);
    expect(resolve).toHaveBeenNthCalledWith(2, LEFT, undefined);
  });
  it('does not replace a saved notebook with a module during an update', async () => {
    const old = await publishImportNotebook(source('export const value = 1;'));
    const root = readImportNotebook(source(`import '${LEFT}';`, {[LEFT]: old.sha256}));
    const resolve: DependencyResolver = async () => ({kind: 'found', source: 'export const value = 2;'});
    const result = await acquireNotebookImports(
      root,
      await readFixtureNotebookImports(root),
      resolve,
      readFixtureNotebookImports,
      selectImportedNotebook,
      'update'
    );

    expect(result.failures.get(LEFT)?.code).toBe('notebook-hash-mismatch');
    expect(result.imports.has(LEFT)).toBe(false);
    expect(result.nodes).toEqual([]);
    expect(result.pins).toEqual({[LEFT]: old.sha256});
  });

  it.each(['pinned', 'update'] as const)(
    'reports a missing saved notebook under the %s policy',
    async policy => {
      const old = await publishImportNotebook(source('export const value = 1;'));
      const root = readImportNotebook(source(`import '${LEFT}';`, {[LEFT]: old.sha256}));
      const resolve: DependencyResolver = async () => ({kind: 'missing'});
      const result = await acquireNotebookImports(
        root,
        await readFixtureNotebookImports(root),
        resolve,
        readFixtureNotebookImports,
        selectImportedNotebook,
        policy
      );

      expect(result.failures.get(LEFT)?.code).toBe('notebook-import-missing');
      expect(result.imports.has(LEFT)).toBe(false);
      expect(result.nodes).toEqual([]);
      expect(result.pins).toEqual({[LEFT]: old.sha256});
    }
  );

  it.each(['unsupported discriminator', 'null'] as const)(
    'rejects an untrusted provider response with %s',
    async response => {
      const snapshot = await publishImportNotebook(source('export const value = 1;'));
      const root = readImportNotebook(source(`import '${LEFT}';`));
      const json = JSON.stringify(response === 'null' ? null : {kind: 'unsupported', snapshot});
      const resolve: DependencyResolver = async () => JSON.parse(json);
      const result = await acquireNotebookImports(
        root,
        await readFixtureNotebookImports(root),
        resolve,
        readFixtureNotebookImports,
        selectImportedNotebook
      );

      expect(result.failures.get(LEFT)?.code).toBe('dependency-failed');
      expect(result.failures.get(LEFT)?.message).toContain(LEFT);
      expect(result.imports.has(LEFT)).toBe(false);
      expect(result.nodes).toEqual([]);
      expect(result.pins).toEqual({});
    }
  );
});

/*
 * Helpers.
 */

function source(body: string, imports: Readonly<Record<string, string>> = {}): string {
  const pins = Object.entries(imports).map(
    ([specifier, hash]) => `${JSON.stringify(specifier)} = ${JSON.stringify(hash)}`
  );
  return `---\ntyperion: 1\n---\n\n\`\`\`ts {#result}\n${body}\n\`\`\`\n\n\`\`\`toml {.lock}\n[imports]\n${pins.join('\n')}\n\`\`\`\n`;
}
