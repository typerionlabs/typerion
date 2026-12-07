import type {Notebook} from '@typerionlabs/format';
import {R_ONLY} from '@typerionlabs/format/cells';
import * as v from 'valibot';

import {CHECK_UNAVAILABLE} from '#/checkUnavailable.ts';
import {formatLuaDataType} from '#/luaChecker/luaTypes.ts';
import type {LuaType} from '#/luaChecker/luaTypes.ts';
import {CHECKER_CODES} from '#/runProblems.ts';
import type {SourceProblem} from '#/types/compile.ts';

/*
 * Types.
 */

export type LuaAnalyzer = (input: string) => string;

/**
 * What the analyzer answered, parsed. A cell whose answer is malformed is listed in `unavailable`, and a
 * malformed query answer is `undefined`, so each reads as nothing found.
 */
export type LuaResult = {
  readonly cells: readonly LuaCellAnswer[];
  readonly unavailable: readonly string[];
  readonly queries: readonly (LuaQueryAnswer | undefined)[];
};

export type LuaStub = {readonly name: string; readonly source: string};

/*
 * Constants.
 */

const UNAVAILABLE_CODE = `${CHECKER_CODES.lua.prefix}check-unavailable` as const;

/*
 * Schemas.
 */

const positionSchema = v.object({line: v.number(), character: v.number()});

const diagnosticSchema = v.object({
  code: v.optional(v.string()),
  message: v.string(),
  severity: v.optional(v.number()),
  range: v.object({start: positionSchema, end: positionSchema})
});

const typeGraphSchema: v.GenericSchema<LuaType> = v.variant('kind', [
  v.object({
    kind: v.picklist([
      'nil',
      'boolean',
      'string',
      'number',
      'numeric',
      'integer',
      'bigint',
      'unknown',
      'function'
    ])
  }),
  v.object({kind: v.literal('union'), members: v.array(v.lazy(() => typeGraphSchema))}),
  v.object({kind: v.literal('array'), element: v.lazy(() => typeGraphSchema)}),
  v.object({
    kind: v.literal('record'),
    fields: v.array(
      v.object({name: v.string(), type: v.lazy(() => typeGraphSchema), optional: v.optional(v.boolean())})
    )
  }),
  v.object({
    kind: v.literal('codec'),
    name: v.picklist(['null', 'date', 'calendar', 'bytes', 'rows', 'file'])
  })
]);

const cellAnswerSchema = v.object({
  name: v.string(),
  diagnostics: v.pipe(
    v.nullable(v.array(diagnosticSchema)),
    v.transform(diagnostics => diagnostics ?? [])
  ),
  typeGraph: readNullAsAbsent(typeGraphSchema)
});

const locationSchema = v.object({uri: v.pipe(v.string(), v.url()), from: v.number(), to: v.number()});

const hoverSchema = v.object({display: v.string()});

const completionMemberSchema = v.object({
  name: v.string(),
  type: v.string(),
  documentation: readNullAsAbsent(v.string()),
  module: v.optional(v.string())
});

const signatureHelpSchema = v.object({
  signatures: v.array(
    v.pipe(
      v.object({
        label: v.string(),
        parameters: v.array(v.object({from: v.number(), to: v.number()})),
        documentation: v.optional(v.string()),
        activeParameter: v.optional(v.number())
      }),
      v.transform(signature => ({
        label: signature.label,
        parameters: signature.parameters,
        documentation: signature.documentation,
        activeParameter: signature.activeParameter
      }))
    )
  ),
  activeSignature: v.number()
});

const renameEditSchema = v.object({...locationSchema.entries, insert: v.string()});

/** One query's answer. A signature query and a query at no token answer only some of these parts. */
const queryAnswerSchema = v.object({
  token: v.optional(v.string()),
  token_range: v.optional(locationSchema),
  decl: v.optional(v.string()),
  member: v.optional(v.boolean()),
  dynamic_keys: v.optional(v.boolean()),
  hover: readNullAsAbsent(hoverSchema),
  completion: v.optional(v.array(completionMemberSchema)),
  autoImports: v.optional(v.array(completionMemberSchema)),
  signatureHelp: readNullAsAbsent(signatureHelpSchema),
  definition: readNullAsAbsent(locationSchema),
  references: v.optional(v.array(locationSchema)),
  rename: v.optional(v.array(renameEditSchema))
});

const answerSchema = v.object({cells: v.array(v.unknown()), queries: v.array(v.unknown())});

/*
 * Inferred types.
 */

export type LuaCellAnswer = v.InferOutput<typeof cellAnswerSchema>;

export type LuaQueryAnswer = v.InferOutput<typeof queryAnswerSchema>;

export function analyzeLua(
  analyze: LuaAnalyzer,
  notebook: Notebook,
  queries: readonly unknown[] = [],
  stubs: readonly LuaStub[] = []
): LuaResult {
  const cells = notebook.cells
    .filter(cell => cell.language === 'lua')
    .map(({name, source}) => ({name, source}));
  return runLuaAnalyzer(analyze, cells, queries, stubs);
}

/**
 * Asks the analyzer and parses its answer, the one place that answer enters TypeScript.
 * @sideEffect Runs the analyzer.
 */
export function runLuaAnalyzer(
  analyze: LuaAnalyzer,
  cells: readonly {readonly name: string; readonly source: string}[],
  queries: readonly unknown[],
  stubs: readonly LuaStub[] = []
): LuaResult {
  const answer = v.safeParse(answerSchema, readJson(analyze(JSON.stringify({cells, queries, stubs}))));
  if (!answer.success) {
    return {cells: [], unavailable: cells.map(cell => cell.name), queries: queries.map(() => undefined)};
  }
  // The analyzer answers each cell and query in the order it was asked.
  const parsedCells = cells.map((cell, index) => {
    const parsed = v.safeParse(cellAnswerSchema, answer.output.cells[index]);
    return parsed.success && parsed.output.name === cell.name ? parsed.output : undefined;
  });
  return {
    cells: parsedCells.filter(cell => cell !== undefined),
    unavailable: cells.filter((_, index) => parsedCells[index] === undefined).map(cell => cell.name),
    queries: queries.map((_, index) => {
      const parsed = v.safeParse(queryAnswerSchema, answer.output.queries[index]);
      return parsed.success ? parsed.output : undefined;
    })
  };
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
  const unavailable = result.unavailable.map(cell => ({
    cell,
    span: undefined,
    severity: 'info' as const,
    code: UNAVAILABLE_CODE,
    message: CHECK_UNAVAILABLE
  }));
  const checked = result.cells.flatMap(cell => {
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
        code: `${CHECKER_CODES.lua.prefix}${diagnostic.code ?? 'diagnostic'}` as const,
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
  return [...unavailable, ...checked];
}

export async function loadLuaAnalyzer(bytes: Uint8Array | Response): Promise<LuaAnalyzer> {
  // The analyzer is loaded only when a notebook contains Lua.
  const checker = await import('../vendor/emmylua/checker.js');
  await checker.default({module_or_path: bytes});
  return checker.analyze_cells;
}

/*
 * Helpers.
 */

function readSeverity(diagnostic: LuaCellAnswer['diagnostics'][number]): SourceProblem['severity'] {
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

/** The analyzer writes `null` for a part it found nothing for, such as a hover over a brace. */
function readNullAsAbsent<TSchema extends v.GenericSchema>(schema: TSchema) {
  return v.pipe(
    v.optional(v.nullable(schema)),
    v.transform(part => part ?? undefined)
  );
}

/** Malformed text reads as `undefined`, which no answer schema accepts. */
function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
