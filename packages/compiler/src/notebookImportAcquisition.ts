import {computePublishedNotebookHash, readNotebookFile} from '@typerionlabs/format';
import type {ErrorCode, Notebook, PublishedNotebookSnapshot} from '@typerionlabs/format';
import {checkIsNodeSpecifier} from '@typerionlabs/format/cells';
import {PublishedNotebookSnapshotSchema} from '@typerionlabs/format/schemas';
import * as v from 'valibot';

import {describeUnreadNotebook, failUnread} from '#/notebookImportFailures.ts';
import type {DependencyResolution, DependencyResolver} from '#/types/compile.ts';
import type {
  AcquiredNotebook,
  AcquiredNotebookDependency,
  ImportedNotebookSelection,
  NotebookCellSelector,
  NotebookImportAcquisition,
  NotebookImportFailure,
  NotebookImportReader,
  NotebookSourceImport
} from '#/types/notebookImports.ts';

/*
 * Types.
 */

type AcquisitionResult =
  | {readonly dependency: AcquiredNotebookDependency; readonly failure?: never}
  | {readonly dependency?: never; readonly failure: NotebookImportFailure}
  | {readonly dependency?: never; readonly failure?: never};

type ValidatedResolution = AcquisitionResult | PublishedNotebookSnapshot;

type PreparedNotebook = {
  readonly snapshot: PublishedNotebookSnapshot;
  readonly selection: ImportedNotebookSelection;
};

type PreparationResult =
  | {readonly prepared: PreparedNotebook; readonly unreadable?: never}
  | {readonly prepared?: never; readonly unreadable: ErrorCode};

/*
 * Constants.
 */

const REMOVED_CODE = 'notebook-import-removed';

/** What an author can do about a removed import, whichever notebook in the chain is gone. */
const REMOVED_REMEDY = 'Remove this import or import another notebook.';

/*
 * Schemas.
 */

const DependencyResolutionSchema = v.variant('kind', [
  v.object({kind: v.literal('found'), source: v.string()}),
  v.object({kind: v.literal('notebook'), snapshot: PublishedNotebookSnapshotSchema}),
  v.object({kind: v.literal('missing')}),
  v.object({kind: v.literal('removed')}),
  v.object({kind: v.literal('failed'), reason: v.string()})
]);

/*
 * Acquisition.
 */

/**
 * Acquires verified notebook closures and constants modules for the root's direct imports.
 * @sideEffect Async: resolves imports and reads and selects published notebook cells.
 */
