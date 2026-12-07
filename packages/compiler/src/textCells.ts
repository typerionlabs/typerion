import {listTextExpressionSpans, listTextPlaceholders} from '@typerionlabs/format/cells';

import {RESERVED_PREFIX} from '#/emittedJavaScript.ts';
import {describeUnsharedName} from '#/shareHints.ts';
import type {CellSpan} from '#/types/language.ts';

/*
 * Types.
 */

/** One verbatim expression shared by its Markdown source and generated module. */
export type TextSourceSegment = {
  readonly typescriptFrom: number;
  readonly typescriptTo: number;
  readonly markdownFrom: number;
  readonly path: string | undefined;
};

type TextExpression = {readonly expression: string; readonly from: number};

/*
 * Constants.
 */

const CELL_REFERENCE_PATTERN = /(?<![\w$.])cell\s*\.\s*([A-Za-z_$][\w$]*)/g;

const CELLS_MENTION_PATTERN = /(?<![\w$.])cell(?![\w$])/;

const CELLS_IDENTIFIER = 'cell';

const CELL_MODULE_PREFIX = 'CellModule';

const TEXT_MODULE = 'typerion:text';

const TEXT_FILE_EXTENSION = '.ts';

const DISPLAY_IMPORT = `import {display} from '${TEXT_MODULE}';\n`;

/** Query helpers use reserved identifiers so authored local names remain available to completion. */
const QUERY_CELL_MODULE_PREFIX = `${RESERVED_PREFIX}CellModule`;

const QUERY_DISPLAY_IDENTIFIER = `${RESERVED_PREFIX}Display`;

const QUERY_DISPLAY_IMPORT = `import {display as ${QUERY_DISPLAY_IDENTIFIER}} from '${TEXT_MODULE}';\n`;

const PLACEHOLDER_OPEN = '${';

/** TypeScript's message for a live value naming a cell or a value the text cell can't read. */
const MISSING_PROPERTY_PATTERN = /^Property '([^']+)' does not exist on type '(.*)'\.?$/s;

