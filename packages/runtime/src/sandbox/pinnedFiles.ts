/*
 * A file from a CDN at one exact version, used only once its bytes match the hash pinned beside that
 * version, so a CDN that changes or serves another file runs nothing.
 */

/*
 * Types.
 */

/** A file at an exact version, with the SHA-256 its bytes must have, in base64. */
export type PinnedFile = {readonly url: string; readonly sha256: string};

/*
 * Constants.
 */

const SHA_256 = 'SHA-256';

/**
 * @sideEffect Fetches the file.
 * @throws When the file doesn't arrive or doesn't match its hash, naming the file.
 */
export async function fetchPinnedFile(file: PinnedFile): Promise<ArrayBuffer> {
  const response = await fetch(file.url).catch((error: unknown) => {
    throw new Error(`${file.url} didn't load: ${String(error)}`);
  });
  if (!response.ok) {
    throw new Error(`${file.url} didn't load: the CDN answered ${response.status}.`);
  }
  const bytes = await response.arrayBuffer();
  await checkPinnedHash(bytes, file);
  return bytes;
}

/*
 * Helpers.
 */

/** @throws When the bytes' SHA-256 isn't `sha256`, naming the file. */
export async function checkPinnedHash(bytes: ArrayBuffer, file: PinnedFile): Promise<void> {
  const digest = new Uint8Array(await crypto.subtle.digest(SHA_256, bytes));
  const actual = btoa(String.fromCodePoint(...digest));
  if (actual !== file.sha256) {
    throw new Error(`${file.url} isn't the file Typerion pinned: its SHA-256 is ${actual}.`);
  }
}
