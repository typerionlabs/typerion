/*
 * A module that fails to load, as when a CDN drops the request. Every engine keeps that failure for the
 * life of the document, the module and each of its imports, so importing it again fails at once without
 * asking the network. Only a fresh document loads it again. WebKit can also leave an import waiting
 * forever on a request whose connection it lost, so a module whose graph stops arriving counts as
 * failed too.
 */

import type {MissingPackage} from '#/schemas/messages.ts';

/*
 * Constants.
 */

/** How each engine words a failed module load: Chromium, Firefox and WebKit. */
const LOAD_FAILURE_PATTERNS: readonly RegExp[] = [
  /^Failed to fetch dynamically imported module/,
  /^error loading dynamically imported module/,
  /^Importing a module script failed/
];

const FAILED_MODULE_URL = /https?:\/\/[^\s)]+/;

const NPM_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9-][a-z0-9._-]*$/i;

/**
 * How long an import may go without any of its modules arriving before it counts as failed. A slow
 * connection keeps delivering modules, and only a very slow phone connection takes this long for one
 * large file. A package that waits this long at its top level, with nothing loading, counts too.
 */
export const STALL_MS = 30_000;

/** Ours, for a module whose graph stopped arriving, in the engines' words for a failed load. */
const STALL_MESSAGE = 'Importing a module script failed: its modules stopped arriving.';

/**
 * Imports a module, and rejects as a failed load does when none of its graph's modules has arrived for
 * `STALL_MS`, rather than wait on an import that never settles. `fetched` settles as the cell's body
 * begins, once every module it imports has loaded and run, and the watch ends there, so the body may
 * then wait as long as it likes. `onStall` runs before the rejection, so the caller can refuse a
 * module that still arrives later.
 * @sideEffect Loads the module, and watches the document's resource loads meanwhile.
 */
export function importModule(
  url: string,
  options: {readonly fetched: Promise<void>; readonly onStall: () => void}
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const watch: {timer: ReturnType<typeof setTimeout> | undefined} = {timer: undefined};
    const observer = new PerformanceObserver(() => restart());
    function stop(): void {
      clearTimeout(watch.timer);
      observer.disconnect();
    }
    function restart(): void {
      clearTimeout(watch.timer);
      watch.timer = setTimeout(() => {
        stop();
        options.onStall();
        reject(new TypeError(STALL_MESSAGE));
      }, STALL_MS);
    }
    observer.observe({type: 'resource'});
    restart();
    void options.fetched.then(stop);
    import(/* @vite-ignore */ url).then(resolve, reject).finally(stop);
  });
}

/*
 * Helpers.
 */

/** Whether `error` is a module that failed to load, rather than one that loaded and threw. */
export function checkIsModuleLoadFailure(error: unknown): error is TypeError {
  return error instanceof TypeError && LOAD_FAILURE_PATTERNS.some(pattern => pattern.test(error.message));
}

/** Leaves the package unnamed when the engine reports only a blob or no request URL. */
export function readModuleLoadFailure(error: unknown) {
  if (!checkIsModuleLoadFailure(error)) {
    return undefined;
  }
  const url = error.message.match(FAILED_MODULE_URL)?.[0];
  const missingPackage = url === undefined ? undefined : readNpmPackage(url);
  if (missingPackage === undefined) {
    return {cause: 'package-load' as const};
  }
  return {cause: 'package-load' as const, package: missingPackage};
}

/** The npm package in a versioned request to a known CDN, never an authored-import guess. */
export function readNpmPackage(value: string): MissingPackage | undefined {
  const pin = readNpmPackagePin(value);
  return pin === undefined ? undefined : {ecosystem: 'npm', name: pin.name};
}

/** The versioned npm identity carried by a known CDN request. */
export function readNpmPackagePin(
  value: string
): {readonly name: string; readonly version: string} | undefined {
  const url = URL.parse(value);
  if (url?.protocol !== 'https:' || url.port !== '') {
    return undefined;
  }
  const path = readNpmPath(url);
  const match = path?.match(/^\/((?:@[^/]+\/)?[^/@]+)@([^/@]+)(?:\/|$)/);
  if (match === undefined || match === null || !NPM_NAME.test(match[1]!)) {
    return undefined;
  }
  return {name: match[1]!, version: match[2]!};
}

function readNpmPath(url: URL): string | undefined {
  if (url.hostname === 'esm.sh') {
    return url.pathname;
  }
  if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/')) {
    return url.pathname.slice('/npm'.length);
  }
  return undefined;
}
