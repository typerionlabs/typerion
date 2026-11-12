import {quoteAuthorText} from '@typerionlabs/format';
import {afterEach, expect, test, vi} from 'vite-plus/test';

import {describeFailedRead, describeUnreadUrl, URL_START_TIMEOUT_MS} from '#/sandbox/urlReads.ts';

/*
 * Constants.
 */

const URL = 'https://example.com/stars.csv';

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
});

test('a read the site answered with an error names its status, and ends the request as it starts', async () => {
  const signals: AbortSignal[] = [];
  const fetchUrl = vi.fn<typeof fetch>(async (_url, init) => {
    signals.push(init?.signal as AbortSignal);
    return new Response('', {status: 404});
  });

  expect(await describeFailedRead(URL, fetchUrl)).toBe(
    "`https://example.com/stars.csv` answered with status 404, so it couldn't be read."
  );
  expect(signals.map(signal => signal.aborted)).toEqual([true]);
});

test('a read that got no answer, or one that reads fine now, says it could not be read', async () => {
  const refused = vi.fn<typeof fetch>(async () => {
    throw new TypeError('Failed to fetch');
  });
  const fine = vi.fn<typeof fetch>(async () => new Response('name,peak'));

  expect(await describeFailedRead(URL, refused)).toBe(describeUnreadUrl(URL));
  expect(await describeFailedRead(URL, fine)).toBe(describeUnreadUrl(URL));
});

test('a read whose answer never starts gives up at the bound, and says it could not be read', async () => {
  vi.useFakeTimers();
  const hanging = vi.fn<typeof fetch>(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      })
  );

  const said = describeFailedRead(URL, hanging);
  await vi.advanceTimersByTimeAsync(URL_START_TIMEOUT_MS);

  expect(await said).toBe(describeUnreadUrl(URL));
});

test('a long address is cut as every language cuts it', () => {
  const long = `https://example.com/${'a'.repeat(300)}`;

  expect(describeUnreadUrl(long).startsWith(`${quoteAuthorText(long)} couldn't be read.`)).toBe(true);
  expect(quoteAuthorText(long).length).toBeLessThan(long.length);
});
