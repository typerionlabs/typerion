/*
 * One Panda style runtime per app. Panda shares a design system's runtime with an app only one level
 * deep, so an app built on the editor, itself built on `ui`, generates a third copy of the code that
 * turns `css()` objects into class names, and every page loads all three. The copies differ only in
 * the condition names each knows, and an app's set holds every name its design systems define, so its
 * runtime names every class the others would.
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
    }
  };
}

/*
 * Helpers.
 */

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