export async function acquireNotebookImports(
  notebook: Notebook,
  imports: readonly NotebookSourceImport[],
  resolve: DependencyResolver,
  readImports: NotebookImportReader,
  selectCells: NotebookCellSelector,
  policy: 'pinned' | 'update' = 'pinned'
): Promise<NotebookImportAcquisition> {
  const requests = new Map<string, Promise<unknown>>();
  const hashes = new Map<string, Map<string, Promise<string>>>();
  const preparations = new Map<string, Promise<PreparationResult>>();
  const acquired = new Map<string, AcquiredNotebook>();
  const direct = new Map<string, AcquiredNotebookDependency>();
  const failures = new Map<string, NotebookImportFailure>();
  const pins: Record<string, string> = {};

  function request(specifier: string, pin: string | undefined): Promise<unknown> {
    const key = JSON.stringify([specifier, pin]);
    const cached = requests.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const result = Promise.resolve()
      .then(() => resolve(specifier, pin))
      .catch((error: unknown) => ({
        kind: 'failed',
        reason: error instanceof Error ? error.message : String(error)
      }));
    requests.set(key, result);
    return result;
  }

  function hashSnapshot(snapshot: PublishedNotebookSnapshot): Promise<string> {
    const manifest = JSON.stringify(snapshot.manifest, ['path', 'sha256', 'bytes']);
    let byManifest = hashes.get(snapshot.source);
    if (byManifest === undefined) {
      byManifest = new Map();
      hashes.set(snapshot.source, byManifest);
    }
    const cached = byManifest.get(manifest);
    if (cached !== undefined) {
      return cached;
    }
    const result = computePublishedNotebookHash(snapshot.source, snapshot.manifest);
    byManifest.set(manifest, result);
    return result;
  }

  /**
   * Parses and selects a verified snapshot once per specifier and digest. A notebook format refuses
   * comes back as its code alone, since each importer words it for itself.
   */
  function prepare(key: string, snapshot: PublishedNotebookSnapshot): Promise<PreparationResult> {
    const cached = preparations.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const result = (async (): Promise<PreparationResult> => {
      const read = readNotebookFile(snapshot.source);
      if (read.notebook === undefined) {
        return {unreadable: read.problems[0].code};
      }
      const sourceImports = await readImports(read.notebook);
      return {prepared: {snapshot, selection: selectCells(read.notebook, sourceImports)}};
    })();
    preparations.set(key, result);
    return result;
  }

  /** Classifies validated providers against the captured notebook and pin. */
  function validateResolution(
    specifier: string,
    pin: string | undefined,
    knownPin: string | undefined,
    scope: 'root' | 'published',
    importer: string | undefined,
    input: unknown
  ): ValidatedResolution {
    const resolution = readProviderResolution(specifier, importer, input);
    if ('code' in resolution) {
      return {failure: resolution};
    }
    if (resolution.kind === 'removed' || resolution.kind === 'missing') {
      return readAbsence(resolution.kind, specifier, scope, knownPin);
    }
    if (resolution.kind === 'found') {
      if (knownPin !== undefined) {
        return {
          failure: failUnread(
            'notebook-hash-mismatch',
            {kind: 'unverified', notebook: specifier, why: 'pin-mismatch'},
            importer
          )
        };
      }
      return {dependency: {kind: 'module', specifier, source: resolution.source}};
    }
    if (scope === 'published' && pin === undefined) {
      return {
        failure: failUnread('notebook-import-unpinned', {kind: 'unpinned', notebook: specifier}, importer)
      };
    }
    return resolution.snapshot;
  }

  /** Verifies the provider's digest and the requested pin using the operation-local digest memo. */
  async function verifySnapshot(
    specifier: string,
    pin: string | undefined,
    importer: string | undefined,
    snapshot: PublishedNotebookSnapshot,
    path: Parameters<typeof acquire>[3]
  ): Promise<string | NotebookImportFailure> {
    const hash = await hashSnapshot(snapshot);
    if (hash !== snapshot.sha256) {
      const unread = {kind: 'unverified', notebook: specifier, why: 'hash-mismatch'} as const;
      return failUnread('notebook-hash-mismatch', unread, importer);
    }
    const cycleStart = path.findIndex(owner => owner.specifier === specifier && owner.hash === hash);
    if (cycleStart !== -1) {
      const cycle = [...path.slice(cycleStart).map(owner => owner.specifier), specifier];
      return {
        code: 'notebook-import-cycle',
        message: `These notebooks import each other in a cycle: ${cycle.join(' → ')}.`
      };
    }
    if (pin !== undefined && hash !== pin) {
      const unread = {kind: 'unverified', notebook: specifier, why: 'pin-mismatch'} as const;
      return failUnread('notebook-hash-mismatch', unread, importer);
    }
    return hash;
  }

  /** Visits verified notebooks recursively and settles each node after its dependencies. */
  async function acquire(
    specifier: string,
    pin: string | undefined,
    scope: 'root' | 'published',
    path: readonly {readonly specifier: string; readonly hash: string}[],
    knownPin: string | undefined = pin
  ): Promise<AcquisitionResult> {
    const importer = path.at(-1)?.specifier;
    const resolution = validateResolution(
      specifier,
      pin,
      knownPin,
      scope,
      importer,
      await request(specifier, pin)
    );
    if (!('source' in resolution)) {
      return resolution;
    }
    const snapshot = resolution;
    const hash = await verifySnapshot(specifier, pin, importer, snapshot, path);
    if (typeof hash !== 'string') {
      return {failure: hash};
    }
    const key = JSON.stringify([specifier, hash]);
    const cached = acquired.get(key);
    if (cached !== undefined) {
      return {dependency: {kind: 'notebook', node: cached}};
    }
    const preparation = await prepare(key, snapshot);
    if (preparation.unreadable !== undefined) {
      const unread = {kind: 'unreadable', notebook: specifier, code: preparation.unreadable} as const;
      return {failure: failUnread('notebook-source-invalid', unread, importer)};
    }
    const {selection} = preparation.prepared;
    const dependencies = await readDependencies(specifier, selection, [...path, {specifier, hash}]);
    if (!(dependencies instanceof Map)) {
      return {failure: dependencies};
    }
    const node: AcquiredNotebook = {
      key,
      specifier,
      snapshot: preparation.prepared.snapshot,
      notebook: selection.notebook,
      entryCell: selection.entryCell,
      sourceImports: selection.imports,
      imports: dependencies
    };
    acquired.set(key, node);
    return {dependency: {kind: 'notebook', node}};
  }

  /** Expands a selected closure atomically, retaining no partial child map on failure. */
  async function readDependencies(
    specifier: string,
    selection: ImportedNotebookSelection,
    path: Parameters<typeof acquire>[3]
  ): Promise<Map<string, AcquiredNotebookDependency> | NotebookImportFailure> {
    const dependencies = new Map<string, AcquiredNotebookDependency>();
    for (const child of listSpecifiers(selection.imports)) {
      const result = await acquire(child, selection.notebook.lock.imports?.[child], 'published', path);
      if (result.failure !== undefined) {
        return readImportFailure(specifier, result.failure);
      }
      if (result.dependency !== undefined) {
        dependencies.set(child, result.dependency);
      }
    }
    return dependencies;
  }

  for (const specifier of listSpecifiers(imports)) {
    const previousPin = notebook.lock.imports?.[specifier];
    if (previousPin !== undefined) {
      pins[specifier] = previousPin;
    }
    const pin = policy === 'pinned' ? previousPin : undefined;
    const result = await acquire(specifier, pin, 'root', [], previousPin);
    if (result.failure !== undefined) {
      failures.set(specifier, result.failure);
      continue;
    }
    if (result.dependency !== undefined) {
      direct.set(specifier, result.dependency);
      if (result.dependency.kind === 'notebook') {
        pins[specifier] = result.dependency.node.snapshot.sha256;
      }
    }
  }

  const included = new Set<string>();
  const nodes: AcquiredNotebook[] = [];
  function include(node: AcquiredNotebook): void {
    if (included.has(node.key)) {
      return;
    }
    included.add(node.key);
    for (const dependency of node.imports.values()) {
      if (dependency.kind === 'notebook') {
        include(dependency.node);
      }
    }
    nodes.push(node);
  }
  for (const dependency of direct.values()) {
    if (dependency.kind === 'notebook') {
      include(dependency.node);
    }
  }
  return {imports: direct, nodes, failures, pins};
}

