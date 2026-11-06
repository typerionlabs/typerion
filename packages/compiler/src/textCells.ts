import {listTextPlaceholders} from '@typerionlabs/format/cells';
import type {TextPlaceholder} from '@typerionlabs/format/cells';

/*
 * Types.
 */

type CopiedSegment = {
  readonly typescriptFrom: number;
  readonly typescriptTo: number;
  readonly markdownFrom: number;
};

/*
 * Constants.
 */

const CELL_REFERENCE_PATTERN = /(?<![\w$.])cell\s*\.\s*([A-Za-z_$][\w$]*)/g;

const CELLS_MENTION_PATTERN = /(?<![\w$.])cell(?![\w$])/;

const CELLS_IDENTIFIER = 'cell';

const CELL_MODULE_PREFIX = 'CellModule';

const TEXT_MODULE = 'typerion:text';

const DISPLAY_IMPORT = `import {display} from '${TEXT_MODULE}';\n`;

const PLACEHOLDER_OPEN = '${';

const ARGUMENT_SEPARATOR = ', ';

/**
 * A text cell as a module whose `display(...)` call receives each live value's expression, so they are
 * type-checked and run like any cell's. Only the cells a live value names are imported, so the text
 * reruns only when one of those does.
 */
export function compileTextCell(
  markdown: string,
  cellNamesAbove: readonly string[]
):
  | {
      readonly typescript: string;
      readonly mapOffset: (typescriptOffset: number) => number;
      readonly imports: readonly string[];
    }
  | undefined {
  const placeholders = listTextPlaceholders(markdown);
  if (placeholders.length === 0) {
    return undefined;
  }
  const named = listNamedCells(placeholders, cellNamesAbove);
  const prefix = `${computeCellsHeader(named, cellNamesAbove)}${DISPLAY_IMPORT}display(`;
  let typescriptFrom = prefix.length - ARGUMENT_SEPARATOR.length;
  const segments = placeholders.map((placeholder): CopiedSegment => {
    typescriptFrom += ARGUMENT_SEPARATOR.length;
    const segment = {
      typescriptFrom,
      typescriptTo: typescriptFrom + placeholder.expression.length,
      markdownFrom: placeholder.from + PLACEHOLDER_OPEN.length
    };
    typescriptFrom = segment.typescriptTo;
    return segment;
  });
  const expressions = placeholders.map(placeholder => placeholder.expression).join(ARGUMENT_SEPARATOR);
  return {
    typescript: `${prefix}${expressions});\n`,
    mapOffset: offset => mapToMarkdown(segments, offset),
    imports: [TEXT_MODULE, ...[...(named ?? [])].map(name => `cell:${name}`)]
  };
}

/*
 * Helpers.
 */

function computeCellProperty(cellName: string): string {
  return cellName.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()).replaceAll('-', '_');
}

/** The cells above that a live value names as `cell.<name>`, or none when no live value names `cell`. */
function listNamedCells(
  placeholders: readonly TextPlaceholder[],
  cellNamesAbove: readonly string[]
): ReadonlySet<string> | undefined {
  if (!placeholders.some(placeholder => CELLS_MENTION_PATTERN.test(placeholder.expression))) {
    return undefined;
  }
  return new Set(
    placeholders.flatMap(placeholder =>
      [...placeholder.expression.matchAll(CELL_REFERENCE_PATTERN)].flatMap(match => {
        const name = cellNamesAbove.find(candidate => computeCellProperty(candidate) === match[1]);
        return name === undefined ? [] : [name];
      })
    )
  );
}

function computeCellsHeader(
  named: ReadonlySet<string> | undefined,
  cellNamesAbove: readonly string[]
): string {
  if (named === undefined) {
    return '';
  }
  const imports = cellNamesAbove.flatMap((name, index) =>
    named.has(name) ? [`import * as ${CELL_MODULE_PREFIX}${index} from 'cell:${name}';\n`] : []
  );
  const type = cellNamesAbove
    .map(name => `readonly ${computeCellProperty(name)}: typeof import('cell:${name}')`)
    .join('; ');
  const value = cellNamesAbove
    .flatMap((name, index) =>
      named.has(name) ? [`${computeCellProperty(name)}: ${CELL_MODULE_PREFIX}${index}`] : []
    )
    .join(', ');
  return `${imports.join('')}const ${CELLS_IDENTIFIER} = {${value}} as unknown as {${type}};\n`;
}

/** Code the author never wrote maps to the start of the nearest copied stretch before it. */
function mapToMarkdown(segments: readonly CopiedSegment[], typescriptOffset: number): number {
  const before = segments.findLast(segment => segment.typescriptFrom <= typescriptOffset);
  if (before === undefined) {
    return segments[0]?.markdownFrom ?? 0;
  }
  if (typescriptOffset > before.typescriptTo) {
    return before.markdownFrom;
  }
  return before.markdownFrom + (typescriptOffset - before.typescriptFrom);
}
