/*
 * Constants.
 */

const NODE_SPECIFIER_PATTERN = /^typerion:(?:[a-z][a-z0-9-]*|@[a-z][a-z0-9-]*)\/[a-z][a-z0-9-]*$/;

/**
 * Reserved workspace names identify built-in modules or the separate personal-notebook namespace.
 */
export const RESERVED_WORKSPACES: ReadonlySet<string> = new Set([
  'handle',
  'signal',
  'input',
  'text',
  'sql',
  'value',
  'view',
  'react'
]);

const PREFIX = 'typerion';
const HANDLE = 'handle';

/*
 * Helpers.
 */

/** A notebook or constants set, distinct from built-in modules and private dependency-cell paths. */
export function checkIsNodeSpecifier(specifier: string): boolean {
  return NODE_SPECIFIER_PATTERN.test(specifier);
}

/**
 * Spells a notebook address as a dotted native module path, replacing hyphens with underscores.
 * @throws For anything but a notebook's address.
 */
export function computeNativeNotebookPath(specifier: string): string {
  const match = /^typerion:(@?)([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)$/.exec(specifier);
  if (match === null) {
    throw new Error(`${specifier} isn't a notebook's address.`);
  }
  const [, at, owner = '', name = ''] = match;
  const parts = at === '@' ? [HANDLE, owner, name] : [owner, name];
  return [PREFIX, ...parts.map(part => part.replaceAll('-', '_'))].join('.');
}

/** The address a native path names, or `undefined` for a path that names no notebook. */
export function readNativeNotebookSpecifier(path: string): string | undefined {
  const [prefix, ...parts] = path.split('.').map(part => part.replaceAll('_', '-'));
  if (prefix !== PREFIX) {
    return undefined;
  }
  const [first, second, third] = parts;
  const specifier = readSpecifierOf(parts.length, first, second, third);
  return specifier !== undefined && checkIsNodeSpecifier(specifier) ? specifier : undefined;
}

function readSpecifierOf(
  count: number,
  first: string | undefined,
  second: string | undefined,
  third: string | undefined
): string | undefined {
  if (count === 3 && first === HANDLE) {
    return `typerion:@${second}/${third}`;
  }
  if (count === 2 && first !== undefined && !RESERVED_WORKSPACES.has(first)) {
    return `typerion:${first}/${second}`;
  }
  return undefined;
}
