import {computeReactModuleTypes} from '#/builtInModules.ts';
import {computeImportedCellSpecifier} from '#/notebookImportModules.ts';

/*
 * Types.
 */

export type NotebookReactModule = {
  readonly specifier: string;
  readonly source: string;
  readonly types: string;
};

/*
 * Helpers.
 */

export function computeNotebookReactModule(
  specifier: string,
  hash: string,
  reactSpecifier: string
): NotebookReactModule {
  const privateSpecifier = computeImportedCellSpecifier(specifier, hash, '_react');
  return {
    specifier: privateSpecifier,
    source: "export * from 'typerion:react';\n",
    types: computeReactModuleTypes(privateSpecifier, reactSpecifier)
  };
}
