import type {CellSpan, TypeScriptPosition, TypeScriptRange} from '#/types/language.ts';

/*
 * Constants.
 */

const IDENTIFIER_PATTERN = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

const WORD_BEFORE = /[\p{L}\p{N}_$]*$/u;

const WORD_AFTER = /^[\p{L}\p{N}_$]*/u;

/*
 * Helpers.
 */

export function computePosition(source: string, offset: number): TypeScriptPosition {
  const clamped = Math.min(Math.max(offset, 0), source.length);
  // `lastIndexOf` reads a negative start as 0, which would find a line break at the offset itself.
  const lineStart = clamped === 0 ? 0 : source.lastIndexOf('\n', clamped - 1) + 1;
  return {line: source.slice(0, lineStart).split('\n').length - 1, character: clamped - lineStart};
}

export function computeOffset(source: string, position: TypeScriptPosition): number {
  const lines = source.split('\n');
  const lineIndex = Math.min(Math.max(position.line, 0), lines.length - 1);
  const lineStart = lines.slice(0, lineIndex).reduce((total, line) => total + line.length + 1, 0);
  return lineStart + Math.min(Math.max(position.character, 0), lines[lineIndex]?.length ?? 0);
}

export function computeSpan(source: string, range: TypeScriptRange): CellSpan {
  return {from: computeOffset(source, range.start), to: computeOffset(source, range.end)};
}

/** Where the identifier characters before `offset` start, which typing a name extends. */
export function computeWordStart(source: string, offset: number): number {
  return offset - (WORD_BEFORE.exec(source.slice(0, offset))?.[0].length ?? 0);
}

/** The whole name `offset` touches, or `undefined` when it touches none. */
export function readWordAt(source: string, offset: number): string | undefined {
  const from = computeWordStart(source, offset);
  const to = offset + (WORD_AFTER.exec(source.slice(offset))?.[0].length ?? 0);
  const name = source.slice(from, to);
  return IDENTIFIER_PATTERN.test(name) ? name : undefined;
}

export function readIdentifier(source: string, range: TypeScriptRange): string | undefined {
  const {from, to} = computeSpan(source, range);
  const name = source.slice(from, to);
  return IDENTIFIER_PATTERN.test(name) ? name : undefined;
}
