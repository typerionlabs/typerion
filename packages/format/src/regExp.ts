/** Every character a regular expression reads as syntax rather than as itself. */
const REGEXP_SYNTAX = /[.*+?^${}()|[\]\\]/g;

/** `text` as a pattern that matches it literally, in a regular expression with or without the `u` flag. */
export function escapeRegExp(text: string): string {
  return text.replaceAll(REGEXP_SYNTAX, String.raw`\$&`);
}
