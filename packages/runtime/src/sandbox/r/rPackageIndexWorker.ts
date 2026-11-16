/*
 * Reads webR's index of packages off the sandbox page's thread, since inflating and parsing it holds a
 * thread longer than a frame. It posts the index once, and the caller then ends it.
 */

import {fetchPackageIndex} from '#/sandbox/r/rPackages.ts';

/*
 * Constants.
 */

/** How long the index may take, so a repository that never answers leaves the check quiet. */
const INDEX_TIMEOUT_MS = 30_000;

/*
 * Script.
 */

void fetchPackageIndex(fetch, AbortSignal.timeout(INDEX_TIMEOUT_MS)).then(
  packages => self.postMessage({outcome: 'read', packages}),
  (error: unknown) => self.postMessage({outcome: 'failed', reason: String(error)})
);
