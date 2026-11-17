/*
 * The sentence a cell gets when its language ran out of memory. Each language says so in its own words,
 * none of which names the browser's limit or what to do, so each gets one sentence of the same shape.
 * A phone gives less than the desktop each limit was measured on, so each says "at most".
 */

/*
 * Helpers.
 */

/** `Python ran out of memory: a browser gives it 4 GB at most. Work on less data at once.` */
export function computeOutOfMemorySentence(language: string, mostGigabytes: number, remedy: string): string {
  return `${language} ran out of memory: a browser gives it ${mostGigabytes} GB at most. ${remedy}`;
}
