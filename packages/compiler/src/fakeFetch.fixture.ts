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
    const url = input instanceof Request ? input.url : input.toString();
    const key = `${init?.method ?? 'GET'} ${url}`;
    requests.push(key);
    const response = responses[key] ?? {status: 404};
    return {
      ok: (response.status ?? 200) < 400,
      status: response.status ?? 200,
      url: response.url ?? url,
      headers: new Headers(response.headers ?? {}),
      text: async () => response.text ?? ''
    } as Response;
  }) as typeof fetch;
}
