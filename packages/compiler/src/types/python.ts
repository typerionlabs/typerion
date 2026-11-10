import type {Cell} from '@typerionlabs/format';

import type {CellSpan} from '#/types/language.ts';

/** Source-derived TypeScript data types, by Python cell name and shared name. */
export type PythonSharedTypes = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** Authored identifier spans, by Python cell name and canonically shared name. */
export type PythonDefinitions = ReadonlyMap<string, ReadonlyMap<string, CellSpan>>;

export type PythonChecker = {
  /** Only representable data types of names listed by the cell's canonical `__all__`. */
  readonly check: (cells: readonly Cell[]) => Promise<PythonSharedTypes>;
  /** Unambiguous native identifier definitions in the owning cell's authored source. */
  readonly readDefinitions: (cells: readonly Cell[]) => Promise<PythonDefinitions>;
};

export type PythonDataType =
  | {
      readonly kind: 'scalar';
      readonly typescript: 'number' | 'bigint' | 'boolean' | 'string' | 'null' | 'Date' | 'Uint8Array';
      readonly origin: 'builtins' | 'datetime' | 'types';
    }
  | {readonly kind: 'union'; readonly members: readonly PythonDataType[]}
  | {readonly kind: 'array'; readonly element: PythonDataType}
  | {readonly kind: 'tuple'; readonly elements: readonly PythonDataType[]}
  | {readonly kind: 'dictionary'; readonly key: PythonDataType; readonly value: PythonDataType};

export type PythonSharedName = {
  readonly cellName: string;
  readonly name: string;
  readonly expression: string;
};

export type PythonSharedType = PythonSharedName & {readonly type: PythonDataType};
