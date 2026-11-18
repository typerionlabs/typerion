import type {StringStream} from '@codemirror/language';

/*
 * Constants.
 */

const PLACEHOLDER_OPEN = '${';

/*
 * Helpers.
 */

/**
 * Reads a diagram's `${…}` whole, its braces balanced, to the line's end at most, and says whether there
 * was one. A live value is no token of a diagram's language, so a diagram's grammar leaves it uncolored.
 * @sideEffect Advances `stream` past the value.
 */
export function readLiveValue(stream: StringStream): boolean {
  if (stream.match(PLACEHOLDER_OPEN) !== true) {
    return false;
  }
  // `let` for the depth of braces, which the walk along the line tracks.
  let depth = 1;
  while (depth > 0 && !stream.eol()) {
    const char = stream.next();
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
    }
  }
  return true;
}

/** Whether a live value opens at the stream's position, without reading it. */
export function checkIsAtLiveValue(stream: StringStream): boolean {
  return stream.match(PLACEHOLDER_OPEN, false) === true;
}
