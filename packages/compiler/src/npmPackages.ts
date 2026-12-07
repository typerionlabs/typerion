import {describePackageFailure} from '@typerionlabs/format';
import type {Cell, Lock, LockTables} from '@typerionlabs/format';

import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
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
  2875,
  // Cannot find module or type declarations for a side-effect import.
  2882
]);

const MISSING_MODULE_PROBLEM_CODES: ReadonlySet<string> = new Set(
  [...MISSING_MODULE_CODES].map(code => `ts${code}`)
);

/** TypeScript also reports a Node import as a missing Node environment instead of a missing module. */
const NODE_TYPE_PROBLEM_CODE = 'ts2591';

const QUOTES = ["'", '"'] as const;

/** The npm imports a module needs, including the packages a built-in module implies. */
export function listPackageSpecifiers(specifiers: readonly string[]): readonly string[] {
  const packages = new Set<string>();
  for (const specifier of specifiers) {
    if (specifier === 'typerion:react') {
      packages.add('react');
      packages.add('react-dom/client');
    } else if (checkIsPackageSpecifier(specifier)) {
      packages.add(specifier);
    }
  }
  return [...packages];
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
    const specifier =
      MISSING_MODULE_PROBLEM_CODES.has(problem.code) || problem.code === NODE_TYPE_PROBLEM_CODE
        ? readQuotedName(problem.message)
        : undefined;
    const guidance = specifier === undefined ? undefined : describeUnsupportedImport(specifier);
    if (guidance !== undefined) {
      return {...problem, code: 'unsupported-import', message: guidance};
    }
    const reason = specifier === undefined ? undefined : failures.get(specifier);
    if (specifier === undefined || reason === undefined) {
      return problem;
    }
    const code = unreachable.has(specifier) ? 'package-unreachable' : 'package-missing';
    return {...problem, code, message: describeAcquisitionFailure(specifier, reason, acquisition)};
  });
}

/** Positions unavailable-package failures and incomplete-type warnings at their imports. */
export function computePackageWarnings(
  cells: readonly Cell[],
  specifiers: readonly string[],
  acquisition: TypeAcquisition
): readonly SourceProblem[] {
  const packages = acquisition.getPackages();
  const unreachable = acquisition.getUnreachable();
  const messages = specifiers.flatMap(
    (
      specifier
    ): readonly ({
      readonly specifier: string;
    } & Pick<SourceProblem, 'code' | 'message' | 'severity'>)[] => {
      const resolved = packages.get(specifier);
      if (unreachable.has(specifier)) {
        const reason = resolved?.typesFailure ?? acquisition.getFailures().get(specifier)!;
        const severity = resolved === undefined ? 'error' : 'warning';
        return [
          {
            specifier,
            code: 'package-unreachable',
            message: describeAcquisitionFailure(specifier, reason, acquisition),
            severity
          }
        ];
      }
      const warning = resolved === undefined ? undefined : describeTypesWarning(resolved);
      return warning === undefined ? [] : [{specifier, ...warning, severity: 'warning' as const}];
    }
  );
  return cells.flatMap(cell => {
    if (CHECKING_LANGUAGES[cell.language].packageResolver !== 'npm') {
      return [];
    }
    return messages.flatMap(({specifier, code, message, severity}) =>
      findSpecifierOffsets(cell.source, specifier).map((from): SourceProblem => ({
        cell: cell.name,
        span: {from, to: from + specifier.length + 2},
        severity,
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
      : [
          {
            ecosystem: 'npm',
            name: parsePackageSpecifier(specifier).name,
            reason: describeAcquisitionFailure(specifier, reason, acquisition),
            code: acquisition.getUnreachable().has(specifier) ? 'package-unreachable' : 'package-missing'
          }
        ];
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

function describeAcquisitionFailure(specifier: string, reason: string, acquisition: TypeAcquisition): string {
  const {name, version} = parsePackageSpecifier(specifier);
  return describePackageFailure({
    name,
    version: version ?? acquisition.getVersions().get(name),
    source: 'esm.sh',
    reason,
    recovery: acquisition.getUnreachable().has(specifier) ? 'run-cell' : 'change-pin'
  });
}

function describeTypesWarning(
  resolved: ResolvedPackage
): Pick<SourceProblem, 'code' | 'message'> | undefined {
  const {specifier, typesPath, isTypesTruncated} = resolved;
  if (typesPath === undefined && isTypesTruncated) {
    return {
      code: 'package-types-truncated',
      message: `The type declarations for \`${specifier}\` are too large to check. Its values have type \`any\`, so the checker can’t catch mistakes in how this cell uses them.`
    };
  }
  if (typesPath === undefined) {
    return {
      code: 'package-untyped',
      message: `\`${specifier}\` has no type declarations. Its values have type \`any\`, so the checker can’t catch mistakes in how this cell uses them.`
    };
  }
  if (isTypesTruncated) {
    return {
      code: 'package-types-truncated',
      message: `The type declarations for \`${specifier}\` are too large to check completely. Some of its types may be missing or \`any\`.`
    };
  }
  return undefined;
}

function describeUnsupportedImport(specifier: string): string | undefined {
  if (specifier.startsWith('npm:')) {
    return `Import the package by name: '${specifier.slice('npm:'.length)}', without 'npm:'.`;
  }
  if (specifier.startsWith('jsr:')) {
    return 'JSR imports are not supported. Import a browser-compatible npm package by name instead.';
  }
  if (specifier.startsWith('node:')) {
    return 'Node built-ins are not available in the browser. Import a browser-compatible npm package by name instead.';
  }
  if (/^https?:\/\//.test(specifier)) {
    return 'Import a browser-compatible npm package by name, not a URL.';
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