/** The type of one cell's module, as TypeScript names it in a message. */
const CELL_MODULE_TYPE_PATTERN = /^typeof import\("[^"]*\/cells\/([^"]+)"\)$/;

const ARGUMENT_SEPARATOR = ', ';

/**
 * A text cell as a module whose `display(...)` call receives each live value's expression, so they are
 * type-checked and run like any cell's. Only the cells a live value names are imported, so the text
 * reruns only when one of those does.
 * Query scope stays independent of the caret so native completion items remain resolvable.
 */
export function compileTextCell(
  markdown: string,
  cellNamesAbove: readonly string[],
  purpose: 'execution' | 'query' = 'execution',
  path?: string
):
  | {
      readonly typescript: string;
      readonly mapOffset: (typescriptOffset: number) => number;
      readonly mapping: readonly TextSourceSegment[];
      readonly imports: readonly string[];
      readonly additionalFiles: ReadonlyMap<string, string> | undefined;
    }
  | undefined {
  if (purpose === 'query') {
    return compileTextQuery(markdown, cellNamesAbove, path);
  }
  const placeholders = listTextPlaceholders(markdown);
  if (placeholders.length === 0) {
    return undefined;
  }
  const named = listNamedCells(placeholders, cellNamesAbove);
  const prefix = `${computeCellsHeader(named, cellNamesAbove, 'execution')}${DISPLAY_IMPORT}display(`;
  const source = computeTextSource(placeholders, prefix, PLACEHOLDER_OPEN.length, undefined);
  return {
    typescript: source.typescript,
    mapOffset: offset => mapToMarkdown(source.mapping, offset, undefined),
    mapping: source.mapping,
    additionalFiles: undefined,
    imports: [TEXT_MODULE, ...[...(named ?? [])].map(name => `cell:${name}`)]
  };
}

/*
 * Helpers.
 */

/** The sentence for a read of a cell below the reader, worded for any language. */
export function describeCellBelow(cellName: string): string {
  return `Cell \`${cellName}\` is below this one. A cell imports only the cells above it.`;
}

/**
 * The author's sentence for a live value that names a cell no cell above holds, or a value its cell
 * doesn't share, or `undefined` for any other message. `describeUnshared` words the share by the
 * owner's language, and holds every code cell in the notebook.
 */
export function describeTextReference(
  message: string,
  describeUnshared: ReadonlyMap<string, (value: string) => string>
): string | undefined {
  const [, property, type] = MISSING_PROPERTY_PATTERN.exec(message) ?? [];
  if (property === undefined || type === undefined) {
    return undefined;
  }
  const owner = CELL_MODULE_TYPE_PATTERN.exec(type)?.[1];
  if (owner !== undefined) {
    return describeUnshared.get(owner)?.(property) ?? describeUnsharedName(owner, property);
  }
  if (!type.startsWith('{')) {
    return undefined;
  }
  const below = [...describeUnshared.keys()].find(name => computeCellProperty(name) === property);
  if (below !== undefined) {
    return describeCellBelow(below);
  }
  return `No cell above this one is named \`${property}\`.`;
}

/** A caret maps only inside a real expression, including either edge of an empty value. */
export function mapMarkdownPoint(
  segments: readonly TextSourceSegment[],
  markdownOffset: number
): {readonly offset: number; readonly path: string | undefined} | undefined {
  const segment = segments.find(candidate => {
    const length = candidate.typescriptTo - candidate.typescriptFrom;
    return markdownOffset >= candidate.markdownFrom && markdownOffset <= candidate.markdownFrom + length;
  });
  return segment === undefined
    ? undefined
    : {offset: segment.typescriptFrom + markdownOffset - segment.markdownFrom, path: segment.path};
}

/** Generated scaffolding has no authored span, even when it spells the same word. */
export function mapTextSpan(
  segments: readonly TextSourceSegment[],
  span: CellSpan,
  path: string | undefined
): CellSpan | undefined {
  const segment = segments.find(
    candidate =>
      (candidate.path === undefined || candidate.path === path) &&
      span.from >= candidate.typescriptFrom &&
      span.to <= candidate.typescriptTo
  );
  if (segment === undefined || span.to < span.from) {
    return undefined;
  }
  const from = segment.markdownFrom + span.from - segment.typescriptFrom;
  return {from, to: from + span.to - span.from};
}

/** Editing fragments cannot lend a string, comment or template's lexical state to executing values. */
function compileTextQuery(
  markdown: string,
  cellNamesAbove: readonly string[],
  path: string | undefined
): ReturnType<typeof compileTextCell> {
  if (path === undefined) {
    throw new Error('A Markdown query needs its notebook cell path.');
  }
  const expressions = readTextQueryExpressions(markdown, cellNamesAbove);
  if (expressions === undefined) {
    return undefined;
  }
  const {complete, unfinished, named} = expressions;
  const prefix = `${computeCellsHeader(named, cellNamesAbove, 'query')}${QUERY_DISPLAY_IMPORT}${QUERY_DISPLAY_IDENTIFIER}(`;
  const primary = computeTextSource(complete.length > 0 ? complete : unfinished.slice(0, 1), prefix, 0, path);
  const directory = path.slice(0, -TEXT_FILE_EXTENSION.length);
  let additionalFiles: Map<string, string> | undefined;
  let index = 0;
  for (const expression of unfinished) {
    const fragmentIndex = index;
    index += 1;
    if (complete.length === 0 && fragmentIndex === 0) {
      continue;
    }
    const fragmentPath = `${directory}/unfinished-${fragmentIndex}${TEXT_FILE_EXTENSION}`;
    const fragment = computeTextSource([expression], prefix, 0, fragmentPath);
    additionalFiles ??= new Map();
    additionalFiles.set(fragmentPath, fragment.typescript);
    primary.mapping.push(...fragment.mapping);
  }
  return {
    typescript: primary.typescript,
    mapOffset: offset => mapToMarkdown(primary.mapping, offset, path),
    mapping: primary.mapping,
    additionalFiles,
    imports: [TEXT_MODULE, ...[...(named ?? [])].map(name => `cell:${name}`)]
  };
}

function readTextQueryExpressions(markdown: string, cellNamesAbove: readonly string[]) {
  const spans = listTextExpressionSpans(markdown);
  if (spans.length === 0) {
    return undefined;
  }
  const complete: TextExpression[] = [];
  const unfinished: TextExpression[] = [];
  let named: Set<string> | undefined;
  for (const span of spans) {
    const expression = {expression: markdown.slice(span.from, span.to), from: span.from};
    named = collectNamedCells(expression.expression, cellNamesAbove, named);
    if (markdown[span.to] === '}') {
      complete.push(expression);
    } else {
      unfinished.push(expression);
    }
  }
  return {complete, unfinished, named};
}

function computeTextSource(
  expressions: readonly TextExpression[],
  prefix: string,
  markdownShift: number,
  path: string | undefined
): {readonly typescript: string; readonly mapping: TextSourceSegment[]} {
  let typescriptFrom = prefix.length - ARGUMENT_SEPARATOR.length;
  const mapping = expressions.map((expression): TextSourceSegment => {
    typescriptFrom += ARGUMENT_SEPARATOR.length;
    const segment = {
      typescriptFrom,
      typescriptTo: typescriptFrom + expression.expression.length,
      markdownFrom: expression.from + markdownShift,
      path
    };
    typescriptFrom = segment.typescriptTo;
    return segment;
  });
  const text = expressions.map(expression => expression.expression).join(ARGUMENT_SEPARATOR);
  return {typescript: `${prefix}${text});\n`, mapping};
}

function computeCellProperty(cellName: string): string {
  return cellName.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()).replaceAll('-', '_');
}

