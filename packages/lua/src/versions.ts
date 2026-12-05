/*
 * Types.
 */

type Version = {parts: number[]; revision: number | undefined};

/*
 * Constants.
 */

const DELTAS: Readonly<Record<string, number>> = {
  dev: 120000000,
  scm: 110000000,
  cvs: 100000000,
  rc: -1000,
  pre: -10000,
  beta: -100000,
  alpha: -1000000
};

export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (const index of Array.from({length: Math.max(left.parts.length, right.parts.length)}, (_, i) => i)) {
    const difference = (left.parts[index] ?? 0) - (right.parts[index] ?? 0);
    if (difference !== 0) {
      return Math.sign(difference);
    }
  }
  if (left.revision !== undefined && right.revision !== undefined) {
    return Math.sign(left.revision - right.revision);
  }
  return 0;
}

export function matchesVersion(version: string, constraint: string): boolean {
  const match = /^(==|~=|>=|<=|~>|>|<|=)?\s*(\S+)$/.exec(constraint.trim());
  if (!match) {
    throw new Error(`Invalid LuaRocks version constraint: ${constraint}`);
  }
  const operator = match[1] ?? '==';
  const target = match[2]!;
  const comparison = compareVersions(version, target);
  switch (operator) {
    case '=':
    case '==': {
      const a = parseVersion(version);
      const b = parseVersion(target);
      return comparison === 0 && a.parts.length === b.parts.length;
    }
    case '~=':
      return !matchesVersion(version, `== ${target}`);
    case '>':
      return comparison > 0;
    case '<':
      return comparison < 0;
    case '>=':
      return comparison >= 0;
    case '<=':
      return comparison <= 0;
    case '~>': {
      const a = parseVersion(version);
      const b = parseVersion(target);
      return (
        b.parts.every((part, index) => (a.parts[index] ?? 0) === part) &&
        (b.revision === undefined || a.revision === b.revision)
      );
    }
    default:
      throw new Error(`Unsupported LuaRocks constraint: ${constraint}`);
  }
}

/*
 * Helpers.
 */

function parseVersion(input: string): Version {
  const trimmed = input.trim();
  const revision = trimmed.match(/^(.*)-(\d+)$/);
  const state = {rest: revision?.[1] ?? trimmed, index: 0};
  const parts: number[] = [];
  while (state.rest.length > 0) {
    const match = /^(\d+|[a-zA-Z]+)[._-]*/.exec(state.rest);
    if (!match) {
      throw new Error(`Invalid LuaRocks version: ${input}`);
    }
    addVersionToken(parts, state, match[1]!);
    state.rest = state.rest.slice(match[0].length);
  }
  return {parts, revision: revision ? Number(revision[2]) : undefined};
}

function addVersionToken(parts: number[], state: {index: number}, token: string): void {
  if (!/^\d+$/.test(token)) {
    parts[state.index] = DELTAS[token] ?? token.charCodeAt(0) / 1000;
    return;
  }
  const previous = parts[state.index];
  parts[state.index] = (previous ?? 0) + Number(token) / (previous === undefined ? 1 : 100000);
  state.index++;
}
