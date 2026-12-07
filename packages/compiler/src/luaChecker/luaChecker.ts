import type {Notebook} from '@typerionlabs/format';
import {R_ONLY} from '@typerionlabs/format/cells';

import {formatLuaDataType} from '#/luaChecker/luaTypes.ts';
import type {LuaType} from '#/luaChecker/luaTypes.ts';
import {LUA_CHECKER_CODE_PREFIX} from '#/runProblems.ts';
import type {SourceProblem} from '#/types/compile.ts';

export type LuaAnalyzer = (input: string) => string;

export type LuaResult = {
  readonly cells: readonly {
    readonly name: string;
    readonly diagnostics: readonly {
      readonly code?: string;
      readonly message: string;
      readonly severity?: number;
      readonly range: {
        readonly start: {readonly line: number; readonly character: number};
        readonly end: {readonly line: number; readonly character: number};
      };
    }[];
    readonly typeGraph?: LuaType;
  }[];
  readonly queries: readonly unknown[];
};

export type LuaStub = {readonly name: string; readonly source: string};

export function analyzeLua(
  analyze: LuaAnalyzer,
  notebook: Notebook,
  queries: readonly unknown[] = [],
  stubs: readonly LuaStub[] = []
): LuaResult {
  const cells = notebook.cells
    .filter(cell => cell.language === 'lua')
    .map(({name, source}) => ({name, source}));
  return JSON.parse(analyze(JSON.stringify({cells, queries, stubs}))) as LuaResult;
}

export function luaSharedTypes(result: LuaResult): ReadonlyMap<string, ReadonlyMap<string, string>> {
  return new Map(
    result.cells.flatMap(cell => {
      if (cell.typeGraph?.kind !== 'record') {
        return [];
      }
      return [
        [
          cell.name,
          new Map(
            cell.typeGraph.fields.map(field => [
              field.name,
              checkHoldsFunction(field.type, new Set()) ? R_ONLY : formatLuaDataType(field.type)
            ])
          )
        ] as const
      ];
    })
  );
}

export function luaProblems(notebook: Notebook, result: LuaResult): readonly SourceProblem[] {
  return result.cells.flatMap(cell => {
    const source = notebook.cells.find(candidate => candidate.name === cell.name)?.source;
    if (source === undefined) {
      return [];
    }
    const lines = source.split('\n');
    const offset = (position: {readonly line: number; readonly character: number}): number | undefined => {
      const line = lines[position.line];
      if (line === undefined || position.character < 0 || !Number.isInteger(position.character)) {
        return undefined;
      }
      const characters = Array.from(line);
      if (position.character > characters.length) {
        return undefined;
      }
      const lineStart = lines.slice(0, position.line).reduce((sum, text) => sum + text.length + 1, 0);
      return lineStart + characters.slice(0, position.character).join('').length;
    };
    const problems = cell.diagnostics.map(diagnostic => {
      const from = offset(diagnostic.range.start);
      const to = offset(diagnostic.range.end);
      return {
        cell: cell.name,
        span: from === undefined || to === undefined ? undefined : {from, to},
        severity: readSeverity(diagnostic),
        code: `${LUA_CHECKER_CODE_PREFIX}${diagnostic.code ?? 'diagnostic'}`,
        message: diagnostic.message.trim()
      };
    });
    // The analyzer's parser can report one syntax error twice at the same place.
    return [
      ...new Map(
        problems.map(problem => [JSON.stringify([problem.span, problem.code, problem.message]), problem])
      ).values()
    ];
  });
}

function readSeverity(
  diagnostic: LuaResult['cells'][number]['diagnostics'][number]
): SourceProblem['severity'] {
  switch (diagnostic.code) {
    case 'assign-type-mismatch':
    case 'param-type-mismatch':
    case 'return-type-mismatch':
    case 'generic-constraint-mismatch':
    case 'cast-type-mismatch':
      return 'error';
  }
  switch (diagnostic.severity) {
    case 1:
      return 'error';
    case 2:
      return 'warning';
    case 4:
      return 'unused';
    default:
      return 'info';
  }
}

export async function loadLuaAnalyzer(bytes: Uint8Array | Response): Promise<LuaAnalyzer> {
  // The analyzer is loaded only when a notebook contains Lua.
  const checker = await import('../vendor/emmylua/checker.js');
  await checker.default({module_or_path: bytes});
  return checker.analyze_cells;
}

/** A table that holds a function, such as a class, stays Lua's as a function does. */
function checkHoldsFunction(type: LuaType, seen: Set<LuaType>): boolean {
  if (seen.has(type)) {
    return false;
  }
  seen.add(type);
  switch (type.kind) {
    case 'function':
      return true;
    case 'union':
      return type.members.some(member => checkHoldsFunction(member, seen));
    case 'array':
      return checkHoldsFunction(type.element, seen);
    case 'record':
      return type.fields.some(field => checkHoldsFunction(field.type, seen));
    default:
      return false;
  }
}
