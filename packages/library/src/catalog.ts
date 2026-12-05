import * as v from 'valibot';

import {CATALOG_ADDRESSES} from '#/catalogAddresses.ts';
import astronomy from '#/data/constants/astronomy.json';
import math from '#/data/constants/math.json';
import physics from '#/data/constants/physics.json';
import {formatUnit} from '#/formatting.ts';
import {ConstantsSetSchema} from '#/schemas/constants.ts';
import type {ConstantDefinition, ConstantMatch, ConstantsSet} from '#/types/constants.ts';

/*
 * Constants.
 */

export const CONSTANTS_SETS: readonly ConstantsSet[] = Object.freeze([
  readBundledSet(CATALOG_ADDRESSES.math, math),
  readBundledSet(CATALOG_ADDRESSES.physics, physics),
  readBundledSet(CATALOG_ADDRESSES.astronomy, astronomy)
]);

/*
 * Helpers.
 */

export function readConstantsSet(workspace: string, name: string): ConstantsSet | undefined {
  for (const set of CONSTANTS_SETS) {
    if (set.workspace === workspace && set.name === name) {
      return set;
    }
  }
  return undefined;
}

export function searchConstants(query: string): readonly ConstantMatch[] {
  const needle = query.trim().toLowerCase();
  return CONSTANTS_SETS.flatMap(set => {
    const constants = set.constants.filter(constant => checkIsConstantMatch(constant, needle));
    if (constants.length > 0 || `${set.title}\n${set.summary}`.toLowerCase().includes(needle)) {
      return [{set, constants}];
    }
    return [];
  });
}

function checkIsConstantMatch(constant: ConstantDefinition, needle: string): boolean {
  return [
    constant.name,
    constant.name.replaceAll('_', ' '),
    constant.unit,
    formatUnit(constant.unit),
    constant.description
  ]
    .join('\n')
    .toLowerCase()
    .includes(needle);
}

/** Owns parsed records so callers cannot alter shared published values. */
function readBundledSet(
  {workspace, name}: Readonly<Pick<ConstantsSet, 'workspace' | 'name'>>,
  data: typeof math | typeof physics | typeof astronomy
): ConstantsSet {
  const parsed = v.safeParse(ConstantsSetSchema, {...data, workspace, name});
  if (!parsed.success) {
    throw new Error(`Invalid bundled ${workspace}/${name}: ${v.summarize(parsed.issues)}`);
  }
  const set = parsed.output;
  for (const constant of set.constants) {
    Object.freeze(constant.status);
    Object.freeze(constant.provenance);
    Object.freeze(constant);
  }
  for (const source of set.sources) {
    Object.freeze(source.authors);
    Object.freeze(source);
  }
  Object.freeze(set.constants);
  Object.freeze(set.sources);
  return Object.freeze(set);
}
