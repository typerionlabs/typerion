/*
 * Which cells of a checked run sit out, and behind which cell. It reads only a run's own cells, so a
 * reader's page holds it without the planner or the compiler.
 */

import type {RunCell} from '@typerionlabs/runtime';

import {listRunCellImports} from '#/runCellImports.ts';
import type {RunAdmission} from '#/runPlan.ts';

/*
 * Constants.
 */

export const CELL_PREFIX = 'cell:';

/*
 * Helpers.
 */

/** Retains unfinished owners and their readers without discarding the complete manifest. */
export async function holdFrozenRuns(plan: RunAdmission, frozen: ReadonlySet<string>): Promise<RunAdmission> {
  if (frozen.size === 0) {
    return plan;
  }
  const order = plan.cells.map(cell => cell.name);
  const reads = new Map(
    await Promise.all(plan.cells.map(async cell => [cell.name, await listCellReads(cell)] as const))
  );
  const readImports = (name: string): readonly string[] => reads.get(name) ?? [];
  const stopped = new Set([...plan.satOut, ...order.filter(name => frozen.has(name))]);
  const sittingOut = collectClosure([...stopped], name =>
    order.filter(candidate => readImports(candidate).includes(name))
  );
  const waitingOnByCell = new Map(plan.waitingOnByCell);
  for (const name of sittingOut) {
    if (stopped.has(name)) {
      continue;
    }
    const blocker = findNearestStopped(name, order, readImports, stopped);
    if (blocker !== undefined) {
      waitingOnByCell.set(name, blocker);
    }
  }
  return {
    ...plan,
    executed: plan.executed.filter(name => !sittingOut.has(name)),
    satOut: order.filter(name => sittingOut.has(name)),
    waitingOnByCell
  };
}

/** The cells of this notebook a run cell reads, by name. */
export async function listCellReads(cell: RunCell): Promise<readonly string[]> {
  return (await listRunCellImports(cell)).flatMap(specifier =>
    specifier.startsWith(CELL_PREFIX) ? [specifier.slice(CELL_PREFIX.length)] : []
  );
}

/**
 * The stopped cell `name` reads, directly or through others, that sits nearest above it in notebook
 * order, which is the one its author most likely just edited.
 */
export function findNearestStopped(
  name: string,
  order: readonly string[],
  readImports: (name: string) => readonly string[],
  stopped: ReadonlySet<string>
): string | undefined {
  const reached = collectClosure(readImports(name), readImports);
  return order.findLast(candidate => reached.has(candidate) && stopped.has(candidate));
}

/** The starting names plus everything reachable from them through `readNext`. */
export function collectClosure(
  start: readonly string[],
  readNext: (name: string) => readonly string[]
): Set<string> {
  const reached = new Set<string>();
  const pending = [...start];
  while (pending.length > 0) {
    const name = pending.pop();
    if (name === undefined || reached.has(name)) {
      continue;
    }
    reached.add(name);
    pending.push(...readNext(name));
  }
  return reached;
}
