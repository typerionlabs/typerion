import {once, EventEmitter} from 'node:events';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

import {build} from 'vite-plus';
import type {Plugin} from 'vite-plus';
import {expect, test} from 'vite-plus/test';

/*
 * Types.
 */

type Snapshot = {
  readonly html: string;
  readonly assets: readonly {readonly path: string; readonly body: string}[];
};

type ReadResult = {readonly path: string; readonly status: number; readonly body: string};

/*
 * Constants.
 */

const CONFIG = fileURLToPath(new URL('../vite.config.ts', import.meta.url));

test('keeps the live page and its assets readable while a build is pending', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sandbox-publication-'));
  const root = join(directory, 'source');
  const outDir = join(directory, 'sandbox');
  const events = new EventEmitter();
  const entered = once(events, 'entered');
  const release = once(events, 'release');
  const server = await serve(outDir);
  try {
    await fixture(root, 'first');
    const first = await snapshot(server.origin, await compile(root, outDir));
    expect(first.assets.some(asset => asset.body.includes('lazy-first'))).toBe(true);
    await fixture(root, 'second');
    const pending = compile(root, outDir, {
      name: 'hold-publication',
      async generateBundle() {
        events.emit('entered');
        await release;
      }
    });
    const reads: ReadResult[] = [];
    let isReading = true;
    const readCycle = async () => {
      for (const path of ['index.html', ...first.assets.map(asset => asset.path)]) {
        reads.push({path, ...(await readUrl(server.origin, path))});
      }
    };
    const polling = (async () => {
      while (isReading) {
        await readCycle();
      }
    })();
    try {
      await Promise.race([
        entered,
        pending.then(() => {
          throw new Error('Build finished before the barrier');
        })
      ]);
      await readCycle();
    } finally {
      events.emit('release');
      try {
        await pending;
      } finally {
        isReading = false;
        await polling;
      }
    }
    const second = await snapshot(server.origin, await pending);
    expect(second.html).not.toBe(first.html);
    expect(second.assets.some(asset => asset.body.includes('lazy-second'))).toBe(true);
    await expectServed(server.origin, second);
    for (const result of reads) {
      expect(result.status, result.path).toBe(200);
      if (result.path === 'index.html') {
        expect([first.html, second.html]).toContain(result.body);
      } else {
        expect(result.body).toBe(first.assets.find(asset => asset.path === result.path)?.body);
      }
    }
  } finally {
    events.emit('release');
    await server.close();
    await rm(directory, {recursive: true, force: true});
  }
});

test('keeps the live generation when a build fails', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sandbox-publication-'));
  const root = join(directory, 'source');
  const outDir = join(directory, 'sandbox');
  const server = await serve(outDir);
  try {
    await fixture(root, 'first');
    const first = await snapshot(server.origin, await compile(root, outDir));
    await fixture(root, 'second');
    await expect(
      compile(root, outDir, {
        name: 'fail-build',
        generateBundle() {
          throw new Error('fixture build failure');
        }
      })
    ).rejects.toThrow('fixture build failure');
    await expectServed(server.origin, first);
  } finally {
    await server.close();
    await rm(directory, {recursive: true, force: true});
  }
});

/*
 * Helpers.
 */

/** @sideEffect Writes authored HTML with independent lazy and shared modules. */
async function fixture(root: string, generation: string): Promise<void> {
  await mkdir(root, {recursive: true});
  await Promise.all([
    writeFile(
      join(root, 'index.html'),
      '<html><body><script type="module" src="/main.js"></script></body></html>'
    ),
    writeFile(
      join(root, 'main.js'),
      `document.body.textContent = ${JSON.stringify(generation)}; import('./lazy.js'); import('./shared.js');`
    ),
    writeFile(join(root, 'lazy.js'), `console.log(${JSON.stringify(`lazy-${generation}`)});`),
    writeFile(join(root, 'shared.js'), 'console.log("shared-chunk");')
  ]);
}

/**
 * Captures the producer's file names rather than predicting content hashes.
 * @sideEffect Runs the runtime's real Vite build and writes its output.
 */
async function compile(root: string, outDir: string, plugin?: Plugin): Promise<string[]> {
  const events = new EventEmitter();
  const emitted = once(events, 'emitted');
  await build({
    configFile: CONFIG,
    root,
    logLevel: 'silent',
    build: {outDir, rollupOptions: {input: join(root, 'index.html')}},
    plugins: [
      ...(plugin ? [plugin] : []),
      {
        name: 'capture-emitted-assets',
        enforce: 'post',
        generateBundle(_options, bundle) {
          events.emit(
            'emitted',
            Object.keys(bundle).filter(path => path.startsWith('assets/'))
          );
        }
      }
    ]
  });
  const [paths] = await emitted;
  return paths as string[];
}

/** @sideEffect Serves real output files on loopback until `close`. */
async function serve(root: string) {
  const server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname;
      const bytes = await readFile(join(root, path));
      response.writeHead(200).end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Expected a TCP server address');
  }
  return {
    origin: `http://127.0.0.1:${address.port}`,
    async close() {
      server.close();
      await once(server, 'close');
    }
  };
}

/** @sideEffect Reads a live HTTP response. */
async function readUrl(origin: string, path: string) {
  const response = await fetch(`${origin}/${path}`);
  return {status: response.status, body: await response.text()};
}

/** @sideEffect Reads the live page and every emitted asset. */
async function snapshot(origin: string, paths: readonly string[]): Promise<Snapshot> {
  const html = await readUrl(origin, 'index.html');
  expect(html.status).toBe(200);
  const assets = await Promise.all(
    paths.map(async path => {
      const response = await readUrl(origin, path);
      expect(response.status).toBe(200);
      return {path, body: response.body};
    })
  );
  return {html: html.body, assets};
}

/** @sideEffect Reads live HTTP bytes to verify the saved page remains usable. */
async function expectServed(origin: string, page: Snapshot) {
  expect(await readUrl(origin, 'index.html')).toEqual({status: 200, body: page.html});
  for (const asset of page.assets) {
    expect(await readUrl(origin, asset.path)).toEqual({status: 200, body: asset.body});
  }
}
