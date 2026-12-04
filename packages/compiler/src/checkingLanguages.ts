import type {SharedName} from '@typerionlabs/format';
import {listRExports, readPythonExports} from '@typerionlabs/format/cells';
import type {CellLanguage} from '@typerionlabs/format/languages';

import type {EmittedModule} from '#/emittedJavaScript.ts';
import {narrowPythonChoiceTypes} from '#/pythonChecker/pythonChoiceTypes.ts';
import type {LanguageFeature} from '#/types/checker.ts';

/*
 * Types.
 */

type QuestionBackend = 'typescript' | 'python' | 'r' | 'sql' | 'sqlCatalog';

type CheckingLanguage = {
  readonly checker: 'typescript' | 'python' | 'r-parser' | 'duckdb' | undefined;
  readonly features: {
    readonly [Feature in LanguageFeature]:
      | Exclude<QuestionBackend, 'r' | 'sqlCatalog'>
      | (Feature extends 'definition' ? 'r' : never)
      | (Feature extends 'complete' ? 'sqlCatalog' : never)
      | undefined;
  };
  readonly readExports:
    | ((source: string, module: EmittedModule | undefined) => ValueExportInput | undefined)
    | undefined;
  readonly declarations:
    | {
        readonly language: 'py' | 'r';
        readonly readTypes: (
          source: string,
          inferred: ReadonlyMap<string, string>,
          shares: readonly SharedName[] | undefined
        ) => ReadonlyMap<string, string>;
      }
    | undefined;
  readonly packageResolver: 'npm' | 'pypi' | 'cran' | undefined;
};

export type ValueExportInput = {
  readonly names: readonly string[];
  readonly stars: readonly string[];
};

/*
 * Constants.
 */

export const CHECKING_LANGUAGES = {
  ts: {
    checker: 'typescript',
    features: {
      definition: 'typescript',
      references: 'typescript',
      rename: 'typescript',
      hover: 'typescript',
      complete: 'typescript',
      resolveCompletion: 'typescript',
      signatureHelp: 'typescript'
    },
    readExports: readEmittedExports,
    declarations: undefined,
    packageResolver: 'npm'
  },
  py: {
    checker: 'python',
    features: {
      definition: 'python',
      references: 'python',
      rename: 'python',
      hover: 'python',
      complete: 'python',
      resolveCompletion: 'python',
      signatureHelp: 'python'
    },
    readExports: readPythonValueExports,
    declarations: {language: 'py', readTypes: narrowPythonChoiceTypes},
    packageResolver: 'pypi'
  },
  r: {
    checker: 'r-parser',
    features: {
      definition: 'r',
      references: undefined,
      rename: undefined,
      hover: undefined,
      complete: undefined,
      resolveCompletion: undefined,
      signatureHelp: undefined
    },
    readExports: readRValueExports,
    declarations: {language: 'r', readTypes: readRSharedTypes},
    packageResolver: 'cran'
  },
  sql: {
    checker: 'duckdb',
    features: {
      definition: 'sql',
      references: 'sql',
      rename: 'sql',
      hover: 'sql',
      complete: 'sqlCatalog',
      resolveCompletion: undefined,
      signatureHelp: undefined
    },
    readExports: readEmittedExports,
    declarations: undefined,
    packageResolver: undefined
  },
  md: {
    checker: 'typescript',
    features: {
      definition: 'typescript',
      references: 'typescript',
      rename: 'typescript',
      hover: 'typescript',
      complete: 'typescript',
      resolveCompletion: 'typescript',
      signatureHelp: 'typescript'
    },
    readExports: undefined,
    declarations: undefined,
    packageResolver: undefined
  },
  data: {
    checker: 'typescript',
    features: {
      definition: undefined,
      references: undefined,
      rename: undefined,
      hover: undefined,
      complete: undefined,
      resolveCompletion: undefined,
      signatureHelp: undefined
    },
    readExports: readEmittedExports,
    declarations: undefined,
    packageResolver: undefined
  }
} as const satisfies Readonly<Record<CellLanguage, CheckingLanguage>>;

/*
 * Helpers.
 */

function readEmittedExports(
  _source: string,
  module: EmittedModule | undefined
): ValueExportInput | undefined {
  return module === undefined ? undefined : {names: module.exportNames, stars: module.exportAllSpecifiers};
}

function readPythonValueExports(source: string): ValueExportInput | undefined {
  const exports = readPythonExports(source);
  return exports.isDynamic ? undefined : {names: exports.names, stars: []};
}

function readRValueExports(source: string): ValueExportInput {
  return {names: listRExports(source), stars: []};
}

function readRSharedTypes(
  _source: string,
  _inferred: ReadonlyMap<string, string>,
  shares: readonly SharedName[] | undefined
): ReadonlyMap<string, string> {
  return new Map((shares ?? []).map(share => [share.name, share.type]));
}
