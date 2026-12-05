import {checkIsNodeSpecifier} from '@typerionlabs/format/node-specifier';

/*
 * Constants.
 */

/** Reserved workspace names identify built-in modules or the separate personal-notebook namespace. */
export const RESERVED_WORKSPACES: Readonly<Record<string, true>> = {
  handle: true,
  signal: true,
  input: true,
  text: true,
  sql: true,
  value: true,
  view: true,
  react: true
};

const PREFIX = 'typerion';
const HANDLE = 'handle';

/*
 * Helpers.
 */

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
  if (count === 2 && first !== undefined && !Object.hasOwn(RESERVED_WORKSPACES, first)) {
    return `typerion:${first}/${second}`;
  }
  return undefined;
}
