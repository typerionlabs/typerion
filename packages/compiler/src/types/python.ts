import type {Cell, LockTables} from '@typerionlabs/format';
import type {PythonPackageEnvironment} from '@typerionlabs/python';

import type {LanguageAnswer, LanguageQuestion} from '#/types/checker.ts';
import type {PackageFailure, SourceProblem} from '#/types/compile.ts';
import type {CellSpan} from '#/types/language.ts';

/** Source-derived TypeScript data types, by Python cell name and shared name. */
export type PythonSharedTypes = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** Authored identifier spans, by Python cell name and canonically shared name. */
export type PythonDefinitions = ReadonlyMap<string, ReadonlyMap<string, CellSpan>>;

export type PythonChecker = {
  /** Only representable data types of names listed by the cell's canonical `__all__`. */
  readonly check: (
    cells: readonly Cell[],
    packageSources?: ReadonlyMap<string, string>
  ) => Promise<PythonSharedTypes>;
  /** Unambiguous native identifier definitions in the owning cell's authored source. */
  readonly readDefinitions: (
    cells: readonly Cell[],
    packageSources?: ReadonlyMap<string, string>
  ) => Promise<PythonDefinitions>;
  /** Native editor queries use the current notebook and already-loaded package sources. */
  readonly ask: (question: LanguageQuestion, packageSources?: ReadonlyMap<string, string>) => LanguageAnswer;
  /** ty's diagnostics on every Python cell, in Typerion's words where a cell's sharing is the cause. */
  readonly readProblems: (
    cells: readonly Cell[],
    packageSources?: ReadonlyMap<string, string>
  ) => Promise<readonly SourceProblem[]>;
};

export type PythonPackageCheck = {
  readonly sources: ReadonlyMap<string, string>;
  readonly environment: PythonPackageEnvironment | undefined;
  readonly closureSha256: string | undefined;
  readonly lockAdditions: LockTables;
  readonly packageFailures: readonly PackageFailure[];
  readonly problems: readonly SourceProblem[];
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
