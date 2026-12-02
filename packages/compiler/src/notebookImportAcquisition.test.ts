import {readNotebookFile} from '@typerionlabs/format';
import type {PublishedNotebookSnapshot} from '@typerionlabs/format';
import {describe, expect, it, vi} from 'vite-plus/test';

import {acquireNotebookImports} from '#/notebookImportAcquisition.ts';
import {selectImportedNotebook} from '#/notebookImportModules.ts';
import {
  publishImportNotebook,
  readFixtureNotebookImports,
  readImportNotebook
} from '#/notebookImports.fixture.ts';
import type {DependencyResolver} from '#/types/compile.ts';

type Arrival = (old: PublishedNotebookSnapshot, latest: PublishedNotebookSnapshot) => unknown;

const LEFT = 'typerion:lab/left';
const RIGHT = 'typerion:lab/right';
const SHARED = 'typerion:lab/shared';
const MODULE = 'typerion:lab/module';
const MIDDLE = 'typerion:lab/middle';
/** The pin a publisher kept for a notebook since removed. */
const GONE = 'b'.repeat(64);
/** A pin no published copy has, which is what any pin that would close a loop must be. */
const UNPUBLISHED = 'c'.repeat(64);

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

  it("words a file format refuses for the notebook imported, never in its owner's words", async () => {
    const broken = await publishImportNotebook('No front matter here.');
    const middle = await publishImportNotebook(source(`import '${SHARED}';`, {[SHARED]: broken.sha256}));
    const right = await publishImportNotebook(source(`import '${MIDDLE}';`, {[MIDDLE]: middle.sha256}));
    const root = readImportNotebook(source(`import '${LEFT}'; import '${RIGHT}';`));
    const snapshots = new Map([
      [LEFT, broken],
      [RIGHT, right],
      [MIDDLE, middle],
      [SHARED, broken]
    ]);
    const resolve: DependencyResolver = async specifier => {
      const snapshot = snapshots.get(specifier);
      return snapshot === undefined ? {kind: 'missing'} : {kind: 'notebook', snapshot};
    };

    const result = await acquireNotebookImports(
      root,
      await readFixtureNotebookImports(root),
      resolve,
      readFixtureNotebookImports,
      selectImportedNotebook
    );

    expect(result.failures.get(LEFT)?.message).toBe(
      `\`${LEFT}\` isn't a notebook Typerion can read. Its author needs to fix it. Import it again once they have.`
    );
    expect(result.failures.get(RIGHT)?.message).toBe(
      `\`${RIGHT}\` imports \`${SHARED}\`, and it isn't a notebook Typerion can read, so \`${RIGHT}\` can't be read here. \`${RIGHT}\`'s author needs to publish it again with a \`${SHARED}\` that reads. Import \`${RIGHT}\` again once they have.`
    );
    const [ownerProblem] = readNotebookFile(broken.source).problems;
    for (const failure of result.failures.values()) {
      expect(failure.message).not.toContain(ownerProblem?.message);
      expect(failure.message).not.toMatch(/\bline\b/i);
    }
  });

  it.each([
    ['pin-mismatch', 'is another copy than the pinned one', (_old, latest) => latest],
    [
      'hash-mismatch',
      'has bytes its hash does not match',
      (old, latest) => ({...old, source: latest.source})
    ],
    ['invalid', 'is no snapshot at all', () => ({source: 1})]
  ] as const satisfies readonly (readonly [string, string, Arrival])[])(
    'keeps a %s apart, when what arrived %s, but words it as one fault where it is published',
    async (why, _case, arrive) => {
      const old = await publishImportNotebook(source('export const value = 1;'));
      const latest = await publishImportNotebook(source('export const value = 2;'));
      const right = await publishImportNotebook(source(`import '${SHARED}';`, {[SHARED]: old.sha256}));
      const root = readImportNotebook(source(`import '${LEFT}'; import '${RIGHT}';`, {[LEFT]: old.sha256}));
      const arrived = arrive(old, latest);
      // A provider is untrusted, so what it hands over can be anything at all.
      const resolve = (async (specifier: string) => ({
        kind: 'notebook',
        snapshot: specifier === RIGHT ? right : arrived
      })) as DependencyResolver;

      const result = await acquireNotebookImports(
        root,
        await readFixtureNotebookImports(root),
        resolve,
        readFixtureNotebookImports,
        selectImportedNotebook
      );

      const fault =
        'isn’t the copy that was published, so Typerion didn’t use it. The site serving it is at fault, not your notebook. Try again later.';
      expect(result.failures.get(LEFT)?.unread).toEqual({kind: 'unverified', notebook: LEFT, why});
      expect(result.failures.get(LEFT)?.message).toBe(`What arrived for \`${LEFT}\` ${fault}`);
      expect(result.failures.get(RIGHT)?.unread).toEqual({kind: 'unverified', notebook: SHARED, why});
      expect(result.failures.get(RIGHT)?.message).toBe(
        `\`${RIGHT}\` imports \`${SHARED}\`, and what arrived for \`${SHARED}\` ${fault}`
      );
    }
  );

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
    expect(result.failures.get(LEFT)?.message).toBe(
      `\`${LEFT}\` imports \`${SHARED}\` without pinning it, so \`${LEFT}\` can't be read here. \`${LEFT}\`'s author needs to pin it and publish again.`
    );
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

  it.each(['itself', 'a notebook that imports it'] as const)(
    'names the authored cycle when a provider returns the active snapshot of %s',
    async through => {
      const right = await publishImportNotebook(source(`import '${LEFT}';`, {[LEFT]: UNPUBLISHED}));
      const left = await publishImportNotebook(computeLoopSource(through, right));
      const root = readImportNotebook(source(`import '${LEFT}';`, {[LEFT]: left.sha256}));
      // A provider is untrusted, so it answers every pin with the copy that would close the loop.
      const resolve = vi.fn<DependencyResolver>(async specifier => ({
        kind: 'notebook',
        snapshot: specifier === LEFT ? left : right
      }));

      const result = await acquireNotebookImports(
        root,
        await readFixtureNotebookImports(root),
        resolve,
        readFixtureNotebookImports,
        selectImportedNotebook
      );

      const cycle = through === 'itself' ? [LEFT, LEFT] : [LEFT, RIGHT, LEFT];
      expect(result.failures.get(LEFT)).toEqual({
        code: 'notebook-import-cycle',
        message: `These notebooks import each other in a cycle: ${cycle.join(' → ')}.`
      });
      expect(result.nodes).toEqual([]);
      const requests = through === 'itself' ? 2 : 3;
      expect(resolve).toHaveBeenCalledTimes(requests);
    }
  );

  it('names a three-notebook cycle past the entry notebook without capturing a partial graph', async () => {
    const shared = await publishImportNotebook(source(`import '${LEFT}';`, {[LEFT]: UNPUBLISHED}));
    const right = await publishImportNotebook(source(`import '${SHARED}';`, {[SHARED]: shared.sha256}));
    const left = await publishImportNotebook(source(`import '${RIGHT}';`, {[RIGHT]: right.sha256}));
    const entry = await publishImportNotebook(source(`import '${LEFT}';`, {[LEFT]: left.sha256}));
    const root = readImportNotebook(source(`import '${MIDDLE}';`));
    const snapshots = new Map([
      [MIDDLE, entry],
      [LEFT, left],
      [RIGHT, right],
      [SHARED, shared]
    ]);
    const result = await acquireNotebookImports(
      root,
      await readFixtureNotebookImports(root),
      async specifier => {
        const snapshot = snapshots.get(specifier);
        return snapshot === undefined ? {kind: 'missing'} : {kind: 'notebook', snapshot};
      },
      readFixtureNotebookImports,
      selectImportedNotebook
    );

    expect(result.failures.get(MIDDLE)).toEqual({
      code: 'notebook-import-cycle',
      message: `These notebooks import each other in a cycle: ${LEFT} → ${RIGHT} → ${SHARED} → ${LEFT}.`
    });
    expect(result.nodes).toEqual([]);
    expect(result.imports.size).toBe(0);
  });

  it('reads a notebook that imports an earlier copy of its importer, each copy apart', async () => {
    const earlier = await publishImportNotebook(source('export const value = 1;'));
    const right = await publishImportNotebook(source(`import '${LEFT}';`, {[LEFT]: earlier.sha256}));
    const later = await publishImportNotebook(source(`import '${RIGHT}';`, {[RIGHT]: right.sha256}));
    const root = readImportNotebook(source(`import '${LEFT}';`, {[LEFT]: later.sha256}));
    const resolve: DependencyResolver = async (specifier, pin) => {
      if (specifier === RIGHT) {
        return {kind: 'notebook', snapshot: right};
      }
      return {kind: 'notebook', snapshot: pin === earlier.sha256 ? earlier : later};
    };

    const result = await acquireNotebookImports(
      root,
      await readFixtureNotebookImports(root),
      resolve,
      readFixtureNotebookImports,
      selectImportedNotebook
    );

    expect(result.failures.size).toBe(0);
    expect(result.nodes.map(node => [node.specifier, node.snapshot.sha256])).toEqual([
      [LEFT, earlier.sha256],
      [RIGHT, right.sha256],
      [LEFT, later.sha256]
    ]);
  });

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

/** The left notebook's source, pinning either itself or the right notebook, which pins it back. */
function computeLoopSource(
  through: 'itself' | 'a notebook that imports it',
  right: PublishedNotebookSnapshot
): string {
  if (through === 'itself') {
    return source(`import '${LEFT}';`, {[LEFT]: UNPUBLISHED});
  }
  return source(`import '${RIGHT}';`, {[RIGHT]: right.sha256});
}
