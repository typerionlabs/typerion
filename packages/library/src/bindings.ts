import type {DependencyResolver} from '@typerionlabs/compiler';

import {readConstantsSet} from '#/catalog.ts';
import {formatUnit} from '#/formatting.ts';
import {readLibraryNotebook} from '#/notebookCatalog.ts';
import {checkIsConstantName} from '#/schemas/constants.ts';
import type {ConstantDefinition, ConstantsSet} from '#/types/constants.ts';

/** Writes the TypeScript module cells import, preserving each number's exact value. */
export function computeConstantsModuleSource(constants: readonly ConstantDefinition[]): string {
  return constants
    .map(constant => {
      assertSafeConstant(constant);
      const documentation = describeConstant(constant)
        .replaceAll('*/', '* /')
        .split(/\r\n|[\r\n\u2028\u2029]/u)
        .map(line => ` * ${line}`)
        .join('\n');
      const value = Object.is(constant.value, -0) ? '-0' : String(constant.value);
      return `/**\n${documentation}\n */\nexport const ${constant.name} = ${value};`;
    })
    .join('\n\n');
}

/*
 * Helpers.
 */

/** Writes the Python checker stub for a constants set. */
export function writeConstantsPythonStub(set: ConstantsSet): string {
  return set.constants
    .map(constant => {
      assertSafeConstant(constant);
      return `${constant.name}: float\n${JSON.stringify(describeConstant(constant))}\n`;
    })
    .join('\n');
}

/**
 * Resolves the library's own addresses, a constants set or a catalogued notebook, without depending
 * on a host. Any other address is missing, which the compiler names.
 */
export function createLibraryResolver(): DependencyResolver {
  return async specifier => {
    const prefix = 'typerion:';
    if (!specifier.startsWith(prefix)) {
      return {kind: 'missing'};
    }
    const parts = specifier.slice(prefix.length).split('/');
    if (parts.length !== 2 || parts[0] === undefined || parts[1] === undefined) {
      return {kind: 'missing'};
    }
    const set = readConstantsSet(parts[0], parts[1]);
    if (set !== undefined) {
      return {kind: 'found', source: computeConstantsModuleSource(set.constants)};
    }
    const snapshot = await readLibraryNotebook(parts[0], parts[1]);
    if (snapshot === undefined) {
      return {kind: 'missing'};
    }
    return {kind: 'notebook', snapshot};
  };
}

function describeConstant(constant: ConstantDefinition): string {
  const unit = constant.unit === '1' ? 'Dimensionless' : `In ${formatUnit(constant.unit)}`;
  return `${constant.description}\n\n${unit}. Source: ${constant.source}.`;
}

function assertSafeConstant(constant: ConstantDefinition): void {
  if (!checkIsConstantName(constant.name) || !Number.isFinite(constant.value)) {
    throw new Error(`Invalid constant: ${constant.name}`);
  }
}
