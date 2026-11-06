import type {Cell, Lock, LockTables} from '@typerionlabs/format';
import {listTypeScriptImports} from '@typerionlabs/format/cells';

import {checkIsPackageSpecifier, parsePackageSpecifier} from '#/typeAcquisition.ts';
import type {ResolvedPackage, TypeAcquisition} from '#/typeAcquisition.ts';
import type {CompileProblem, PackageFailure, SourceProblem, TypeScriptDiagnostic} from '#/types/compile.ts';

/*
 * Constants.
 */

/** Diagnostics whose quoted module name is a package to fetch. */
const MISSING_MODULE_CODES: ReadonlySet<number> = new Set([
  // Cannot find module 'x' or its corresponding type declarations.
  2307,
  // This JSX tag requires the module path 'react/jsx-runtime' to exist.
  2875
]);

const MISSING_MODULE_PROBLEM_CODES: ReadonlySet<string> = new Set(
  [...MISSING_MODULE_CODES].map(code => `ts${code}`)
);

const QUOTES = ["'", '"'] as const;

/**
 * The npm packages the notebook's TypeScript cells write an import of, type-only ones included, since
 * their types are fetched however a cell uses them. A cell the module lexer can't read, such as one with
 * JSX, names its packages through its emitted JavaScript and the compiler's diagnostics instead.
 */
export function listWrittenPackages(cells: readonly Cell[]): readonly string[] {
  const specifiers = cells.flatMap(cell =>
    cell.language === 'ts' ? (listTypeScriptImports(cell.source) ?? []).map(entry => entry.specifier) : []
  );
  return [...new Set(specifiers.filter(checkIsPackageSpecifier))];
}

/*
 * Helpers.
 */

export function listMissingPackages(diagnostics: readonly TypeScriptDiagnostic[]): readonly string[] {
  const specifiers = diagnostics.flatMap(diagnostic => {
    const specifier = MISSING_MODULE_CODES.has(diagnostic.code) ? readQuotedName(diagnostic.text) : undefined;
    return specifier !== undefined && checkIsPackageSpecifier(specifier) ? [specifier] : [];
  });
  return [...new Set(specifiers)];
}

export function readLockedVersions(lock: Lock): ReadonlyMap<string, string> {
  return new Map(Object.entries(lock.packages.npm ?? {}).map(([name, entry]) => [name, entry.version]));
}

/**
 * A "Cannot find module" for a package that failed to resolve, in the words of why it failed, where the
 * author looks.
 */
export function relabelPackageFailures(
  problems: readonly CompileProblem[],
  acquisition: TypeAcquisition
): readonly CompileProblem[] {
  const failures = acquisition.getFailures();
  const unreachable = acquisition.getUnreachable();
  return problems.map(problem => {
    const specifier = MISSING_MODULE_PROBLEM_CODES.has(problem.code)
      ? readQuotedName(problem.message)
      : undefined;
    const reason = specifier === undefined ? undefined : failures.get(specifier);
    if (specifier === undefined || reason === undefined) {
      return problem;
    }
    const code = unreachable.has(specifier) ? 'package-unreachable' : 'package-missing';
    return {...problem, code, message: reason};
  });
}

/**
 * A warning at each import of a package whose types are missing or cut short. The import still runs.
 */
export function computePackageWarnings(
  cells: readonly Cell[],
  specifiers: readonly string[],
  acquisition: TypeAcquisition
): readonly SourceProblem[] {
  const packages = acquisition.getPackages();
  const messages = specifiers.flatMap(specifier => {
    const resolved = packages.get(specifier);
    const warning = resolved === undefined ? undefined : describeTypesWarning(resolved);
    return warning === undefined ? [] : [{specifier, ...warning}];
  });
  return cells.flatMap(cell => {
    if (cell.language !== 'ts') {
      return [];
    }
    return messages.flatMap(({specifier, code, message}) =>
      findSpecifierOffsets(cell.source, specifier).map((from): SourceProblem => ({
        cell: cell.name,
        span: {from, to: from + specifier.length + 2},
        severity: 'warning',
        code,
        message
      }))
    );
  });
}

export function listPackageFailures(
  specifiers: readonly string[],
  acquisition: TypeAcquisition
): readonly PackageFailure[] {
  const failures = acquisition.getFailures();
  return specifiers.flatMap((specifier): readonly PackageFailure[] => {
    const reason = failures.get(specifier);
    return reason === undefined
      ? []
      : [{ecosystem: 'npm', name: parsePackageSpecifier(specifier).name, reason}];
  });
}

export function computeModuleUrls(
  specifiers: readonly string[],
  acquisition: TypeAcquisition
): ReadonlyMap<string, string> {
  const packages = acquisition.getPackages();
  return new Map(
    specifiers.flatMap(specifier => {
      const resolved = packages.get(specifier);
      return resolved === undefined ? [] : [[specifier, resolved.moduleUrl] as const];
    })
  );
}

/**
 * The version of each package this notebook resolved that its lock doesn't pin yet. A version a
 * specifier names, as an imported notebook's module does, is that notebook's, not this one's.
 */
export function computeLockAdditions(
  lock: Lock,
  specifiers: readonly string[],
  acquisition: TypeAcquisition
): LockTables {
  const locked = lock.packages.npm ?? {};
  const versions = acquisition.getVersions();
  const packages = acquisition.getPackages();
  const additions = specifiers.flatMap(specifier => {
    const {name, version: written} = parsePackageSpecifier(specifier);
    const version = versions.get(name);
    if (
      !packages.has(specifier) ||
      written !== undefined ||
      version === undefined ||
      Object.hasOwn(locked, name)
    ) {
      return [];
    }
    return [[name, {version, sha256: undefined}] as const];
  });
  return additions.length === 0 ? {} : {npm: Object.fromEntries(additions)};
}

function describeTypesWarning(
  resolved: ResolvedPackage
): {readonly code: string; readonly message: string} | undefined {
  const {specifier, typesPath, isTypesTruncated} = resolved;
  if (typesPath === undefined && isTypesTruncated) {
    return {
      code: 'package-types-truncated',
      message: `The type declarations for '${specifier}' are larger than Typerion reads for one package, so its values are typed \`any\`. It runs, but the checker can't catch mistakes in how this cell uses it.`
    };
  }
  if (typesPath === undefined) {
    return {
      code: 'package-untyped',
      message: `'${specifier}' has no type declarations, on esm.sh or in a types package, so its values are typed \`any\`. It runs, but the checker can't catch mistakes in how this cell uses it.`
    };
  }
  if (isTypesTruncated) {
    return {
      code: 'package-types-truncated',
      message: `The type declarations for '${specifier}' are larger than Typerion reads for one package, so some went unread. Some of its types may be missing or \`any\`.`
    };
  }
  return undefined;
}

function readQuotedName(text: string): string | undefined {
  return /'([^']+)'/.exec(text)?.[1];
}

function findSpecifierOffsets(source: string, specifier: string): readonly number[] {
  return QUOTES.flatMap(quote => {
    const needle = `${quote}${specifier}${quote}`;
    const offsets: number[] = [];
    for (let at = source.indexOf(needle); at !== -1; at = source.indexOf(needle, at + 1)) {
      offsets.push(at);
    }
    return offsets;
  });
}
