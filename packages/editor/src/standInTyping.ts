/*
 * Constants.
 */

const SEGMENTER = new Intl.Segmenter();

/*
 * Helpers.
 */

/**
 * The characters typed so far into an editor's stand-in, after one more key: a character, a line break,
 * or the last character taken back. `undefined` for a key that types nothing, such as an arrow or a
 * shortcut, which the stand-in leaves to the page.
 */
export function computeTypedCharacters(
  typed: readonly string[],
  key: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing'>
): readonly string[] | undefined {
  if (key.ctrlKey || key.metaKey || key.altKey || key.isComposing) {
    return undefined;
  }
  if (key.key === 'Enter') {
    return [...typed, '\n'];
  }
  if (key.key === 'Backspace') {
    return typed.length === 0 ? undefined : typed.slice(0, -1);
  }
  const characters = splitCharacters(key.key);
  return characters.length === 1 ? [...typed, ...characters] : undefined;
}

/** Text as the characters a reader sees, so taking one back never splits an emoji or an accent. */
export function splitCharacters(text: string): readonly string[] {
  return Array.from(SEGMENTER.segment(text), part => part.segment);
}
