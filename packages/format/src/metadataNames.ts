import {NotebookWriteError} from '#/problems.ts';

/*
 * Constants.
 */

/** A nonempty URI component never encodes to a lone percent sign. */
const EMPTY_NAME_TOKEN = '%';

/*
 * Helpers.
 */

/** Percent-encodes a name, reserving `%` for an empty name. */
export function encodeMetadataName(name: string, cellName: string): string {
  if (name === '') {
    return EMPTY_NAME_TOKEN;
  }
  try {
    return encodeURIComponent(name);
  } catch {
    throw new NotebookWriteError(
      'unwritable-attribute',
      `Cell "${cellName}" has a name with a lone surrogate.`
    );
  }
}

/** Decodes one name token. A raw empty token is not the empty-name spelling. */
export function decodeMetadataName(text: string): string | undefined {
  if (text === EMPTY_NAME_TOKEN) {
    return '';
  }
  return text === '' ? undefined : decodePercentPart(text);
}

/** Decodes once, returning `undefined` for malformed percent-encoded UTF-8. */
export function decodePercentPart(text: string): string | undefined {
  try {
    return decodeURIComponent(text);
  } catch {
    return undefined;
  }
}
