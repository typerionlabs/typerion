import {createPythonProjectFinder} from '@typerionlabs/python/pypi';

import {serveNotebookChecker} from '#/checkerService.ts';
import {createCompileTools, loadBrowserPythonChecker} from '#/compileTools.ts';
import {createScientificPythonTypes, SCIENTIFIC_TYPES_URL} from '#/scientificPythonTypes.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';
import type {CheckerPort} from '#/types/checker.ts';

/*
 * Constants.
 */

/** A URL beside this module, so the bundler emits the WebAssembly as a file rather than inlining it. */
const TSRS_WASM_URL = new URL('./vendor/tsrs/tsrs.wasm', import.meta.url);

/*
 * Script.
 */

// The checker recurses deeply, and a worker's stack is larger than the page's.
// Each fetch that settles tells the page the check is still making progress.
serveNotebookChecker(globalThis as unknown as CheckerPort, async (reportProgress, recovery) => {
  const reportingFetch: typeof fetch = (input, init) => fetch(input, init).finally(reportProgress);
  return createCompileTools(
    await loadTsrsChecker(await reportingFetch(TSRS_WASM_URL)),
    reportingFetch,
    () => loadBrowserPythonChecker(reportingFetch, recovery),
    async () => {
      const {createPythonPackageResolver} = await import('@typerionlabs/python/resolver');
      return createPythonPackageResolver(reportingFetch);
    },
    // The editor pins the PyPI project an unpinned import names, on first use.
    createPythonProjectFinder(reportingFetch),
    // The same pandas and NumPy declarations a publish checks, so the editor shows what publishing enforces.
    createScientificPythonTypes(reportingFetch, async () => {
      const response = await reportingFetch(SCIENTIFIC_TYPES_URL);
      if (!response.ok) {
        throw new Error(`The Python type pack couldn’t load: HTTP ${response.status}.`);
      }
      return new Uint8Array(await response.arrayBuffer());
    })
  );
});