/*
 * Helpers.
 */

function readImportFailure(specifier: string, failure: NotebookImportFailure): NotebookImportFailure {
  if (failure.removed !== undefined) {
    const {removed} = failure;
    return {
      code: REMOVED_CODE,
      message: `${specifier} imports ${removed}, which is no longer available. ${REMOVED_REMEDY}`,
      removed
    };
  }
  if (failure.unread !== undefined) {
    const {code, unread} = failure;
    return {code, message: describeUnreadNotebook(unread, specifier), unread};
  }
  if (failure.code === 'notebook-import-cycle') {
    return failure;
  }
  return {code: failure.code, message: `While loading ${specifier}: ${failure.message}`};
}

/**
 * A notebook the resolver doesn't have. One that was removed fails wherever it's imported. One never
 * found fails only where a pin promised it, since an unpinned root import is then just unknown, which
 * the checker reports in its own words.
 */
function readAbsence(
  kind: 'removed' | 'missing',
  specifier: string,
  scope: 'root' | 'published',
  knownPin: string | undefined
): ValidatedResolution {
  if (kind === 'removed') {
    return {
      failure: {
        code: REMOVED_CODE,
        message: `${specifier} is no longer available. ${REMOVED_REMEDY}`,
        removed: specifier
      }
    };
  }
  if (scope === 'root' && knownPin === undefined) {
    return {};
  }
  return {failure: {code: 'notebook-import-missing', message: `Couldn't find ${specifier}.`}};
}

/** Parses provider results once and names failures before notebook policy. */
function readProviderResolution(
  specifier: string,
  importer: string | undefined,
  input: unknown
): Exclude<DependencyResolution, {kind: 'failed'}> | NotebookImportFailure {
  const parsed = v.safeParse(DependencyResolutionSchema, input);
  if (parsed.success) {
    const resolution = parsed.output;
    if (resolution.kind === 'failed') {
      return {code: 'dependency-failed', message: `Couldn't load ${specifier}: ${resolution.reason}`};
    }
    return resolution;
  }
  if (
    typeof input === 'object' &&
    input !== null &&
    'kind' in input &&
    input.kind === 'notebook' &&
    'snapshot' in input
  ) {
    const unread = {kind: 'unverified', notebook: specifier, why: 'invalid'} as const;
    return failUnread('notebook-snapshot-invalid', unread, importer);
  }
  return failUnread('dependency-failed', {kind: 'unverified', notebook: specifier, why: 'invalid'}, importer);
}

function listSpecifiers(imports: readonly NotebookSourceImport[]): readonly string[] {
  return [...new Set(imports.map(({specifier}) => specifier).filter(checkIsNodeSpecifier))];
}
