import * as v from 'valibot';

import {extractArchive, sha256} from '#/archive.ts';
import {parseMetadata, table, type Metadata, type Table} from '#/metadata.ts';
import {download, validateName, validateVersion} from '#/mirror.ts';
import type {FetchFile} from '#/types.ts';

/*
 * Types.
 */

export type Rock = {
  name: string;
  version: string;
  sha256: string;
  files: Readonly<Record<string, string>>;
  modules: Readonly<Record<string, string>>;
  dependencies: readonly string[];
  sources: ReadonlyMap<string, string>;
};

type SourcePath = {readonly path: string; readonly parts: readonly string[]};

/*
 * Constants.
 */

const text = new TextDecoder('utf-8', {fatal: true});
const IGNORED_SOURCE_ROOTS = ['spec', '.luarocks', 'lua_modules', 'test.lua', 'tests.lua'];
const ROCKSPEC_SCHEMA = v.looseObject({
  package: v.string(),
  version: v.string(),
  dependencies: v.optional(v.record(v.string(), v.string())),
  build: v.optional(v.record(v.string(), v.unknown()))
});

export async function readRock(name: string, version: string, fetchFile: FetchFile): Promise<Rock> {
  validateName(name);
  validateVersion(version);
  const bytes = await download(`${name}-${version}.src.rock`, fetchFile);
  return inspectRock(name, version, bytes, await sha256(bytes));
}

export async function inspectRock(
  name: string,
  version: string,
  bytes: Uint8Array,
  archiveSha256: string
): Promise<Rock> {
  const files = extractArchive(bytes);
  const rockspec = files.get(`${name}-${version}.rockspec`);
  if (rockspec === undefined) {
    throw new Error(`LuaRocks ${name} ${version} has no root rockspec.`);
  }
  const spec = readRockSpec(name, version, rockspec);
  const build: Table = spec.build === undefined ? {} : table(spec.build, 'build');
  validateBuild(name, build);
  const paths = [...files.keys()].filter(path => !path.endsWith('.rockspec')).map(readSourcePath);
  const sourcePaths = selectSourcePaths(paths, readSourceDirectory(spec.source));
  const modules = findModules(build, sourcePaths);
  addInstalledModules(name, build, sourcePaths, modules);
  addInitAliases(modules);
  if (Object.keys(modules).length === 0) {
    throw new Error(`LuaRocks ${name} does not install any Lua modules.`);
  }
  const installed = [...new Set(Object.values(modules))].toSorted();
  const hashes = await Promise.all(
    installed.map(async path => [path, await sha256(files.get(path)!)] as const)
  );
  const sources = new Map(installed.map(path => [path, text.decode(files.get(path)!)] as const));
  return {
    name,
    version,
    sha256: archiveSha256,
    files: Object.fromEntries(hashes),
    modules,
    dependencies: staticList(spec.dependencies, 'dependencies'),
    sources
  };
}

/*
 * Helpers.
 */

function readRockSpec(name: string, version: string, rockspec: Uint8Array): Table {
  const spec = parseMetadata(text.decode(rockspec));
  const parsed = v.safeParse(ROCKSPEC_SCHEMA, spec);
  if (!parsed.success) {
    throw new Error(`LuaRocks ${name} ${version} has invalid metadata.`, {cause: parsed.issues});
  }
  if (typeof spec.package !== 'string' || spec.package.toLowerCase() !== name || spec.version !== version) {
    throw new Error(`LuaRocks ${name} ${version} has inconsistent rockspec identity.`);
  }
  if (spec.external_dependencies !== undefined || spec.build_dependencies !== undefined) {
    throw new Error(
      `LuaRocks ${name} requires external or build dependencies, which are not supported in the browser.`
    );
  }
  if (spec.supported_platforms !== undefined || spec.platforms !== undefined) {
    throw new Error(
      `LuaRocks ${name} has platform-specific requirements, which are not supported in the browser.`
    );
  }
  return spec;
}

function validateBuild(name: string, build: Table): void {
  if (
    (build.type !== undefined && build.type !== 'builtin') ||
    Object.keys(build).some(key => key !== 'type' && key !== 'modules' && key !== 'install')
  ) {
    throw new Error(`LuaRocks ${name} uses an unsupported build or platform-specific installer.`);
  }
}

function addInstalledModules(
  name: string,
  build: Table,
  files: readonly SourcePath[],
  modules: Record<string, string>
): void {
  if (build.install === undefined) {
    return;
  }
  const install = table(build.install, 'build install');
  if (Object.keys(install).some(key => key !== 'lua')) {
    throw new Error(`LuaRocks ${name} installs non-Lua files, which are not supported in the browser.`);
  }
  if (install.lua === undefined) {
    return;
  }
  for (const [key, value] of Object.entries(table(install.lua, 'Lua install'))) {
    if (typeof value !== 'string' || !value.endsWith('.lua')) {
      throw new Error(`LuaRocks ${name} installs a non-Lua file, which is not supported in the browser.`);
    }
    const moduleName = /^[1-9][0-9]*$/.test(key) ? value.split('/').at(-1)!.slice(0, -4) : key;
    modules[moduleName] = locate(files, value);
  }
}

