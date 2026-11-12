/*
 * Reads webR's index of packages off the sandbox page's thread, since inflating and parsing it holds a
 * thread longer than a frame. It posts the names once, and the page then ends it.
 */

import {fetchPackageNames} from '#/sandbox/r/rPackages.ts';

/*
 * Constants.
 */

/** How long the index may take, so a repository that never answers leaves the check quiet. */
const INDEX_TIMEOUT_MS = 30_000;

/*
 * Script.
 */

void fetchPackageNames(fetch, AbortSignal.timeout(INDEX_TIMEOUT_MS)).then(
  names => self.postMessage({outcome: 'read', names}),
  (error: unknown) => self.postMessage({outcome: 'failed', reason: String(error)})
);
