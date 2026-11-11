/*
 * A chart library loads from its CDN at one exact version, and runs only once its bytes match the hash
 * pinned beside that version, so a CDN that changes or serves another file runs nothing in the frame.
 */

import {createLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {readNpmPackage} from '#/sandbox/moduleLoad.ts';
import {fetchPinnedFile} from '#/sandbox/pinnedFiles.ts';
import type {PinnedFile} from '#/sandbox/pinnedFiles.ts';

/**
 * Fetches every file at once, checks each, then runs them in order as classic scripts, each from a blob
 * of the checked bytes, so nothing runs that wasn't checked.
 * @sideEffect Adds a script per file to the document, which defines the library's globals.
 * @throws A load failure when a file doesn't arrive or doesn't match its hash.
 */
export async function loadPinnedScripts(scripts: readonly PinnedFile[]): Promise<void> {
  const checked = await Promise.all(scripts.map(fetchChecked));
  for (let index = 0; index < checked.length; index += 1) {
    await runScript(checked[index], scripts[index]);
  }
}

/*
 * Helpers.
 */

/** @throws A load failure when the file doesn't arrive or doesn't match its hash. */
function fetchChecked(script: PinnedFile): Promise<ArrayBuffer> {
  return fetchPinnedFile(script).catch((error: unknown) => {
    throw createLoadFailure(error instanceof Error ? error.message : String(error), {
      cause: 'package-load',
      package: readNpmPackage(script.url)
    });
  });
}

/**
 * @sideEffect Runs the bytes as a classic script, then frees its blob.
 * @throws A load failure when the script doesn't run.
 */
async function runScript(bytes: ArrayBuffer, script: PinnedFile): Promise<void> {
  const url = URL.createObjectURL(new Blob([bytes], {type: 'text/javascript'}));
  const element = document.createElement('script');
  element.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      element.addEventListener('load', () => resolve(), {once: true});
      element.addEventListener(
        'error',
        () =>
          reject(
            createLoadFailure('A pinned script did not run.', {
              cause: 'package-load',
              package: readNpmPackage(script.url)
            })
          ),
        {once: true}
      );
      document.head.append(element);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
