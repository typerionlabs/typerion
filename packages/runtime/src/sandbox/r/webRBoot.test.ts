import {describe, expect, test} from 'vite-plus/test';

import {bootWebRWorker, computeSha256} from '#/sandbox/r/webRBoot.ts';
import type {BootConfig} from '#/sandbox/r/webRBoot.ts';

/*
 * Constants.
 */

/** A CDN with no server, whose every file holds its own path. */
const CDN_BASE = 'data:text/plain,';

const PINNED_BASE = `${location.origin}/typerion-webr/`;

const UNKNOWN_REFUSAL =
  "R asked for vfs/unknown.txt, which isn't one of the files of webR that Typerion checks.";

/**
 * What webR's Worker reads as `webr-worker.js` in these tests: each way webR reads a file, by each kind
 * of path, with what came back.
 */
const PROBE_SCRIPT = `
const attempt = read => { try { return read(); } catch (error) { return "refused: " + error.message; } };
const readSync = (method, path) => attempt(() => {
  const request = new XMLHttpRequest();
  request.open(method, ${JSON.stringify(PINNED_BASE)} + path, false);
  request.send();
  return request.status + " " + JSON.stringify(request.responseText);
});
const readFetched = input => fetch(input).then(response => response.text(), error => "refused: " + error.message);
(async () => self.postMessage({
  fetched: await readFetched(${JSON.stringify(PINNED_BASE)} + "R.js"),
  requested: await readFetched(new Request(${JSON.stringify(PINNED_BASE)} + "R.js")),
  fetchedUnknown: await readFetched(${JSON.stringify(PINNED_BASE)} + "vfs/unknown.txt"),
  dotted: readSync("GET", "vfs/../R.js"),
  escaped: readSync("GET", "vfs/%2e%2e/vfs/unknown.txt"),
  core: readSync("GET", "R.js"),
  head: readSync("HEAD", "R.js"),
  lazy: readSync("GET", "vfs/pinned.txt"),
  changed: readSync("GET", "vfs/changed.txt"),
  unknown: readSync("GET", "vfs/unknown.txt"),
  script: attempt(() => { importScripts(${JSON.stringify(PINNED_BASE)} + "vfs/unknown.js"); return "ran"; })
}))();
`;

/*
 * Tests.
 */

describe('bootWebRWorker', () => {
  test("gives webR only checked bytes under its pinned path, and refuses any file it doesn't check", async () => {
    const pinnedHash = await hashText('vfs/pinned.txt');
    const config: BootConfig = {
      pinnedBase: PINNED_BASE,
      cdnBase: CDN_BASE,
      routes: [
        [`${PINNED_BASE}webr-worker.js`, createBlobUrl(PROBE_SCRIPT)],
        [`${PINNED_BASE}R.js`, createBlobUrl('checked')]
      ],
      lazyHashes: [
        ['vfs/pinned.txt', pinnedHash],
        ['vfs/changed.txt', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=']
      ]
    };
    const script = `(${bootWebRWorker.toString()})(${JSON.stringify(config)}, ${computeSha256.toString()});`;
    const worker = new Worker(createBlobUrl(script));

    const seen = await new Promise<unknown>(resolve =>
      worker.addEventListener('message', event => resolve(event.data))
    );
    worker.terminate();

    expect(seen).toEqual({
      fetched: 'checked',
      requested: 'checked',
      fetchedUnknown: `refused: ${UNKNOWN_REFUSAL}`,
      dotted: '200 "checked"',
      escaped: `refused: ${UNKNOWN_REFUSAL}`,
      core: '200 "checked"',
      head: '200 "checked"',
      lazy: '200 "vfs/pinned.txt"',
      changed: `refused: ${CDN_BASE}vfs/changed.txt isn't the file Typerion pinned: its SHA-256 is ${await hashText('vfs/changed.txt')}.`,
      unknown: `refused: ${UNKNOWN_REFUSAL}`,
      script:
        "refused: R asked for vfs/unknown.js, which isn't one of the files of webR that Typerion checks."
    });
  });
});

describe('computeSha256', () => {
  test('hashes as the browser does, across the lengths where its padding changes', async () => {
    const lengths = [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 100_003];

    for (const length of lengths) {
      const bytes = Uint8Array.from({length}, (_, index) => (index * 31 + length) % 256);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

      expect(computeSha256(bytes)).toBe(btoa(String.fromCodePoint(...digest)));
    }
  });
});

/*
 * Helpers.
 */

async function hashText(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return btoa(String.fromCodePoint(...digest));
}

function createBlobUrl(text: string): string {
  return URL.createObjectURL(new Blob([text], {type: 'text/javascript'}));
}
