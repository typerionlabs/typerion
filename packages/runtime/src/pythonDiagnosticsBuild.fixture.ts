import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

import type {Plugin} from 'vite-plus';

/*
 * Constants.
 */

const HOOK = fileURLToPath(new URL('./sandbox/python/pythonDiagnostics.ts', import.meta.url));
const TEST_HOOK = fileURLToPath(new URL('./pythonDiagnosticsRuntime.fixture.ts', import.meta.url));

export const PYTHON_BOUNDARIES = {
  'runCell.py': ['imports done', 'author code started', 'author code finished', 'figure collection finished'],
  'matplotlibChart.py': ['figure serialization started', 'figure serialized']
} as const;

/*
 * Helpers.
 */

/** Test builds replace the inert hook and expand diagnostics-owned Python markers only. */
export function pythonDiagnosticsBuild(): Plugin {
  return {
    name: 'python-test-boundaries',
    enforce: 'pre',
    load(id) {
      if (id === HOOK) {
        return `export {testPythonDiagnostics as pythonDiagnostics} from ${JSON.stringify(TEST_HOOK)};`;
      }
      const entry = Object.entries(PYTHON_BOUNDARIES).find(([file]) =>
        id.endsWith(`/sandbox/python/${file}?raw`)
      );
      if (entry === undefined) {
        return;
      }
      const source = readFileSync(id.slice(0, -'?raw'.length), 'utf8');
      const {code, missing} = instrumentPythonBoundaries(source, entry[1]);
      return `import {reportMissingBoundaries} from ${JSON.stringify(TEST_HOOK)};
reportMissingBoundaries(${JSON.stringify(missing)});
export default ${JSON.stringify(code)};`;
    }
  };
}

/** Missing or duplicate markers remain harmless Python comments and become failure diagnostics. */
export function instrumentPythonBoundaries(
  source: string,
  boundaries: readonly string[]
): {readonly code: string; readonly missing: readonly string[]} {
  return boundaries.reduce<{readonly code: string; readonly missing: readonly string[]}>(
    (result, boundary) => {
      const marker = new RegExp(`^([ \\t]*)# @python-diagnostics: ${boundary}[ \\t]*$`, 'gm');
      if ([...result.code.matchAll(marker)].length !== 1) {
        return {...result, missing: [...result.missing, boundary]};
      }
      const cell = boundary.startsWith('figure serial') ? '' : ', cell_name';
      return {
        ...result,
        code: result.code.replace(marker, `$1js.__typerionPythonTestStage('${boundary}'${cell})`)
      };
    },
    {code: source, missing: []}
  );
}
