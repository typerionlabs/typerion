/*
 * A file from a CDN at one exact version, used only once its bytes match the hash pinned beside that
 * version, so a CDN that changes or serves another file runs nothing.
 */

import {computeSha256} from '@typerionlabs/python/hash';

import {STALL_MS} from '#/sandbox/moduleLoad.ts';

/*
 * Types.
 */

/** A file at an exact version, with the SHA-256 its bytes must have, in base64. */
export type PinnedFile = {readonly url: string; readonly sha256: string};

export type FetchOptions = {
  /** Sent with the request, such as `omit` for a public file of the fetching page's own origin. */
  readonly credentials?: RequestCredentials;
  /** Told how many bytes have arrived each time more do. */
  readonly onProgress?: (receivedBytes: number) => void;
  /** How the browser ranks the request against others it has open. */
  readonly priority?: RequestPriority;
};

/**
 * Fetches the file, and fails it as a lost load once none of its bytes has arrived for `STALL_MS`,
 * since a request whose connection was lost can wait forever. A slow line keeps delivering bytes, so
 * a large file is never cut off.
 * @sideEffect Fetches the file, and aborts the request on a stall.
 * @throws When the file doesn't arrive, stops arriving or doesn't match its hash, naming the file.
 */
export async function fetchPinnedFile(file: PinnedFile, options: FetchOptions = {}): Promise<ArrayBuffer> {
  const stall = watchForStall();
  try {
    const init: RequestInit = {
      signal: stall.signal,
      credentials: options.credentials,
      priority: options.priority
    };
    const response = await fetch(file.url, init).catch((error: unknown) => {
      throw new Error(`${file.url} didn't load: ${describeLoadError(error, stall)}`);
    });
    if (!response.ok) {
      throw new Error(`${file.url} didn't load: the CDN answered ${response.status}.`);
    }
    const bytes = await readBody(response, stall, options.onProgress).catch((error: unknown) => {
      throw new Error(`${file.url} didn't load: ${describeLoadError(error, stall)}`);
    });
    await checkPinnedHash(bytes, file);
    return bytes;
  } finally {
    stall.stop();
  }
}

/*
 * Helpers.
 */

/** @throws When the bytes' SHA-256 isn't `sha256`, naming the file. */
export async function checkPinnedHash(bytes: ArrayBuffer, file: PinnedFile): Promise<void> {
  const actual = await computeSha256(bytes, 'base64');
  if (actual !== file.sha256) {
    throw new Error(`${file.url} isn't the file Typerion pinned: its SHA-256 is ${actual}.`);
  }
}

/**
 * An abort for a request whose bytes stop arriving: `restart` as each arrives, `stop` once all have.
 * @sideEffect Starts a timer that aborts the request after `STALL_MS` without a restart.
 */
function watchForStall(): {
  readonly signal: AbortSignal;
  readonly restart: () => void;
  readonly stop: () => void;
  readonly readHasStalled: () => boolean;
} {
  const controller = new AbortController();
  const watch: {timer: ReturnType<typeof setTimeout> | undefined} = {timer: undefined};
  const stop = (): void => clearTimeout(watch.timer);
  const restart = (): void => {
    stop();
    watch.timer = setTimeout(() => controller.abort(), STALL_MS);
  };
  restart();
  return {signal: controller.signal, restart, stop, readHasStalled: () => controller.signal.aborted};
}

/**
 * The body's bytes, restarting the stall watch and telling `onProgress` as each part arrives.
 * @sideEffect Reads the response's body.
 */
async function readBody(
  response: Response,
  stall: {readonly restart: () => void},
  onProgress: FetchOptions['onProgress']
): Promise<ArrayBuffer> {
  stall.restart();
  if (response.body === null) {
    return response.arrayBuffer();
  }
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const received = {bytes: 0};
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    stall.restart();
    parts.push(new Uint8Array(part.value));
    received.bytes += part.value.byteLength;
    onProgress?.(received.bytes);
  }
  return new Blob(parts).arrayBuffer();
}

function describeLoadError(error: unknown, stall: {readonly readHasStalled: () => boolean}): string {
  if (stall.readHasStalled()) {
    return `nothing arrived for ${STALL_MS / 1000} seconds.`;
  }
  return String(error);
}
