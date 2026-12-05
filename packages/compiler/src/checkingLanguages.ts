import {parser as typeScriptParser} from '@lezer/javascript';
import type {SharedName} from '@typerionlabs/format';
import {
  listRExportPositions,
  listRExports,
  listTypeScriptImports,
  readPythonExports,
  readLuaExports,
  listLuaExportPositions
} from '@typerionlabs/format/cells';
import type {CellLanguage} from '@typerionlabs/format/languages';

import type {EmittedModule} from '#/emittedJavaScript.ts';
import {narrowPythonChoiceTypes} from '#/pythonChecker/pythonChoiceTypes.ts';
import {describeUnsharedValue} from '#/shareHints.ts';
import type {LanguageFeature} from '#/types/checker.ts';
import type {CellSpan} from '#/types/language.ts';

/*
 * Types.
 */

export type {LanguageFeature};

type QuestionBackend = 'typescript' | 'python' | 'lua' | 'r' | 'r-editor' | 'sql' | 'sqlCatalog';

type CheckingLanguage = {
  readonly checker: 'typescript' | 'python' | 'lua' | 'r-parser' | 'duckdb' | undefined;
  readonly features: {
    readonly [Feature in LanguageFeature]:
      | Exclude<QuestionBackend, 'r' | 'r-editor' | 'sqlCatalog'>
      | (Feature extends 'definition' ? 'r' : never)
      | (Feature extends 'complete' ? 'sqlCatalog' : never)
      | (Feature extends 'hover' | 'complete' | 'resolveCompletion' | 'signatureHelp' ? 'r-editor' : never)
      | undefined;
  };
  readonly readExports:
    | ((
        source: string,
        module: EmittedModule | undefined
      ) => ValueExportInput | undefined | Promise<ValueExportInput | undefined>)
    | undefined;
  readonly declarations:
    | {
        readonly language: 'py' | 'r' | 'lua';
        readonly origin: 'checked' | 'recorded';
        readonly notebookCodeReason: string;
        readonly readSourcePositions:
          | ((source: string) => ReadonlyMap<string, CellSpan> | undefined)
          | undefined;
        readonly describeCodeImport: (name: string, owner: string) => string;
        readonly shareFix:
          | {
              readonly writeTitle: (owner: string, name: string) => string;
              readonly describeUnsharedValue: (owner: string, name: string) => string;
            }
          | undefined;
        readonly readTypes: (
          source: string,
          inferred: ReadonlyMap<string, string>,
          shares: readonly SharedName[] | undefined
        ) => ReadonlyMap<string, string>;
      }
    | undefined;
  readonly packageResolver: 'npm' | 'pypi' | 'cran' | 'luarocks' | undefined;
  readonly readSourceImports: typeof listTypeScriptImports | undefined;
  readonly readRenameExports:
    | ((
        source: string
      ) =>
        | readonly {readonly name: string; readonly from: number; readonly to: number}[]
        | Promise<readonly {readonly name: string; readonly from: number; readonly to: number}[]>)
    | undefined;
  readonly describeRenameRefusal: ((owner: string, name: string) => string) | undefined;
  readonly frameCompletion: 'py' | 'r' | undefined;
  readonly renameRefusal: string | undefined;
};

export type ValueExportInput = {
  readonly names: readonly string[];
  readonly stars: readonly string[];
};

/*
 * Constants.
 */

/**
 * A bare name in R can be a data frame's column, as in `filter(df, mass > 1)`, so a rename could change
 * code that means something else.
 */
const R_RENAME_REFUSAL =
  'R names can’t be renamed, since a name in R can also be a column. A cell can be renamed by its name.';

