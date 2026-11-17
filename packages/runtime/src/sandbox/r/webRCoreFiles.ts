/*
 * The files of one webR release that webR loads as it starts, each pinned to its hash, apart from the
 * loader so a server can list them without loading webR.
 */

/** One webR release, which fixes R's version and the version of every package R ships with. */
export const WEBR_VERSION = '0.6.0';

export const WEBR_URL = `https://webr.r-wasm.org/v${WEBR_VERSION}/`;

/**
 * The SHA-256 of each file webR loads as it starts, in base64, by its path under `WEBR_URL`. To move to
 * a new release, change `WEBR_VERSION`, download each file from `WEBR_URL`, and pin
 * `openssl dgst -sha256 -binary <file> | base64`. The CDN sends `R.wasm` gzipped, so its hash is of the
 * file a browser decodes. Check too that the new release's Worker still loads these files, by these
 * names, and pin the files it reads later in `WEBR_LAZY_HASHES`.
 */
export const WEBR_HASHES = {
  'webr.mjs': 'TATTJA3mzT5/WeCBdWFo+qhWb4qLlyUUAHcJOYFcNEo=',
  'webr-worker.js': 'xkKC9eFbUe9HPiZUggMxP4aCCMiYiyx738IsVzDeQYs=',
  'R.js': 'FirbUpER1zmzfvG5+Inrevvk+zKI+KWBZs1tCwT9c3Y=',
  'R.wasm': 'XfRZ+yItMy41jPCOQBnA4RQ5hXntjGIkK/zO7agSIro=',
  'libRblas.so': '2DFJbMHR4nSFGUOaDqUJupZrVtsQ0TEy21IzGicKrHQ=',
  'libRlapack.so': '34yjM3VPDdlXFd9Df25tYz5P+/8BdryxHBX+Pl3U44c='
} as const;
