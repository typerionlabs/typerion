/*
 * The built sandbox pages, for a server to serve on the sandbox origin. Node only. The server fills
 * each configured page's tag and sends each file's policy with it.
 */

import {readFileSync, realpathSync} from 'node:fs';
import {extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

export {CONFIGURED_PAGE_PATHS, computeSandboxPolicy, fillSandboxConfig} from '#/sandboxConfig.ts';
export type {SandboxConfig} from '#/sandboxConfig.ts';

/*
 * Constants.
 */

/** Where `build` writes the pages, their scripts and the chart font, each at the path it is served at. */
export const SANDBOX_DIR = fileURLToPath(new URL('../dist/sandbox/', import.meta.url));

/** The build's file types. Anything else under it is not served. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

/*
 * Helpers.
 */

/**
 * A file of the build by the path it's served at, or `undefined` for none. Only the path as the build
 * wrote it names a file: another spelling, such as other letter case, an escape, a trailing slash or a
 * `..`, names nothing, so no request reaches outside the build or past a configured page's filling.
 */
export function readSandboxFile(
  pathname: string
): {readonly content: Buffer; readonly contentType: string} | undefined {
  const contentType = CONTENT_TYPES[extname(pathname)];
  const filePath = resolveSandboxPath(pathname);
  if (contentType === undefined || filePath === undefined) {
    return undefined;
  }
  return {content: readFileSync(filePath), contentType};
}

/**
 * The file's real path, when it is exactly the build's own path for `pathname`. The root ends with a
 * separator, so a sibling such as `sandbox-x/` never passes for a path inside it.
 */
function resolveSandboxPath(pathname: string): string | undefined {
  const root = readRealPath(SANDBOX_DIR);
  const filePath = readRealPath(resolve(SANDBOX_DIR, `.${pathname}`));
  if (root === undefined || filePath === undefined) {
    return undefined;
  }
  return filePath === `${root}${sep}${pathname.slice(1)}` ? filePath : undefined;
}

/** The path as the disk spells it, with links and letter case resolved, or `undefined` for none. */
function readRealPath(path: string): string | undefined {
  try {
    return realpathSync.native(path);
  } catch {
    return undefined;
  }
}
