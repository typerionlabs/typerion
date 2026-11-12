/*
 * The words a cell's failed read of a web address gets, the same in every language. A browser can't
 * tell a site that refuses other pages from one it can't reach, so a read that got no answer at all
 * names both, and one the site answered with an error names its status.
 */

import {quoteAuthorText} from '@typerionlabs/format';

/*
 * Constants.
 */

/** How long a read of a web address waits for its answer to start before it counts as unanswered. */
export const URL_START_TIMEOUT_MS = 30_000;

/*
 * Helpers.
 */

/** What an author reads when a read of `url` got no answer at all. */
export function describeUnreadUrl(url: string): string {
  return `${quoteAuthorText(url)} couldn't be read. Check the address and your connection. If both are fine, its site doesn't let pages on other sites read it, so paste the data into a data cell instead.`;
}

/**
 * Why a read of `url` failed, from one more request that ends as its answer starts, so no body is
 * downloaded. A status the read could have been refused with is named. Anything else, an answer that
 * reads fine now included, gets the unanswered sentence, since the read's own reason is unknown.
 * @sideEffect Requests `url` once.
 */
export async function describeFailedRead(url: string, fetchUrl: typeof fetch = fetch): Promise<string> {
  const ending = new AbortController();
  const timer = setTimeout(() => ending.abort(), URL_START_TIMEOUT_MS);
  try {
    const response = await fetchUrl(url, {signal: ending.signal});
    ending.abort();
    if (response.ok) {
      return describeUnreadUrl(url);
    }
    return `${quoteAuthorText(url)} answered with status ${response.status}, so it couldn't be read.`;
  } catch {
    return describeUnreadUrl(url);
  } finally {
    clearTimeout(timer);
  }
}
