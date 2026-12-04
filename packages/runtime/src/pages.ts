/*
 * The built sandbox pages, for a server to serve on the sandbox origin. Node only. The server fills
 * each configured page's tag and sends each file's policy with it.
 */

import {readFileSync, realpathSync} from 'node:fs';
import {extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

import {CHART_FONT_FACES} from '#/theme.ts';

export {CONFIGURED_PAGE_PATHS, computeSandboxPolicy, fillSandboxConfig} from '#/sandboxConfig.ts';
export type {SandboxConfig} from '#/sandboxConfig.ts';

/*
 * Constants.
 */

/** Where `build` writes the pages, their scripts and the chart font, each at the path it is served at. */
export const SANDBOX_DIR = fileURLToPath(new URL('../dist/sandbox/', import.meta.url));

/**
 * Where `build` writes the shared runtime files origin's page and its script, apart from the sandbox
 * pages, so it never ships on a notebook's origin.
 */
export const RUNTIME_FILES_DIR = fileURLToPath(new URL('../dist/runtime-files/', import.meta.url));

/** The build's file types. Anything else under it is not served. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.csv': 'text/csv; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

/** The pages a cell's view and figure load in. */
const FRAME_PAGE_PATHS = ['/view.html', '/display.html'] as const;

/*
 * Helpers.
 */

/**
 * A file of the build by the path it's served at, or `undefined` for none. Only the path as the build
 * wrote it names a file: another spelling, such as other letter case, an escape, a trailing slash or a
 * `..`, names nothing, so no request reaches outside the build or past a configured page's filling.
 * `root` is where the build sits, such as a copy staged beside a bundle.
 */
export function readSandboxFile(
  pathname: string,
  root: string = SANDBOX_DIR
): {readonly content: Buffer; readonly contentType: string} | undefined {
  const contentType = CONTENT_TYPES[extname(pathname)];
  const filePath = resolveSandboxPath(pathname, root);
  if (contentType === undefined || filePath === undefined) {
    return undefined;
  }
  return {content: readFileSync(filePath), contentType};
}

/**
 * The frame identity's text: the view and figure pages, their content-named scripts and styles, and the
 * shipped chart font bytes. A font replacement at the same URL must also invalidate a first drawing.
 * @throws When the pages aren't built.
 */
export function readFramePagesText(root: string = SANDBOX_DIR): string {
  const paths = [...FRAME_PAGE_PATHS, ...CHART_FONT_FACES.map(face => face.path)];
  return paths
    .map(pathname => {
      const page = readSandboxFile(pathname, root);
      if (page === undefined) {
        throw new Error(`The sandbox build has no ${pathname}. Build the runtime's pages first.`);
      }
      return page.content.toString(pathname.endsWith('.html') ? 'utf8' : 'base64');
    })
    .join('\n');
}

/**
 * The file's real path, when it is exactly the build's own path for `pathname`. The root ends with a
 * separator, so a sibling such as `sandbox-x/` never passes for a path inside it.
 */
function resolveSandboxPath(pathname: string, root: string): string | undefined {
  const realRoot = readRealPath(root);
  const filePath = readRealPath(resolve(root, `.${pathname}`));
  if (realRoot === undefined || filePath === undefined) {
    return undefined;
  }
  return filePath === `${realRoot}${sep}${pathname.slice(1)}` ? filePath : undefined;
}

/** The path as the disk spells it, with links and letter case resolved, or `undefined` for none. */
function readRealPath(path: string): string | undefined {
  try {
    return realpathSync.native(path);
  } catch {
    return undefined;
  }
}
