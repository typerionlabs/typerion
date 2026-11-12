/*
 * Constants.
 */

/** Long enough for any real package name, version or address, short enough to read in one line. */
const MAX_QUOTED_LENGTH = 60;

const QUOTED_START = 32;

const QUOTED_END = 20;

/*
 * Helpers.
 */

/**
 * An author's own value, as a problem quotes it: in backticks, and cut in the middle past a line's worth,
 * so one bad entry can't print a thousand characters.
 */
export function quoteAuthorText(text: string): string {
  if (text.length <= MAX_QUOTED_LENGTH) {
    return `\`${text}\``;
  }
  return `\`${text.slice(0, QUOTED_START)}…${text.slice(-QUOTED_END)}\``;
}
