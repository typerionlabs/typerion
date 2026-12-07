import type {Notebook} from '@typerionlabs/format';
import {listLuaImports} from '@typerionlabs/format/cells';
import type {LuaPackagePolicy, LuaPackageResolution} from '@typerionlabs/lua';

import {readCompilers} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import type {PackageFailure, SourceProblem} from '#/types/compile.ts';
export type LuaPackageCheck = {
  readonly resolution: LuaPackageResolution | undefined;
  readonly failures: readonly PackageFailure[];
};

const LUA_BUILTINS: Readonly<Record<string, true>> = {
  _G: true,
  coroutine: true,
  debug: true,
  io: true,
  math: true,
  os: true,
  package: true,
  string: true,
  table: true,
  utf8: true
};

export async function readLuaPackageImports(notebook: Notebook) {
  return (
    await Promise.all(
      notebook.cells
        .filter(cell => cell.language === 'lua')
        .map(async cell => {
          return (await listLuaImports(cell.source))
            .filter(
              ({module}) =>
                !Object.hasOwn(LUA_BUILTINS, module) &&
                !module.startsWith('cell.') &&
                !module.startsWith('typerion.')
            )
            .map(entry => ({...entry, cell: cell.name, source: cell.source}));
        })
    )
  ).flat();
}

export async function readLuaAdmissionProblems(
  notebook: Notebook,
  check: LuaPackageCheck
): Promise<readonly SourceProblem[]> {
  if (check.failures.length > 0) {
    return [];
  }
  const providers = new Map<string, string[]>();
  for (const pin of check.resolution?.environment ?? []) {
    for (const module of Object.keys(pin.lua.modules)) {
      providers.set(module, [...(providers.get(module) ?? []), pin.name]);
    }
  }
  return (await readLuaPackageImports(notebook)).flatMap(({module, cell, from, to}) => {
    const names = providers.get(module) ?? [];
    if (names.length === 1) {
      return [];
    }
    const message =
      names.length === 0
        ? `No pinned LuaRocks package provides \`${module}\`. Pin its package before running.`
        : `Multiple LuaRocks packages provide \`${module}\`: ${names.join(', ')}.`;
    return [{cell, span: {from, to}, severity: 'error' as const, code: 'luarocks-provider', message}];
  });
}

export async function prepareLuaPackageCheck(
  tools: CompileTools,
  notebook: Notebook,
  policy: LuaPackagePolicy = 'resolve'
): Promise<LuaPackageCheck> {
  try {
    return {resolution: await readCompilers(tools).prepareLuaPackages(notebook, policy), failures: []};
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // Matched by name, since the LuaRocks resolver loads only for notebooks that need it.
    const isUnreachable = error instanceof Error && error.name === 'LuaRocksNetworkError';
    const names = Object.keys(notebook.lock.packages.luarocks ?? {});
    return {
      resolution: undefined,
      failures: (names.length === 0 ? ['LuaRocks'] : names).map(name => ({
        ecosystem: 'luarocks',
        name,
        reason,
        code: isUnreachable ? 'luarocks-network' : 'luarocks-package',
        isUnreachable
      }))
    };
  }
}
