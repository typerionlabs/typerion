import type {RunDependencies} from '@typerionlabs/runtime';

/**
 * How an author would write each module a run imports: an imported cell by its path, such as
 * `typerion:examples/stars/light`, and a notebook's entry and its built-in modules by the notebook.
 */
export function computeImportSpellings(dependencies: RunDependencies): ReadonlyMap<string, string> {
  return new Map(
    dependencies.notebooks.flatMap(owner => [
      [owner.entryModule, owner.specifier] as const,
      ...Object.values(owner.moduleByBuiltIn ?? {}).map(module => [module, owner.specifier] as const),
      ...owner.cells.map(({module, cell}) => [module, `${owner.specifier}/${cell.name}`] as const)
    ])
  );
}