function addInitAliases(modules: Record<string, string>): void {
  for (const [moduleName, path] of Object.entries(modules)) {
    if (moduleName.endsWith('.init')) {
      const alias = moduleName.slice(0, -5);
      if (alias && !Object.hasOwn(modules, alias)) {
        modules[alias] = path;
      }
    }
  }
}

function staticList(value: Metadata | undefined, label: string): string[] {
  if (value === undefined) {
    return [];
  }
  return Object.values(table(value, label)).map(entry => {
    if (typeof entry !== 'string') {
      throw new Error(`LuaRocks ${label} must contain strings.`);
    }
    return entry;
  });
}

function locate(files: readonly SourcePath[], path: string): string {
  if (path.startsWith('/') || path.includes('\\') || path.split('/').some(part => part === '..')) {
    throw new Error(`Unsafe LuaRocks module path: ${path}`);
  }
  const normalized = path.startsWith('./') ? path.slice(2) : path;
  const matches = files.filter(file => file.parts.join('/') === normalized);
  if (matches.length !== 1) {
    throw new Error(`LuaRocks module file ${path} is missing or ambiguous in its source rock.`);
  }
  return matches[0]!.path;
}

function findModules(build: Table, files: readonly SourcePath[]): Record<string, string> {
  if (build.modules !== undefined) {
    return explicitModules(build.modules, files);
  }
  const modules: Record<string, string> = Object.create(null) as Record<string, string>;
  const relative = sourceModulePaths(files);
  for (const entry of relative) {
    const base = entry.name.split('/')[0];
    if (base !== undefined && IGNORED_SOURCE_ROOTS.includes(base)) {
      continue;
    }
    if (entry.name.endsWith('.c') || entry.name.endsWith('.tl')) {
      throw new Error(`LuaRocks source ${entry.name} needs compiled code, which cannot run in the browser.`);
    }
    if (!entry.name.endsWith('.lua')) {
      continue;
    }
    const name = entry.name.slice(0, -4).replaceAll('/', '.');
    if (Object.hasOwn(modules, name)) {
      throw new Error(`Duplicate LuaRocks module ${name}.`);
    }
    modules[name] = entry.path;
  }
  return modules;
}

function sourceModulePaths(sourcePaths: readonly SourcePath[]): {path: string; name: string}[] {
  const roots = ['src', 'lua', 'lib'];
  const chosen = roots.find(root => sourcePaths.some(entry => entry.parts[0] === root));
  return sourcePaths
    .filter(entry => chosen === undefined || entry.parts[0] === chosen)
    .map(entry => ({
      path: entry.path,
      name: entry.parts.slice(chosen === undefined ? 0 : 1).join('/')
    }));
}

function defaultSourcePaths(paths: readonly SourcePath[]): readonly SourcePath[] {
  const first = paths[0]?.parts[0];
  if (
    first === undefined ||
    ['src', 'lua', 'lib'].includes(first) ||
    !paths.every(entry => entry.parts.length > 1 && entry.parts[0] === first)
  ) {
    return paths;
  }
  return paths.map(entry => ({path: entry.path, parts: entry.parts.slice(1)}));
}

function readSourcePath(path: string): SourcePath {
  const parts = path.split('/');
  const archive = parts.findIndex(part => /\.(?:tar\.gz|tgz|tar|zip)$/.test(part));
  return {path, parts: parts.slice(archive + 1)};
}

function readSourceDirectory(source: Metadata | undefined): string | undefined {
  const dir = source === undefined ? undefined : table(source, 'source').dir;
  if (dir === undefined) {
    return undefined;
  }
  if (typeof dir !== 'string') {
    throw new Error('LuaRocks source directory must be a string.');
  }
  if (dir === '.' || dir === './') {
    return '.';
  }
  const directory = dir.replace(/^\.\//, '').replace(/\/$/, '');
  validateSourceDirectory(directory);
  return directory;
}

function validateSourceDirectory(directory: string): void {
  if (
    directory === '' ||
    directory.startsWith('/') ||
    directory.includes('\\') ||
    directory.split('/').some(part => part === '..' || part === '.')
  ) {
    throw new Error(`Unsafe LuaRocks source directory: ${directory}`);
  }
}

function selectSourcePaths(
  paths: readonly SourcePath[],
  directory: string | undefined
): readonly SourcePath[] {
  if (directory === undefined) {
    return defaultSourcePaths(paths);
  }
  if (directory === '.') {
    return paths;
  }
  const prefix = `${directory}/`;
  const depth = directory.split('/').length;
  const selected = paths
    .filter(entry => entry.parts.join('/').startsWith(prefix))
    .map(entry => ({path: entry.path, parts: entry.parts.slice(depth)}));
  if (selected.length === 0) {
    throw new Error(`LuaRocks source directory ${directory} is missing in its source rock.`);
  }
  return selected;
}

function explicitModules(value: Metadata, files: readonly SourcePath[]): Record<string, string> {
  const modules: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [name, source] of Object.entries(table(value, 'build modules'))) {
    if (typeof source !== 'string' || !source.endsWith('.lua')) {
      throw new Error(
        `LuaRocks module ${name} needs compiled C code or an unsupported build, which cannot run in the browser.`
      );
    }
    const installedName =
      source.split('/').at(-1) === 'init.lua' && !name.endsWith('.init') ? `${name}.init` : name;
    modules[installedName] = locate(files, source);
  }
  return modules;
}
