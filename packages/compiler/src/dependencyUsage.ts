import type {Notebook} from '@typerionlabs/format';
import {checkIsNodeSpecifier, listRPackages} from '@typerionlabs/format/cells';
import type {PythonPackageEnvironment} from '@typerionlabs/python';
import {listPythonImports} from '@typerionlabs/python/imports';
import {normalizePythonPackageName} from '@typerionlabs/python/names';

import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import {readLuaPackageImports} from '#/luaChecker/luaPackages.ts';
import type {LuaPackageCheck} from '#/luaChecker/luaPackages.ts';
import {listPackageSpecifiers} from '#/npmPackages.ts';
import {checkIsPythonBuiltinModule} from '#/pythonChecker/pythonPackages.ts';
import {checkIsPackageSpecifier, parsePackageSpecifier} from '#/typeAcquisition.ts';
import type {BuildResult} from '#/types/compile.ts';
import type {
  AcquiredNotebookDependency,
  NotebookImportAcquisition,
  NotebookSourceImport
} from '#/types/notebookImports.ts';
import type {PythonPackageCheck} from '#/types/python.ts';

/*
 * Types.
 */

type DependencyUsage = NonNullable<BuildResult['dependencies']>;
type PackageUse = DependencyUsage['packages'][number];

/*
 * Constants.
 */

const EMPTY_PYTHON_ENVIRONMENT: PythonPackageEnvironment = {wheels: [], pyodide: [], modules: []};

/*
 * Helpers.
 */

/** Package ownership comes from the checked environment, never an editor's source scan. */
export async function computeDependencyUsage(
  notebook: Notebook,
  imports: readonly NotebookSourceImport[],
  python: PythonPackageCheck,
  acquired: NotebookImportAcquisition,
  lua?: LuaPackageCheck
): Promise<NonNullable<BuildResult['dependencies']>> {
  const npm: PackageUse[] = imports.flatMap(entry =>
    listPackageSpecifiers([entry.specifier]).map(specifier => ({
      source: 'npm',
      name: parsePackageSpecifier(specifier).name,
      cellNames: [entry.cell],
      at: computeImportLocation(entry)
    }))
  );
  const native = notebook.cells.flatMap((cell): readonly PackageUse[] => {
    const resolver = CHECKING_LANGUAGES[cell.language].packageResolver;
    switch (resolver) {
      case 'cran':
        return listRPackages(cell.source).map(name => ({source: 'cran', name, cellNames: [cell.name]}));
      case 'pypi':
        return listPythonImports(cell.source).flatMap(({module, from, to}): readonly PackageUse[] => {
          if (checkIsPythonBuiltinModule(module)) {
            return [];
          }
          return [
            {
              ...computePythonPackageUse(module, cell.name, python),
              at: {cell: cell.name, source: cell.source, span: {from, to}}
            }
          ];
        });
      case 'luarocks':
      case 'npm':
      case undefined:
        return [];
      default: {
        const unhandled: never = resolver;
        throw new Error(`Unknown package resolver: ${String(unhandled)}.`);
      }
    }
  });
  const brought = acquired.nodes.flatMap(({notebook: dependency, specifier}) =>
    (['npm', 'pypi', 'cran', 'luarocks'] as const).flatMap(source =>
      Object.entries(dependency.lock.packages[source] ?? {}).map(([name, pin]): PackageUse => ({
        source,
        name,
        cellNames: [],
        version: pin.version,
        from: specifier
      }))
    )
  );
  const nodes = [
    ...new Set([
      ...imports.filter(entry => checkIsNodeSpecifier(entry.specifier)).map(entry => entry.specifier),
      ...Object.keys(notebook.lock.imports ?? {})
    ])
  ].map(specifier => ({
    specifier,
    cellNames: [...new Set(imports.filter(entry => entry.specifier === specifier).map(entry => entry.cell))],
    kind: readNodeKind(acquired.imports.get(specifier)),
    title: readNodeTitle(acquired.imports.get(specifier)),
    failure: acquired.failures.get(specifier)?.message
  }));
  const luaUses: PackageUse[] = (await readLuaPackageImports(notebook)).map(
    ({module, cell, source, from, to}) => {
      const provider = lua?.resolution?.environment.find(pin => Object.hasOwn(pin.lua.modules, module));
      return {
        source: 'luarocks',
        name: provider?.name ?? module,
        cellNames: [cell],
        at: {cell, source, span: {from, to}}
      };
    }
  );
  return {packages: [...npm, ...native, ...luaUses, ...brought], nodes, pythonUsers: python.packageUsers};
}

