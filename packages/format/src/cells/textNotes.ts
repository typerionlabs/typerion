/*
 * Constants.
 */

const NOTE_DEFINITION_PATTERN = /\[\^([^\]\s^]+)\]:[ \t]*/y;

/*
 * Helpers.
 */

/** Container-adjusted Markdown cursors must not turn nested labels into root definitions. */
export function matchNoteDefinition(source: string, lineStart: number): RegExpExecArray | null {
  if (lineStart !== 0 && source[lineStart - 1] !== '\n') {
    return null;
  }
  NOTE_DEFINITION_PATTERN.lastIndex = lineStart;
  return NOTE_DEFINITION_PATTERN.exec(source);
}

export function findNoteDefinitionEnd(source: string, lineStart: number): number | undefined {
  const definition = matchNoteDefinition(source, lineStart);
  if (definition === null) {
    return undefined;
  }
  let lineEnd = source.indexOf('\n', lineStart + definition[0].length);
  while (lineEnd !== -1) {
    const nextStart = lineEnd + 1;
    const nextEnd = source.indexOf('\n', nextStart);
    const nextLine = source.slice(nextStart, nextEnd === -1 ? source.length : nextEnd);
    NOTE_DEFINITION_PATTERN.lastIndex = nextStart;
    if (nextLine.trim() === '' || NOTE_DEFINITION_PATTERN.test(source)) {
      return nextStart;
    }
    lineEnd = nextEnd;
  }
  return source.length;
}