/** The cells above that a live value names as `cell.<name>`, or none when no live value names `cell`. */
function listNamedCells(
  placeholders: readonly {readonly expression: string}[],
  cellNamesAbove: readonly string[]
): ReadonlySet<string> | undefined {
  let named: Set<string> | undefined;
  for (const placeholder of placeholders) {
    named = collectNamedCells(placeholder.expression, cellNamesAbove, named);
  }
  return named;
}

/** @sideEffect Extends `named` with the expression's referenced cells. */
function collectNamedCells(
  expression: string,
  cellNamesAbove: readonly string[],
  named: Set<string> | undefined
): Set<string> | undefined {
  if (!CELLS_MENTION_PATTERN.test(expression)) {
    return named;
  }
  const found = named ?? new Set<string>();
  for (const match of expression.matchAll(CELL_REFERENCE_PATTERN)) {
    const name = cellNamesAbove.find(candidate => computeCellProperty(candidate) === match[1]);
    if (name !== undefined) {
      found.add(name);
    }
  }
  return found;
}

function computeCellsHeader(
  named: ReadonlySet<string> | undefined,
  cellNamesAbove: readonly string[],
  purpose: 'execution' | 'query'
): string {
  if (named === undefined && purpose === 'execution') {
    return '';
  }
  const modulePrefix = purpose === 'query' ? QUERY_CELL_MODULE_PREFIX : CELL_MODULE_PREFIX;
  const imports = cellNamesAbove.flatMap((name, index) =>
    named?.has(name) === true ? [`import * as ${modulePrefix}${index} from 'cell:${name}';\n`] : []
  );
  const type = cellNamesAbove
    .map(name => `readonly ${computeCellProperty(name)}: typeof import('cell:${name}')`)
    .join('; ');
  const value = cellNamesAbove
    .flatMap((name, index) =>
      named?.has(name) === true ? [`${computeCellProperty(name)}: ${modulePrefix}${index}`] : []
    )
    .join(', ');
  return `${imports.join('')}const ${CELLS_IDENTIFIER} = {${value}} as unknown as {${type}};\n`;
}

/** Code the author never wrote maps to the start of the nearest copied stretch before it. */
function mapToMarkdown(
  segments: readonly TextSourceSegment[],
  typescriptOffset: number,
  path: string | undefined
): number {
  const before = segments.findLast(
    segment => segment.path === path && segment.typescriptFrom <= typescriptOffset
  );
  if (before === undefined) {
    return segments.find(segment => segment.path === path)?.markdownFrom ?? 0;
  }
  if (typescriptOffset > before.typescriptTo) {
    return before.markdownFrom;
  }
  return before.markdownFrom + (typescriptOffset - before.typescriptFrom);
}
