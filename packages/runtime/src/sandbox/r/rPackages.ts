/*
 * The CRAN packages an R cell uses, and what a package needs, read from webR's build of CRAN: its index
 * for the version the repository serves now, and each archive's own `DESCRIPTION` for what that
 * version needs, since only the archive's bytes are checked against the notebook's lock.
 */

import {blankRStringsAndComments, readNativeNotebookSpecifier} from '@typerionlabs/format/cells';
import {CRAN_PACKAGE_NAME_PATTERN, CRAN_PACKAGE_VERSION_PATTERN} from '@typerionlabs/format/cran-packages';

/*
 * Types.
 */

/** The repository's index: the version it serves of each package, by name. */
export type PackageIndex = ReadonlyMap<string, string>;

/*
 * Constants.
 */

/** A package's name, as a part of a larger pattern. */
const NAME = CRAN_PACKAGE_NAME_PATTERN.source.slice(1, -1);

/**
 * `library(glue)` or `require("glue")`, with what follows its name, so a call that names its package
 * through a variable, with `character.only`, is told apart.
 */
const ATTACH_PATTERN = new RegExp(String.raw`\b(?:library|require)\(\s*(["']?)(${NAME})\1\s*([,)])`, 'g');

/** `requireNamespace("glue")`, which takes its package's name as text, so a bare name is a variable. */
const NAMESPACE_CALL_PATTERN = new RegExp(String.raw`\brequireNamespace\(\s*(["'])(${NAME})\1`, 'g');

/** `glue::glue` or `glue:::inner`, but not a name read from a list, as `x$y::z`. */
const NAMESPACE_READ_PATTERN = new RegExp(String.raw`(?<![\w.$@])(${NAME}):::?`, 'g');

/** The call a string names its package in, which the string ends. */
const PACKAGE_ARGUMENT_PATTERN = /\b(?:library|require|requireNamespace)\(\s*$/;

const CHARACTER_ONLY_PATTERN = /\bcharacter\.only\b/;

/** The packages that come with R itself, which nothing installs or pins. They change only with R. */
const BUILT_IN_PACKAGES: ReadonlySet<string> = new Set([
  'R',
  'base',
  'compiler',
  'datasets',
  'grDevices',
  'graphics',
  'grid',
  'methods',
  'parallel',
  'splines',
  'stats',
  'stats4',
  'tcltk',
  'tools',
  'utils',
  'typerion',
  'webr'
]);

/** The fields of a `DESCRIPTION` whose packages a package needs to load. */
const NEEDS_FIELDS = ['Depends', 'Imports'] as const;

/** A package's name in a field such as `Imports: rlang (>= 1.0), methods`. */
const NEEDED_NAME_PATTERN = new RegExp(String.raw`^\s*(${NAME})`);

/*
 * Helpers.
 */

/**
 * The CRAN packages an R cell uses, each once: none of R's own, no cell, which reads as `cell.x::`, and
 * no notebook it imports, which reads as `typerion.lab.fits::`.
 * Only code counts, and the string a `library()` or `require()` names its package by.
 */
export function listRPackages(source: string): readonly string[] {
  const code = blankRStringsAndComments(source, before => PACKAGE_ARGUMENT_PATTERN.test(before));
  const attached = [...code.matchAll(ATTACH_PATTERN)].flatMap(match => {
    const isByVariable = match[3] === ',' && CHARACTER_ONLY_PATTERN.test(readCallRest(code, match));
    return isByVariable ? [] : [match[2]];
  });
  const named = [...code.matchAll(NAMESPACE_CALL_PATTERN)].map(match => match[2]);
  const read = [...code.matchAll(NAMESPACE_READ_PATTERN)].map(match => match[1]);
  const names = [...attached, ...named, ...read].flatMap(name =>
    name === undefined || checkIsNotPackage(name) ? [] : [name]
  );
  return [...new Set(names)];
}

/** The repository's index, `PACKAGES`, as the version it serves of each package. */
export function readPackageIndex(text: string): PackageIndex {
  const entries = text.split(/\n\s*\n/).flatMap(block => {
    const fields = readFields(block);
    const name = fields.get('Package');
    const version = fields.get('Version');
    // Both go into archive URLs, so an entry whose name or version isn't R's own shape is left out.
    const isValid =
      name !== undefined &&
      version !== undefined &&
      CRAN_PACKAGE_NAME_PATTERN.test(name) &&
      CRAN_PACKAGE_VERSION_PATTERN.test(version);
    return isValid ? [[name, version] as const] : [];
  });
  return new Map(entries);
}

/** A package's own `DESCRIPTION`: its name and version, and the packages it needs to load. */
export function readDescription(text: string): {
  readonly name: string | undefined;
  readonly version: string | undefined;
  readonly needs: readonly string[];
} {
  const fields = readFields(text);
  const needs = NEEDS_FIELDS.flatMap(field => (fields.get(field) ?? '').split(','))
    .flatMap(item => NEEDED_NAME_PATTERN.exec(item)?.[1] ?? [])
    .filter(needed => !BUILT_IN_PACKAGES.has(needed));
  return {name: fields.get('Package'), version: fields.get('Version'), needs: [...new Set(needs)]};
}

/**
 * The names webR's build of CRAN may keep a version's archive under. R reads `0.23-1` as `0.23.1`,
 * while the repository names the file as the package wrote its version, so a version with dots may be
 * a file whose last dot is a dash.
 */
export function listArchiveNames(name: string, version: string): readonly string[] {
  const dashed = version.replace(/\.(\d+)$/, '-$1');
  return [...new Set([version, dashed])].map(candidate => `${name}_${candidate}.tgz`);
}

/** The rest of a call's arguments after a match, up to its closing parenthesis. */
function readCallRest(code: string, match: RegExpExecArray | RegExpMatchArray): string {
  const end = (match.index ?? 0) + match[0].length;
  const closing = code.indexOf(')', end);
  return code.slice(end, closing === -1 ? undefined : closing);
}

/** A DCF block's fields, any name such as `Authors@R`, with each continuation line joined to its field. */
function readFields(block: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  const current: {name: string | undefined} = {name: undefined};
  for (const line of block.split('\n')) {
    const field = /^([^\s:]+):\s*(.*)$/.exec(line);
    if (field?.[1] !== undefined) {
      current.name = field[1];
      fields.set(field[1], field[2] ?? '');
    } else if (current.name !== undefined && /^\s/.test(line)) {
      fields.set(current.name, `${fields.get(current.name) ?? ''} ${line.trim()}`);
    }
  }
  return fields;
}

function checkIsNotPackage(name: string): boolean {
  return (
    BUILT_IN_PACKAGES.has(name) || name.startsWith('cell.') || readNativeNotebookSpecifier(name) !== undefined
  );
}
