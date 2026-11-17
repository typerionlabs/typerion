/*
 * The pinned runtime files a shared origin may serve to every notebook's sandbox. Browsers key their
 * HTTP cache by site, so a notebook on a site of its own downloads Pyodide and webR again, unless one
 * origin serves them to all. Each file keeps the URL and SHA-256 its runtime pins, and both ends check
 * its bytes against that hash, so a fault on the shared origin can never feed a runtime other bytes.
 */

import {PYODIDE_CORE_FILES, PYODIDE_URL, PYODIDE_VERSION} from '@typerionlabs/python/distribution';
import {computeSha256} from '@typerionlabs/python/hash';

import type {PinnedFile} from '#/sandbox/pinnedFiles.ts';
import {WEBR_HASHES, WEBR_URL, WEBR_VERSION} from '#/sandbox/r/webRCoreFiles.ts';

/*
 * Types.
 */

type RuntimeName = 'pyodide' | 'webr';

/** A pinned file of one runtime's release, which a shared origin serves at `servedPath`. */
export type RuntimeFile = PinnedFile & {
  /** `<runtime>/<name>`, such as `webr/R.wasm`, by which a frame asks for the file. */
  readonly key: string;
  /** `/<runtime>/<version>/<name>`, such as `/webr/0.6.0/R.wasm`. */
  readonly servedPath: string;
};

type RuntimeRelease = {
  readonly runtime: RuntimeName;
  readonly version: string;
  /** The release's folder on its CDN, ending in `/`. */
  readonly url: string;
  readonly files: readonly {readonly name: string; readonly sha256: string}[];
};

/*
 * Constants.
 */

/**
 * Scripts stay on their CDN: a revisit reads them from the frame's own cache at no cost, and a script
 * run from a blob of another origin's bytes would lose its relative URLs.
 */
const SCRIPT_PATTERN = /\.m?js$/;

const RELEASES: readonly RuntimeRelease[] = [
  {
    runtime: 'pyodide',
    version: PYODIDE_VERSION,
    url: PYODIDE_URL,
    files: Object.values(PYODIDE_CORE_FILES)
  },
  {
    runtime: 'webr',
    version: WEBR_VERSION,
    url: WEBR_URL,
    files: Object.entries(WEBR_HASHES).map(([name, sha256]) => ({name, sha256}))
  }
];

/** Every data file of every runtime, such as `.wasm`, `.zip`, `.json` and `.so`. */
export const RUNTIME_FILES: readonly RuntimeFile[] = RELEASES.flatMap(release =>
  release.files
    .filter(file => !SCRIPT_PATTERN.test(file.name))
    .map(file => ({
      url: `${release.url}${file.name}`,
      sha256: file.sha256,
      key: `${release.runtime}/${file.name}`,
      servedPath: `/${release.runtime}/${release.version}/${file.name}`
    }))
);

/** How often, at most, the page tells a frame that more of a file has arrived. */
export const RUNTIME_FILE_PROGRESS_MS = 1_000;

/** What the app posts the shared origin's page, with the port a sandbox frame asks on. */
export const RUNTIME_FILES_PORT_MESSAGE = 'typerion-runtime-files-port';

/** What the page posts its parent as it starts, so the app can tell it from a page that failed to load. */
export const RUNTIME_FILES_READY_MESSAGE = 'typerion-runtime-files-ready';

/*
 * Helpers.
 */

/** The file a key names, or undefined for a key no release lists. */
export function findRuntimeFile(key: string): RuntimeFile | undefined {
  return RUNTIME_FILES.find(file => file.key === key);
}

/** @sideEffect Async: Web Crypto. */
export async function checkHasPinnedHash(bytes: ArrayBuffer, file: PinnedFile): Promise<boolean> {
  return (await computeSha256(bytes, 'base64')) === file.sha256;
}
