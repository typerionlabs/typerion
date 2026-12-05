import type {Lock, LockEntry, Notebook} from '@typerionlabs/format';
import {quoteAuthorText} from '@typerionlabs/format/author-text';
import {listRPackages} from '@typerionlabs/format/cells';
import {FILE_LANGUAGES} from '@typerionlabs/format/file-languages';
import type {RuntimeMessage} from '@typerionlabs/runtime';
import {cranPinsSchema} from '@typerionlabs/runtime/schemas';
import * as v from 'valibot';

/*
 * Types.
 */

/** What an R cell's run installed, each package at its version with its archive's SHA-256. */
export type InstalledCranPackages = Extract<RuntimeMessage, {readonly type: 'cell-packages'}>['packages'];

/** What each package an R cell's run installed needs to load, by the package's name. */
export type CranPackageNeeds = Extract<RuntimeMessage, {readonly type: 'cell-package-needs'}>['needs'];

/*
 * Constants.
 */

const NO_PINS: Readonly<Record<string, LockEntry>> = {};

/*
 * Helpers.
 */

/**
 * The CRAN tables with what a cell's run installed that the lock lacks, or `undefined` when it lacks
 * none. Every install joins `[resolved.cran]`, and one the cell's source loads also joins `[cran]`, as a
 * Python cell's imports are its direct pins. A name the lock pins stays as written, since the runtime
 * installs a pinned name at its pin or not at all. A cell of an imported notebook adds nothing, because
 * its own lock governs it.
 */
export function computeCranPinUpdates(
  notebook: Notebook,
  cellName: string,
  installed: InstalledCranPackages
): Pick<Lock, 'packages' | 'resolved'> | undefined {
  const cell = notebook.cells.find(candidate => candidate.name === cellName);
  if (cell === undefined) {
    return undefined;
  }
  const direct = notebook.lock.packages.cran ?? NO_PINS;
  const resolved = notebook.lock.resolved.cran ?? NO_PINS;
  const added = Object.entries(installed).filter(
    ([name]) => !Object.hasOwn(direct, name) && !Object.hasOwn(resolved, name)
  );
  if (added.length === 0) {
    return undefined;
  }
  const loaded = new Set(listRPackages(cell.source));
  const pins = added.map(([name, {version, sha256}]) => [name, {version, sha256}] as const);
  return {
    packages: {cran: {...direct, ...Object.fromEntries(pins.filter(([name]) => loaded.has(name)))}},
    resolved: {cran: {...resolved, ...Object.fromEntries(pins)}}
  };
}

/**
 * The CRAN archives a notebook's R cells install, read from its lock: `undefined` when it has no R cell,
 * or why the lock's broad strings don't fit the stricter run protocol.
 */
export function readCranPins(
  notebook: Notebook
):
  | {readonly kind: 'pins'; readonly pins: v.InferOutput<typeof cranPinsSchema> | undefined}
  | {readonly kind: 'refused'; readonly reason: string} {
  if (!notebook.cells.some(cell => FILE_LANGUAGES[cell.language].lockEcosystem === 'cran')) {
    return {kind: 'pins', pins: undefined};
  }
  const parsed = v.safeParse(cranPinsSchema, {
    ...notebook.lock.resolved.cran,
    ...notebook.lock.packages.cran
  });
  if (parsed.success) {
    return {kind: 'pins', pins: parsed.output};
  }
  return {kind: 'refused', reason: describeCranPinIssue(parsed.issues[0])};
}

/** The schema says what's wrong. This names the entry it's about, as the author wrote it. */
function describeCranPinIssue(issue: v.BaseIssue<unknown>): string {
  const [entry, field] = issue.path ?? [];
  if (entry === undefined) {
    return issue.message;
  }
  const name = String(entry.key);
  if (field?.key === 'version') {
    return `The lock’s CRAN version for ${quoteAuthorText(name)}, ${quoteAuthorText(String(field.value))}, ${issue.message}`;
  }
  return `The lock’s CRAN package ${quoteAuthorText(name)} ${issue.message}`;
}
