import {expect, test} from 'vitest';

/*
 * Constants.
 */

const SOURCES = import.meta.glob<string>('./**/*.{ts,tsx}', {query: '?raw', import: 'default', eager: true});

/** A value import or re-export, never a type-only one, or a lazy `import()`, with what it imports. */
const VALUE_IMPORT = /^(?:import|export) (?!type )[^;]*? from '([^']+)';|\bimport\('([^']+)'\)/gm;

const WORKSPACE_PREFIX = '#/';

/*
 * Tests.
 */

test('nothing the package exports imports Panda, which belongs to the build alone', () => {
  const reached = collectReached('./index.ts');

  const pandaImporters = [...reached].filter(path =>
    readValueImports(path).some(specifier => specifier.startsWith('@pandacss/'))
  );

  expect(reached.size).toBeGreaterThan(1);
  expect(pandaImporters).toEqual([]);
});

test('the breakpoints subpath imports nothing, so a query built from it ships neither Panda nor the token map', () => {
  expect([...collectReached('./breakpoints.ts')]).toEqual(['./breakpoints.ts']);
});

/*
 * Helpers.
 */

/** Every source file `entry` reaches through value imports within the package, `entry` included. */
function collectReached(path: string, reached: ReadonlySet<string> = new Set()): Set<string> {
  if (reached.has(path)) {
    return new Set(reached);
  }
  const local = readValueImports(path)
    .filter(specifier => specifier.startsWith(WORKSPACE_PREFIX))
    .map(specifier => `./${specifier.slice(WORKSPACE_PREFIX.length)}`);
  return local.reduce((sofar, next) => collectReached(next, sofar), new Set([...reached, path]));
}

function readValueImports(path: string): string[] {
  const source = SOURCES[path];
  if (source === undefined) {
    throw new Error(`"${path}" is imported but isn't a source file of the package.`);
  }
  return [...source.matchAll(VALUE_IMPORT)].map(([, staticSpecifier, lazySpecifier]) => {
    const specifier = staticSpecifier ?? lazySpecifier;
    if (specifier === undefined) {
      throw new Error(`An import in "${path}" names nothing.`);
    }
    return specifier;
  });
}