/** Pins stay authored even after all their importers have gone. */
export function computeUnimportedPins(
  notebook: Notebook,
  usage: NonNullable<BuildResult['dependencies']>,
  python: PythonPackageCheck,
  lua?: LuaPackageCheck
): NonNullable<BuildResult['unimportedPins']> {
  const unused = (source: 'npm' | 'cran' | 'luarocks'): readonly string[] => {
    if (
      source === 'luarocks' &&
      usage.packages.some(
        entry =>
          entry.source === 'luarocks' &&
          entry.from === undefined &&
          !Object.hasOwn(notebook.lock.packages.luarocks ?? {}, entry.name) &&
          Object.hasOwn(notebook.lock.resolved.luarocks ?? {}, entry.name)
      )
    ) {
      return [];
    }
    const used = new Set(
      usage.packages
        .filter(entry => entry.source === source && entry.from === undefined)
        .map(entry => entry.name)
    );
    return Object.keys(notebook.lock.packages[source] ?? {}).filter(name => !used.has(name));
  };
  const pins = {npm: unused('npm'), cran: unused('cran')};
  const hasLua =
    (lua?.failures.length ?? 0) === 0 &&
    (notebook.cells.some(cell => CHECKING_LANGUAGES[cell.language].packageResolver === 'luarocks') ||
      Object.keys(notebook.lock.packages.luarocks ?? {}).length > 0);
  if (python.unimportedRoots === undefined) {
    if (hasLua) {
      return {...pins, luarocks: unused('luarocks')};
    }
    return pins;
  }
  if (hasLua) {
    return {...pins, pypi: python.unimportedRoots, luarocks: unused('luarocks')};
  }
  return {...pins, pypi: python.unimportedRoots};
}

function computeImportLocation(entry: NotebookSourceImport): PackageUse['at'] {
  if (entry.span === undefined || !checkIsPackageSpecifier(entry.specifier)) {
    return undefined;
  }
  return {cell: entry.cell, source: entry.source, span: entry.span};
}

function readNodeKind(
  dependency: AcquiredNotebookDependency | undefined
): DependencyUsage['nodes'][number]['kind'] {
  if (dependency === undefined) {
    return undefined;
  }
  return dependency.kind === 'module' ? 'constants' : 'notebook';
}

function readNodeTitle(dependency: AcquiredNotebookDependency | undefined): string | undefined {
  if (dependency?.kind !== 'notebook' || dependency.node.notebook.title === '') {
    return undefined;
  }
  return dependency.node.notebook.title;
}

function computePythonPackageUse(module: string, cellName: string, python: PythonPackageCheck): PackageUse {
  const environment = python.environment ?? EMPTY_PYTHON_ENVIRONMENT;
  const included = (python.included ?? []).find(entry =>
    entry.imports.some(name => name.split('.')[0] === module)
  );
  const provider = environment.modules.find(entry => entry.module === module)?.packageName;
  const name = provider ?? included?.name ?? normalizePythonPackageName(module);
  const builtin = environment.pyodide.find(entry => entry.name === name) ?? included;
  if (builtin !== undefined) {
    return {source: 'python', name, cellNames: [cellName], version: builtin.version};
  }
  return {source: 'pypi', name, cellNames: [cellName]};
}
