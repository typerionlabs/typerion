/*
 * The first script of webR's Worker, which runs from its own source text, so each function here refers
 * to nothing outside itself: everything it needs comes in as an argument.
 */

/*
 * Types.
 */

/** What `bootWebRWorker` is given, as JSON. */
export type BootConfig = {
  /** Where webR was told its files are, which no server answers. */
  readonly pinnedBase: string;
  /** Where webR's files really are. */
  readonly cdnBase: string;
  /** Each core file's checked bytes as a blob URL, by its URL under `pinnedBase`. */
  readonly routes: readonly (readonly [string, string])[];
  /** The SHA-256 each file R reads only when needed must have, in base64, by its path. */
  readonly lazyHashes: readonly (readonly [string, string])[];
};

type WorkerScope = {
  fetch: typeof fetch;
  importScripts: (...urls: string[]) => void;
};

/**
 * Makes each of webR's requests under `pinnedBase` read checked bytes, whether webR reads it by `fetch`,
 * `XMLHttpRequest` or `importScripts`, and then runs webR's own script. A core file reads its blob. A
 * file R reads only when needed is fetched then, as R reads it, synchronously, and used only once its
 * bytes match their hash. Any other file there is refused, so R never runs a file of webR's that
 * wasn't checked. A blob answers only `GET`, so webR's `HEAD` for a file's size gets the whole file,
 * whose headers say the same.
 * @sideEffect Replaces `fetch`, `XMLHttpRequest.prototype.open` and `importScripts`, and starts webR.
 */
export function bootWebRWorker(config: BootConfig, computeSha256: (bytes: Uint8Array) => string): void {
  const scope = self as unknown as WorkerScope;
  const routes = new Map(config.routes);
  const lazyHashes = new Map(config.lazyHashes);
  // The browser's own `open`, read before it's replaced below, to call with each request as `this`.
  const open = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'open')
    ?.value as XMLHttpRequest['open'];

  /** @throws When the file isn't one of webR's that Typerion checks, or doesn't match its hash. */
  const readLazyFile = (path: string): string => {
    const sha256 = lazyHashes.get(path);
    if (sha256 === undefined) {
      throw new Error(`R asked for ${path}, which isn't one of the files of webR that Typerion checks.`);
    }
    const url = `${config.cdnBase}${path}`;
    const request = new XMLHttpRequest();
    open.call(request, 'GET', url, false);
    request.responseType = 'arraybuffer';
    request.send();
    if (request.status !== 200) {
      throw new Error(`${url} didn't load: the CDN answered ${request.status}.`);
    }
    const bytes = request.response as ArrayBuffer;
    const actual = computeSha256(new Uint8Array(bytes));
    if (actual !== sha256) {
      throw new Error(`${url} isn't the file Typerion pinned: its SHA-256 is ${actual}.`);
    }
    return URL.createObjectURL(new Blob([bytes]));
  };

  const route = (url: string | URL): string => {
    const href = new URL(String(url), config.pinnedBase).href;
    if (!href.startsWith(config.pinnedBase)) {
      return String(url);
    }
    const known = routes.get(href) ?? readLazyFile(href.slice(config.pinnedBase.length));
    routes.set(href, known);
    return known;
  };

  const networkFetch = scope.fetch.bind(scope);
  // A refused file rejects, as a file the network can't reach does, rather than throwing as it's asked.
  scope.fetch = async (input, init) =>
    networkFetch(input instanceof Request ? route(input.url) : route(input), init);
  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: [boolean?, string?, string?]
  ): void {
    const routed = route(url);
    const isPinned = routed !== String(url);
    const verb = isPinned && method.toUpperCase() === 'HEAD' ? 'GET' : method;
    open.call(this, verb, routed, rest[0] ?? true, rest[1], rest[2]);
  } as typeof XMLHttpRequest.prototype.open;
  const load = scope.importScripts.bind(scope);
  scope.importScripts = (...urls) => load(...urls.map(route));
  scope.importScripts(`${config.pinnedBase}webr-worker.js`);
}

/**
 * The SHA-256 of `bytes`, in base64, computed synchronously, since R reads a file it needs in the
 * middle of a call that can't wait for `crypto.subtle`.
 */
export function computeSha256(bytes: Uint8Array): string {
  const rounds = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);
  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ]);
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
  view.setUint32(padded.length - 4, (bytes.length * 8) >>> 0);
  const words = new Uint32Array(64);
  const read = (array: Uint32Array, index: number): number => array[index] ?? 0;
  const rotate = (word: number, by: number): number => (word >>> by) | (word << (32 - by));
  // Typed arrays and index loops, since this hashes megabytes at a time, as R waits.
  const schedule = (offset: number): void => {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4);
    }
    for (let index = 16; index < 64; index += 1) {
      const early = read(words, index - 15);
      const late = read(words, index - 2);
      const sigma0 = rotate(early, 7) ^ rotate(early, 18) ^ (early >>> 3);
      const sigma1 = rotate(late, 17) ^ rotate(late, 19) ^ (late >>> 10);
      words[index] = read(words, index - 16) + sigma0 + read(words, index - 7) + sigma1;
    }
  };
  const compress = (): void => {
    // Locals for the eight working words, which every one of the 64 rounds shifts along.
    let [a, b, c, d, e, f, g, h] = Array.from(hash);
    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const choice = (e & f) ^ (~e & g);
      const first = (h + sum1 + choice + read(rounds, index) + read(words, index)) >>> 0;
      const sum0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      h = g;
      g = f;
      f = e;
      e = (d + first) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (first + sum0 + majority) >>> 0;
    }
    const worked = [a, b, c, d, e, f, g, h];
    for (const [index, word] of worked.entries()) {
      hash[index] = read(hash, index) + word;
    }
  };
  for (let offset = 0; offset < padded.length; offset += 64) {
    schedule(offset);
    compress();
  }
  const digest = new Uint8Array(32);
  const digestView = new DataView(digest.buffer);
  for (const [index, word] of hash.entries()) {
    digestView.setUint32(index * 4, word);
  }
  return btoa(String.fromCodePoint(...digest));
}
