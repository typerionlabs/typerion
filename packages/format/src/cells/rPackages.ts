import {blankRStringsAndComments} from '#/cells/cellImports.ts';
import {readNativeNotebookSpecifier} from '#/cells/nativeNotebookSpecifier.ts';
import {CRAN_PACKAGE_NAME_PATTERN} from '#/cranPackages.ts';

/*
 * Types.
 */

/** A place a cell names a package, at UTF-16 offsets in its source. */
export type RPackageUse = {readonly name: string; readonly from: number; readonly to: number};

/*
 * Constants.
 */

const NAME = CRAN_PACKAGE_NAME_PATTERN.source.slice(1, -1);

/**
 * `library(glue)` or `require("glue")`, with what follows its name, so a call that names its package
 * through a variable, with `character.only`, is told apart.
 */
const ATTACH_PATTERN = new RegExp(String.raw`\b(?:library|require)\(\s*(["']?)(${NAME})\1\s*([,)])`, 'dg');

/**
 * `requireNamespace("glue")` or `loadNamespace("glue")`, which take their package's name as text, so a
 * bare name is a variable.
 */
const NAMESPACE_CALL_PATTERN = new RegExp(
  String.raw`\b(?:requireNamespace|loadNamespace)\(\s*(["'])(${NAME})\1`,
  'dg'
);

/** `glue::glue` or `glue:::inner`, but not a name read from a list, as `x$y::z`. */
const NAMESPACE_READ_PATTERN = new RegExp(String.raw`(?<![\w.$@])(${NAME}):::?`, 'dg');

/** The call a string names its package in, which the string ends. */
const PACKAGE_ARGUMENT_PATTERN = /\b(?:library|require|requireNamespace|loadNamespace)\(\s*$/;

const CHARACTER_ONLY_PATTERN = /\bcharacter\.only\b/;

/**
 * Packages ggplot2 calls on only when a plot asks for them, which an author never names: a hex layer
 * counts with hexbin, and a 2D density estimates with MASS.
 */
const IMPLIED_PACKAGES: readonly {readonly pattern: RegExp; readonly name: string}[] = [
  {pattern: /(?<![\w.$@])(?:geom_hex|stat_bin_hex|stat_binhex)(?=\s*\()/dg, name: 'hexbin'},
  {pattern: /(?<![\w.$@])(?:geom|stat)_density_?2d(?:_filled)?(?=\s*\()/dg, name: 'MASS'}
];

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

/*
 * Helpers.
 */

/**
 * The CRAN packages an R cell uses, each once: none of R's own, no cell, which reads as `cell.x::`, and
 * no notebook it imports, which reads as `typerion.lab.fits::`.
 * Only code counts, and the string a `library()` or `require()` names its package by.
 */
export function listRPackages(source: string): readonly string[] {
  return [...new Set(listRPackageUses(source).map(use => use.name))];
}

/**
 * Each place an R cell names a CRAN package, by the rules `listRPackages` reads them with: attached
 * first, then each named as text, then each read from, then each a ggplot2 layer calls on, placed at
 * that layer.
 */
export function listRPackageUses(source: string): readonly RPackageUse[] {
  const code = blankRStringsAndComments(source, before => PACKAGE_ARGUMENT_PATTERN.test(before));
  const attached = [...code.matchAll(ATTACH_PATTERN)].flatMap(match => {
    // A name in quotes is the package itself, with `character.only` or without.
    const isByVariable =
      match[1] === '' && match[3] === ',' && CHARACTER_ONLY_PATTERN.test(readCallRest(code, match));
    return isByVariable ? [] : [readUse(match, 2)];
  });
  const named = [...code.matchAll(NAMESPACE_CALL_PATTERN)].map(match => readUse(match, 2));
  const read = [...code.matchAll(NAMESPACE_READ_PATTERN)].map(match => readUse(match, 1));
  const implied = IMPLIED_PACKAGES.flatMap(({pattern, name}) =>
    [...code.matchAll(pattern)].map(match => readImpliedUse(match, name))
  );
  return [...attached, ...named, ...read, ...implied].flatMap(use =>
    use === undefined || !checkIsRPackage(use.name) ? [] : [use]
  );
}

/** Packages supplied by R and its interpreter bridge never need a CRAN archive. */
export function checkIsRProvidedPackage(name: string): boolean {
  return BUILT_IN_PACKAGES.has(name);
}

/** Whether a name denotes a third-party R package rather than R itself, a cell or a notebook. */
function checkIsRPackage(name: string): boolean {
  return (
    !checkIsRProvidedPackage(name) &&
    !name.startsWith('cell.') &&
    readNativeNotebookSpecifier(name) === undefined
  );
}

/** A match's package name in `group`, with where it sits. */
function readUse(match: RegExpExecArray, group: number): RPackageUse | undefined {
  const name = match[group];
  const span = match.indices?.[group];
  return name === undefined || span === undefined ? undefined : {name, from: span[0], to: span[1]};
}

/** A layer's call, as a use of the package it calls on. */
function readImpliedUse(match: RegExpExecArray, name: string): RPackageUse | undefined {
  const span = match.indices?.[0];
  return span === undefined ? undefined : {name, from: span[0], to: span[1]};
}

/** The rest of a call's arguments after a match, up to its closing parenthesis. */
function readCallRest(code: string, match: RegExpExecArray | RegExpMatchArray): string {
  const end = (match.index ?? 0) + match[0].length;
  const closing = code.indexOf(')', end);
  return code.slice(end, closing === -1 ? undefined : closing);
}
