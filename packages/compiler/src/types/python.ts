import type {Cell} from '@typerionlabs/format';

/** Source-derived TypeScript data types, by Python cell name and shared name. */
export type PythonSharedTypes = ReadonlyMap<string, ReadonlyMap<string, string>>;

export type PythonChecker = {
  /** Only representable data types of names listed by the cell's canonical `__all__`. */
  readonly check: (cells: readonly Cell[]) => Promise<PythonSharedTypes>;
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