export const CHECKING_LANGUAGES = {
  ts: {
    frameCompletion: undefined,
    renameRefusal: undefined,
    checker: 'typescript',
    readSourceImports: listTypeScriptImports,
    readRenameExports: listTypeScriptExports,
    describeRenameRefusal: undefined,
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
    frameCompletion: 'py',
    renameRefusal: undefined,
    checker: 'python',
    readSourceImports: undefined,
    readRenameExports: undefined,
    describeRenameRefusal: undefined,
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
    declarations: {
      language: 'py',
      notebookCodeReason:
        'is Python code, such as a function or a class, and only data crosses between Python and TypeScript. Import a value it shares instead, or call it from a Python cell.',
      origin: 'checked',
      readTypes: narrowPythonChoiceTypes,
      readSourcePositions: undefined,
      describeCodeImport: describePythonCodeImport,
      shareFix: {
        writeTitle: writePythonShareFixTitle,
        describeUnsharedValue: describePythonUnsharedValue
      }
    },
    packageResolver: 'pypi'
  },
  lua: {
    frameCompletion: undefined,
    renameRefusal: undefined,
    checker: 'lua',
    readSourceImports: undefined,
    readRenameExports: listLuaExportPositions,
    describeRenameRefusal: undefined,
    features: {
      definition: 'lua',
      references: 'lua',
      rename: 'lua',
      hover: 'lua',
      complete: 'lua',
      resolveCompletion: undefined, // Lua completions already contain their details.
      signatureHelp: undefined // The analyzer adapter does not expose signature help.
    },
    readExports: async (source: string) => {
      const exports = await readLuaExports(source);
      return exports.isDynamic ? undefined : {names: exports.names, stars: []};
    },
    declarations: {
      language: 'lua',
      notebookCodeReason:
        'is Lua code, such as a function, and only data crosses between Lua and other languages.',
      origin: 'checked',
      readTypes: (_source: string, inferred: ReadonlyMap<string, string>) => inferred,
      readSourcePositions: undefined,
      describeCodeImport: (name: string, owner: string) =>
        `\`${name}\` in cell \`${owner}\` is Lua code and cannot cross languages.`,
      shareFix: undefined
    },
    packageResolver: 'luarocks'
  },
  r: {
    frameCompletion: 'r',
    renameRefusal: R_RENAME_REFUSAL,
    checker: 'r-parser',
    readSourceImports: undefined,
    readRenameExports: undefined,
    describeRenameRefusal: describeRRenameRefusal,
    features: {
      definition: 'r',
      references: undefined,
      rename: undefined,
      hover: 'r-editor',
      complete: 'r-editor',
      resolveCompletion: 'r-editor',
      signatureHelp: 'r-editor'
    },
    readExports: readRValueExports,
    declarations: {
      language: 'r',
      notebookCodeReason:
        'is R code or an R object, such as a function or a model, and only data crosses between R and TypeScript. Import a value it shares instead, or call it from an R cell.',
      origin: 'recorded',
      readTypes: readRSharedTypes,
      readSourcePositions: listRExportPositions,
      describeCodeImport: describeRCodeImport,
      shareFix: undefined
    },
    packageResolver: 'cran'
  },
  sql: {
    frameCompletion: undefined,
    renameRefusal: undefined,
    checker: 'duckdb',
    readSourceImports: undefined,
    readRenameExports: undefined,
    describeRenameRefusal: undefined,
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
    frameCompletion: undefined,
    renameRefusal: undefined,
    checker: 'typescript',
    readSourceImports: undefined,
    readRenameExports: undefined,
    describeRenameRefusal: undefined,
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
    frameCompletion: undefined,
    renameRefusal: undefined,
    checker: 'typescript',
    readSourceImports: undefined,
    readRenameExports: undefined,
    describeRenameRefusal: undefined,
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

/** Routes session-backed features without importing the editor adapter into a checker. */
export function readLanguageFeatureRoute(
  language: CellLanguage | undefined,
  feature: LanguageFeature
): 'checker' | 'r-editor' | undefined {
  const backend = language === undefined ? undefined : CHECKING_LANGUAGES[language].features[feature];
  switch (backend) {
    case 'r-editor':
      return 'r-editor';
    case 'typescript':
    case 'python':
    case 'lua':
    case 'r':
    case 'sql':
    case 'sqlCatalog':
      return 'checker';
    case undefined:
      return undefined;
    default:
      throw new Error(`Unknown feature backend: ${String(backend satisfies never)}`);
  }
}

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

/** Public value names, kept distinct from the locals an export aliases. */
function listTypeScriptExports(source: string): readonly {name: string; from: number; to: number}[] {
  const root = typeScriptParser.configure({dialect: 'ts'}).parse(source).topNode;
  const exports: {name: string; from: number; to: number}[] = [];
  for (let statement = root.firstChild; statement !== null; statement = statement.nextSibling) {
    if (statement.name !== 'ExportDeclaration') {
      continue;
    }
    const group = statement.getChild('ExportGroup');
    if (group !== null) {
      for (let entry = group.firstChild; entry !== null; entry = entry.nextSibling) {
        if (entry.name === 'VariableName' && entry.nextSibling?.name !== 'as') {
          exports.push({name: source.slice(entry.from, entry.to), from: entry.from, to: entry.to});
        }
      }
      continue;
    }
    statement.toTree().iterate({
      enter(node) {
        if (node.name === 'Block' || node.name === 'ParamList' || node.name.endsWith('Expression')) {
          return false;
        }
        if (node.name === 'VariableDefinition') {
          const from = statement.from + node.from;
          const to = statement.from + node.to;
          exports.push({name: source.slice(from, to), from, to});
        }
      }
    });
  }
  return exports;
}

function describePythonCodeImport(name: string, owner: string): string {
  return `\`${name}\` in ${owner} is Python code, such as a function or a class, and only data crosses between Python and TypeScript cells. Share what it computes instead.`;
}

function describeRCodeImport(name: string, owner: string): string {
  return `\`${name}\` in ${owner} is R code or an R object, such as a function or a model, and only data crosses between R and other cells. Share what it computes instead.`;
}

function writePythonShareFixTitle(owner: string, name: string): string {
  return `Add ${name} to __all__ in ${owner}`;
}

function describePythonUnsharedValue(owner: string, name: string): string {
  return describeUnsharedValue(owner, name, 'py');
}

function describeRRenameRefusal(owner: string, name: string): string {
  return `\`${name}\` is named in R cell \`${owner}\`, and R names can’t be renamed, since a name in R can also be a column.`;
}
