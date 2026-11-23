import {parser} from '@lezer/python';

import {escapeRegExp} from '#/regExp.ts';

/*
 * Constants.
 */

/** How Python and R write a name they share: a `def` or `class`, an assignment, or R's `<-`. */
const SHARE_DEFINITIONS: readonly ((name: string) => RegExp)[] = [
  name => new RegExp(String.raw`^(?:def|class)\s+(${name})\b`, 'dm'),
  name => new RegExp(String.raw`^(${name})\s*(?::[^=\n]*)?=(?!=)`, 'dm'),
  name => new RegExp(String.raw`^(${name})\s*<-`, 'dm')
];

/*
 * Helpers.
 */

/**
 * Where a Python or R cell's `source` writes `name` at its top level, the first time it does, or
 * `undefined` when its text names none, as a name an R cell shares through a list may.
 */
export function findShareDefinition(
  source: string,
  name: string
): {readonly from: number; readonly to: number} | undefined {
  const definitions: {readonly from: number; readonly to: number}[] = [];
  parser.parse(source).iterate({
    enter(node) {
      if (node.name !== 'AssignStatement' || node.node.parent?.name === 'Body') {
        return;
      }
      const target = node.node.firstChild;
      if (target?.name === 'VariableName' && source.slice(target.from, target.to) === name) {
        definitions.push({from: target.from, to: target.to});
      }
    }
  });
  if (definitions[0] !== undefined) {
    return definitions[0];
  }
  // An R name may hold a `.`, which a pattern would read as any character.
  const escaped = escapeRegExp(name);
  const match = SHARE_DEFINITIONS.map(computePattern => computePattern(escaped).exec(source)).find(
    found => found !== null
  );
  if (match?.indices?.[1] === undefined) {
    return undefined;
  }
  const [from, to] = match.indices[1];
  return {from, to};
}
