/*
 * One Panda style runtime per app. Panda shares a design system's runtime with an app only one level
 * deep, so an app built on the editor, itself built on `ui`, generates a third copy of the code that
 * turns `css()` objects into class names, and every page loads all three. The copies differ only in
 * the condition names each knows, and an app's set holds every name its design systems define, so its
 * runtime names every class the others would.
 *
 * That runtime also ships smaller. Panda spells out every container name with every container size, a
 * set that grows as their product and that every page loads. The bundle keeps the two lists instead,
 * which answer each lookup exactly as the full set would.
 */

import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import type {Plugin} from 'vite-plus';

/*
 * Constants.
 */

/** A design system package's generated runtime file, and which one it is. */
const PACKAGE_RUNTIME_FILE =
  /\/packages\/(?:ui|editor)\/styled-system\/(css\/css\.js|css\/conditions\.js|helpers\.js)$/;

/** An import that could name a runtime file, which alone are worth resolving twice. */
const RUNTIME_IMPORT = /(?:helpers|css|conditions)(?:\.js)?$/;

/** The condition names a generated `conditions.js` knows, in its one set. */
const CONDITION_SET = /new Set\(\/\* @__PURE__ \*\/ "([^"]*)"/;

/** A generated `conditions.js`'s whole set expression, its names in the one group. */
const CONDITION_SET_EXPRESSION = /new Set\(\/\* @__PURE__ \*\/ "([^"]*)"\.split\(','\)\)/;

/** An app's generated `conditions.js`, which every package's runtime resolves to. */
const APP_CONDITIONS_FILE = /\/styled-system\/css\/conditions\.js$/;

/** A container query condition, such as `@/split` or `@article/split`: its container, then its size. */
const CONTAINER_CONDITION = /^(@[^/]*)\/(.+)$/;

/** Where a generated runtime file imports its helpers, the one line that differs between copies. */
const HELPERS_IMPORT = /^import \{[^}]*\} from '[^']*helpers';?$/m;

/**
 * Resolves the `ui` and editor packages' generated style runtime to the app's own, in `styledSystemDir`.
 * @throws At resolution, when the app's runtime differs from a package's in more than condition names, or
 * lacks one of its conditions, since its class names could then differ from the extracted CSS.
 */
export function shareAppPandaRuntime(styledSystemDir: string): Plugin {
  const checked = new Set<string>();
  return {
    name: 'share-app-panda-runtime',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (importer === undefined || !RUNTIME_IMPORT.test(source)) {
        return undefined;
      }
      const resolved = await this.resolve(source, importer, {...options, skipSelf: true});
      const file = resolved === null ? undefined : PACKAGE_RUNTIME_FILE.exec(resolved.id)?.[1];
      if (resolved === null || file === undefined) {
        return undefined;
      }
      const appFile = join(styledSystemDir, file);
      if (!checked.has(resolved.id)) {
        checkAppRuntimeCovers(resolved.id, appFile, file);
        checked.add(resolved.id);
      }
      return appFile;
    },
    transform(code, id) {
      if (!APP_CONDITIONS_FILE.test(id.split('?')[0] ?? id)) {
        return undefined;
      }
      return compactContainerConditions(code, id);
    }
  };
}

/*
 * Helpers.
 */

/**
 * `source`, a generated `conditions.js`, with its container conditions kept as their containers and
 * sizes rather than every pairing. Lookups answer as before. Returns `source` when it has none.
 * @throws When the container conditions aren't every container with every size, so two lists can't
 * stand for them.
 */
function compactContainerConditions(source: string, file: string): string {
  const names = CONDITION_SET_EXPRESSION.exec(source)?.[1]?.split(',');
  if (names === undefined) {
    throw new Error(`${file} has no condition set, so it isn't Panda's generated runtime.`);
  }
  const otherNames: string[] = [];
  const containers = new Set<string>();
  const sizes = new Set<string>();
  const pairs = new Set<string>();
  for (const name of names) {
    const [, container, size] = CONTAINER_CONDITION.exec(name) ?? [];
    if (container === undefined || size === undefined) {
      otherNames.push(name);
      continue;
    }
    containers.add(container);
    sizes.add(size);
    pairs.add(name);
  }
  if (pairs.size === 0) {
    return source;
  }
  if (pairs.size !== containers.size * sizes.size) {
    throw new Error(
      `${file}'s container conditions aren't every container with every size, so its set can't be kept as the two lists.`
    );
  }
  const lookup = `/* @__PURE__ */ (() => {
  const names = new Set(${JSON.stringify(otherNames)})
  const containers = new Set(${JSON.stringify([...containers])})
  const sizes = new Set(${JSON.stringify([...sizes])})
  return {
    has(name) {
      const slash = name.indexOf('/')
      return names.has(name) || (slash !== -1 && containers.has(name.slice(0, slash)) && sizes.has(name.slice(slash + 1)))
    }
  }
})()`;
  return source.replace(CONDITION_SET_EXPRESSION, () => lookup);
}

function checkAppRuntimeCovers(packageFile: string, appFile: string, file: string): void {
  const packageSource = readFileSync(packageFile, 'utf8');
  const appSource = readFileSync(appFile, 'utf8');
  if (stripVariableParts(packageSource) !== stripVariableParts(appSource)) {
    throw new Error(
      `${appFile} differs from ${packageFile} in more than its condition names, so the app can't share it. Run each package's Panda codegen with the same Panda version.`
    );
  }
  if (file !== 'css/conditions.js') {
    return;
  }
  const appConditions = new Set(readConditions(appSource, appFile));
  const missing = readConditions(packageSource, packageFile).filter(name => !appConditions.has(name));
  if (missing.length > 0) {
    throw new Error(
      `${appFile} lacks the conditions ${missing.join(', ')} that ${packageFile} knows, so the app's design system must extend that package's.`
    );
  }
}

function stripVariableParts(source: string): string {
  return source.replace(HELPERS_IMPORT, '').replace(CONDITION_SET, '');
}

function readConditions(source: string, file: string): readonly string[] {
  const names = CONDITION_SET.exec(source)?.[1];
  if (names === undefined) {
    throw new Error(`${file} has no condition set, so it isn't Panda's generated runtime.`);
  }
  return names.split(',');
}
