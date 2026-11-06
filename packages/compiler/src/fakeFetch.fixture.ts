/*
 * Types.
 */

/** One answer of a fake CDN. Missing fields take a plain 200's. */
export type FakeResponse = {
  readonly status?: number;
  readonly url?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly text?: string;
};

/**
 * A `fetch` that answers from a table keyed by `METHOD url`, 404s everything else, and logs each request
 * it's asked into `requests`.
 */
export function createFakeFetch(
  responses: Readonly<Record<string, FakeResponse>>,
  requests: string[] = []
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const key = `${request.method} ${request.url}`;
    requests.push(key);
    const response = responses[key] ?? {status: 404};
    const answer = new Response(response.text, {
      status: response.status ?? 200,
      headers: response.headers
    });
    // A constructed response has no URL of its own, which a fetch sets to where it ended up.
    Object.defineProperty(answer, 'url', {value: response.url ?? request.url});
    return answer;
  }) as typeof fetch;
}
