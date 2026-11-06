/*
 * A chart library loads from its CDN at one exact version, and runs only once its bytes match the hash
 * pinned beside that version, so a CDN that changes or serves another file runs nothing in the frame.
 */

import {createLoadFailure} from '#/sandbox/display/loadFailure.ts';

/*
 * Types.
 */

/** A file at an exact version, with the SHA-256 its bytes must have, in base64. */
export type PinnedScript = {readonly url: string; readonly sha256: string};

/*
 * Constants.
 */

const SHA_256 = 'SHA-256';

/**
 * Fetches every file at once, checks each, then runs them in order as classic scripts, each from a blob
 * of the checked bytes, so nothing runs that wasn't checked.
 * @sideEffect Adds a script per file to the document, which defines the library's globals.
 * @throws A load failure when a file doesn't arrive or doesn't match its hash.
 */
export async function loadPinnedScripts(scripts: readonly PinnedScript[]): Promise<void> {
  const checked = await Promise.all(scripts.map(fetchChecked));
  for (const bytes of checked) {
    await runScript(bytes);
  }
}

/*
 * Helpers.
 */

/** @throws A load failure when the bytes' SHA-256 isn't `sha256`, naming the file. */
export async function checkScriptHash(bytes: ArrayBuffer, script: PinnedScript): Promise<void> {
  const digest = new Uint8Array(await crypto.subtle.digest(SHA_256, bytes));
  const actual = btoa(String.fromCodePoint(...digest));
  if (actual !== script.sha256) {
    throw createLoadFailure(`${script.url} isn't the file Typerion pinned: its SHA-256 is ${actual}.`);
  }
}

/** @throws A load failure when the file doesn't arrive or doesn't match its hash. */
async function fetchChecked(script: PinnedScript): Promise<ArrayBuffer> {
  const response = await fetch(script.url).catch((error: unknown) => {
    throw createLoadFailure(`${script.url} didn't load: ${String(error)}`);
  });
  if (!response.ok) {
    throw createLoadFailure(`${script.url} didn't load: the CDN answered ${response.status}.`);
  }
  const bytes = await response.arrayBuffer();
  await checkScriptHash(bytes, script);
  return bytes;
}

/**
 * @sideEffect Runs the bytes as a classic script, then frees its blob.
 * @throws A load failure when the script doesn't run.
 */
async function runScript(bytes: ArrayBuffer): Promise<void> {
  const url = URL.createObjectURL(new Blob([bytes], {type: 'text/javascript'}));
  const element = document.createElement('script');
  element.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      element.addEventListener('load', () => resolve(), {once: true});
      element.addEventListener('error', () => reject(createLoadFailure('A pinned script did not run.')), {
        once: true
      });
      document.head.append(element);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
