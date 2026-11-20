/**
 * A host's words for a slot, or `fallback` when it gave none. An empty string counts as none, since an
 * empty heading or prompt would leave its dialog or note with nothing to say.
 */
export function chooseHostWords(words: string | undefined, fallback: string): string {
  return words === undefined || words === '' ? fallback : words;
}
