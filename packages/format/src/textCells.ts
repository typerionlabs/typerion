import {keepUnread, readBraces, readReadParts} from '#/attributes.ts';
import type {Braces} from '#/attributes.ts';
import type {TextCell} from '#/types/notebook.ts';

/*
 * Types.
 */

export type Marker = {readonly name: string; readonly braces: Braces};

export type TextCellFields = Pick<TextCell, 'read' | 'classes' | 'attributes'>;

/*
 * Constants.
 */

/** `<!-- cell intro -->` or `<!-- cell intro {read=output} -->`, as a top-level HTML block. */
const MARKER_PATTERN = /^<!-- cell (\S+)(?: \{(.*)\})? -->\s*$/;

const UNMARKED_TEXT_NAME = 'text';

export const UNMARKED_TEXT_FIELDS: TextCellFields = {read: undefined, classes: [], attributes: []};

/*
 * Helpers.
 */

/** The marker an HTML block is, or `undefined` for an ordinary comment or other HTML. */
export function readMarker(htmlBlock: string): Marker | undefined {
  const match = MARKER_PATTERN.exec(htmlBlock);
  if (match === null) {
    return undefined;
  }
  return {name: match[1] ?? '', braces: readBraces(match[2] ?? '')};
}

export function readMarkerFields(braces: Braces, line: number): TextCellFields {
  return {
    read: readReadParts(braces.attributes, line),
    // A `#name` in a marker's braces is ignored, since the marker names the cell.
    classes: braces.classes,
    attributes: keepUnread(braces.attributes, 'md')
  };
}

/** Numbers from `text-2` when `text` is taken, so an explicit name never collides with this one. */
export function computeUnmarkedTextName(taken: ReadonlySet<string>): string {
  if (!taken.has(UNMARKED_TEXT_NAME)) {
    return UNMARKED_TEXT_NAME;
  }
  for (let count = 2; ; count += 1) {
    const name = `${UNMARKED_TEXT_NAME}-${count}`;
    if (!taken.has(name)) {
      return name;
    }
  }
}

export function computeTextSource(lines: readonly string[], from: number, to: number): string {
  return lines.slice(from, to).join('\n').trimEnd();
}
