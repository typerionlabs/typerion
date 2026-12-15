import {execFile, spawn} from 'node:child_process';
import type {ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

import {chromium} from 'playwright';
import type {Browser, Page} from 'playwright';
import {afterAll, beforeAll, describe, expect, it} from 'vite-plus/test';

/*
 * Types.
 */

type LanguageRun = {
  readonly times: Readonly<Record<string, number>>;
  readonly external: readonly string[];
  readonly failed: readonly string[];
};

/*
 * Constants.
 */

const PACKAGE = fileURLToPath(new URL('../', import.meta.url));

/** It packs and installs the whole app, so it runs only with `TYPERION_PACKED_RUN=1`, after `build`. */
const IS_PACKED_RUN = process.env.TYPERION_PACKED_RUN === '1';

const INSTALL = mkdtempSync(join(tmpdir(), 'typerion-packed-'));

const CLI = join(INSTALL, 'node_modules/@typerionlabs/typerion/dist/cli.js');

/** A home of its own, so the run's cache folder is new and the person's is untouched. */
const HOME = join(INSTALL, 'home');

const RUNTIMES = [
  {name: 'Node', command: process.execPath},
  {name: 'Bun', command: 'bun'}
] as const;

const NOTEBOOK_TEXT = [
  '---',
  'typerion: 1',
  'title: Packed',
  '---',
  '',
  '```ts {#answer}',
  'export const answer: number = 6 * 7;',
  '```',
  ''
].join('\n');

const EDIT_PATH = /\/drafts\/([a-z2-7]+)\/edit$/;

const LANGUAGE_NOTEBOOKS = {
  python: [
    '---',
    'typerion: 1',
    'title: Python',
    '---',
    '',
    '```python {#answer}',
    'answer = 6 * 7',
    '```',
    ''
  ].join('\n'),
  r: ['---', 'typerion: 1', 'title: R', '---', '', '```r {#answer}', 'answer <- 6 * 7', '```', ''].join('\n')
} as const;

/** A cell's status title once it has run. */
const RAN = /^Ran in/;

/** Where `computeCacheRoot` puts the cache under `HOME` on this machine. */
const CACHE_FOLDER = process.platform === 'darwin' ? 'Library/Caches/typerion' : '.cache/typerion';

/** Fails every `fetch` the command's server makes, so only what it keeps on disk can answer. */
const OFFLINE_FETCH = 'data:text/javascript,globalThis.fetch=async()=>{throw new TypeError("offline")}';

/**
 * Sends the browser's every request but this machine's through a proxy that answers none, keeping its
 * HTTP cache, which request interception would turn off.
 */
const BLOCKED_NETWORK = {server: 'http://127.0.0.1:9', bypass: '127.0.0.1,*.localhost'};

const LANGUAGE_RUN_MS = 240_000;

/** Any address off this machine, which the blocked browser must fail to reach. */
const UNREACHABLE_PROBE = 'https://example.com/';

const START_MS = 30_000;

/** A listing or a save reaches the page or the disk well within this, or it never will. */
const FOLDER_MS = 10_000;

const RUN_MS = 60_000;

/*
 * Tests.
 */

describe.runIf(IS_PACKED_RUN)('the packed package', () => {
  const browser: {current?: Browser} = {};

  beforeAll(async () => {
    const packed = await run(
      'npm',
      ['pack', '--ignore-scripts', '--json', '--pack-destination', INSTALL],
      PACKAGE
    );
    expect(packed.code, packed.stderr).toBe(0);
    const [{filename, size}] = JSON.parse(packed.stdout) as {filename: string; size: number}[];
    console.log(`Packed ${filename}: ${(size / 1024 / 1024).toFixed(1)} MiB.`);
    writeFileSync(join(INSTALL, 'package.json'), '{"private":true}');
    const installed = await run(
      'npm',
      ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', join(INSTALL, filename!)],
      INSTALL
    );
    expect(installed.code, installed.stderr).toBe(0);
    browser.current = await chromium.launch();
  }, 300_000);

  afterAll(async () => {
    await browser.current?.close();
    rmSync(INSTALL, {recursive: true, force: true});
  });

  it.each(RUNTIMES)(
    'installs with no dependencies and, under $name, serves the app and its sandboxes and runs a TypeScript cell',
    async ({command}) => {
      const port = await findFreePorts();
      const server = await startServer([command, CLI], port);
      try {
        expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200);
        const page = await browser.current!.newPage();
        await openNotebook(page, port, NOTEBOOK_TEXT);
        const notebookId = EDIT_PATH.exec(page.url())?.[1];
        await page.getByRole('button', {name: 'Run cell answer'}).click({timeout: RUN_MS});
        const exports = page.getByRole('group', {name: 'Exports'});
        // A value's tree may draw twice while its row settles, and either shows the result.
        await exports.getByText('42').first().waitFor({timeout: RUN_MS});
        expect(
          page.frames().some(frame => frame.url().startsWith(`http://${notebookId}.localhost:${port + 1}/`))
        ).toBe(true);
        await page.close();
      } finally {
        expect(await stopServer(server)).toBe(0);
      }
    },
    120_000
  );

  it('runs Python and R under Node on first use, then again with the network blocked once both caches are warm', async () => {
    const port = await findFreePorts();
    const profile = join(INSTALL, 'profile');
    const online = await runLanguages([process.execPath, CLI], port, profile, undefined);
    console.log(`Online, first use: ${describeRun(online)}`);
    expect(readdirSync(join(HOME, CACHE_FOLDER, 'runtime-files')).length).toBeGreaterThan(0);

    const offline = await runLanguages(
      [process.execPath, '--import', OFFLINE_FETCH, CLI],
      port,
      profile,
      BLOCKED_NETWORK
    );
    console.log(`Network blocked, cache warm: ${describeRun(offline)}`);
  }, 600_000);

  it('keeps a folder’s notebooks as its files: lists one written to disk or made in the page without a reload, saves edits to it, and names its file after its title', async () => {
    const port = await findFreePorts();
    const folder = join(INSTALL, 'notebooks');
    mkdirSync(join(folder, 'drafts'), {recursive: true});
    writeFileSync(join(folder, 'drafts', 'broken.typerion.md'), 'Not a notebook.');
    const server = await startServer([process.execPath, CLI, folder], port);
    const page = await browser.current!.newPage();
    try {
      await page.goto(`http://127.0.0.1:${port}/`);
      const sidebar = page.getByRole('navigation').first();
      await sidebar.getByRole('link', {name: 'broken'}).waitFor({timeout: FOLDER_MS});
      writeFileSync(join(folder, 'stars.typerion.md'), NOTEBOOK_TEXT);
      await sidebar.getByRole('link', {name: 'Packed'}).click({timeout: FOLDER_MS});
      await page.waitForURL(`http://127.0.0.1:${port}/files/stars.typerion.md`);
      const title = page.getByRole('textbox', {name: 'Title', exact: true});
      await title.fill('Folder stars');
      await title.press('Tab');
      await expect
        .poll(() => readFileSync(join(folder, 'stars.typerion.md'), 'utf8'), {timeout: FOLDER_MS})
        .toContain('title: "Folder stars"');
      await sidebar.getByRole('link', {name: 'Folder stars'}).waitFor({timeout: FOLDER_MS});
      // With nothing unsaved, a change made on disk shows in the open notebook without a reload.
      writeFileSync(join(folder, 'stars.typerion.md'), NOTEBOOK_TEXT.replace('Packed', 'Changed on disk'));
      await expect.poll(() => title.inputValue(), {timeout: FOLDER_MS}).toBe('Changed on disk');
      expect(readdirSync(folder).toSorted()).toEqual(['drafts', 'stars.typerion.md']);

      await page.getByRole('button', {name: 'New notebook'}).first().click();
      await page.waitForURL(`http://127.0.0.1:${port}/files/untitled.typerion.md`);
      await sidebar.getByRole('link', {name: 'untitled'}).waitFor({timeout: FOLDER_MS});
      expect(readdirSync(folder).toSorted()).toEqual(['drafts', 'stars.typerion.md', 'untitled.typerion.md']);

      // A new notebook's file takes its title's name, and the address and sidebar follow it.
      const field = page.getByRole('textbox', {name: 'Title', exact: true});
      await field.evaluate(element => Object.assign(element, {isKeptOpen: true}));
      await nameNotebook(page, 'Moon');
      await page.waitForURL(`http://127.0.0.1:${port}/files/moon.typerion.md`, {timeout: FOLDER_MS});
      const moon = sidebar.getByRole('link', {name: 'Moon', exact: true});
      await expect.poll(() => moon.getAttribute('aria-current'), {timeout: FOLDER_MS}).toBe('page');
      expect(readdirSync(folder).toSorted()).toEqual(['drafts', 'moon.typerion.md', 'stars.typerion.md']);
      // The editor stays open as the file moves, the same field and not a new one, and a second title
      // moves the file on.
      expect(await field.evaluate(element => 'isKeptOpen' in element)).toBe(true);
      await nameNotebook(page, 'Moon light');
      await page.waitForURL(`http://127.0.0.1:${port}/files/moon-light.typerion.md`, {timeout: FOLDER_MS});
      expect(readdirSync(folder).toSorted()).toEqual([
        'drafts',
        'moon-light.typerion.md',
        'stars.typerion.md'
      ]);

      // Two notebooks of one title show their files' paths to tell them apart.
      await page.getByRole('button', {name: 'New notebook'}).first().click();
      await page.waitForURL(`http://127.0.0.1:${port}/files/untitled.typerion.md`);
      await nameNotebook(page, 'Moon light');
      await page.waitForURL(`http://127.0.0.1:${port}/files/moon-light-2.typerion.md`, {timeout: FOLDER_MS});
      for (const path of ['moon-light.typerion.md', 'moon-light-2.typerion.md']) {
        await sidebar.getByRole('link', {name: `Moon light ${path}`}).waitFor({timeout: FOLDER_MS});
      }

      await sidebar.getByRole('link', {name: 'broken'}).click();
      await page
        .getByRole('alert')
        .getByText("drafts/broken.typerion.md can't be read")
        .waitFor({timeout: FOLDER_MS});
    } finally {
      await page.close();
      expect(await stopServer(server)).toBe(0);
    }
  }, 120_000);
});

/*
 * Helpers.
 */

/**
 * Starts the command on `port` and waits until it gives its address.
 * @sideEffect Starts a process.
 */
async function startServer([command, ...args]: readonly string[], port: number): Promise<ChildProcess> {
  const server = spawn(command!, [...args, '--no-open', '--port', String(port)], {
    env: {...process.env, HOME},
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await waitForOutput(server, `Typerion answers at http://127.0.0.1:${port}.`);
  return server;
}

/** @sideEffect Stops the command, and settles with its exit code. */
async function stopServer(server: ChildProcess): Promise<number | null> {
  const exiting = once(server, 'exit');
  server.kill('SIGINT');
  const [code] = (await exiting) as [number | null];
  return code;
}

/** @sideEffect Types `title` as the open notebook's title, and leaves the field so it saves. */
async function nameNotebook(page: Page, title: string): Promise<void> {
  const field = page.getByRole('textbox', {name: 'Title', exact: true});
  await field.fill(title);
  await field.press('Tab');
}

/** @sideEffect Opens `text` as a new draft from the start page's Open…. */
async function openNotebook(page: Page, port: number, text: string): Promise<void> {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page
    .getByRole('main')
    .getByLabel('Open…', {exact: true})
    .setInputFiles({name: 'packed.typerion.md', mimeType: 'text/markdown', buffer: Buffer.from(text)});
  await page.waitForURL(EDIT_PATH);
}

/**
 * Opens a Python and an R notebook in turn, in the browser profile at `profile`, and times each from
 * opening to its cell having run. Lists every request that left this machine, or failed to.
 * @sideEffect Starts the command and a browser, and stops both.
 */
async function runLanguages(
  command: readonly string[],
  port: number,
  profile: string,
  proxy: {readonly server: string; readonly bypass: string} | undefined
): Promise<LanguageRun> {
  const server = await startServer(command, port);
  const context = await chromium.launchPersistentContext(profile, {proxy});
  const external = new Set<string>();
  const failed = new Set<string>();
  context.on('request', request => {
    if (!checkIsLocal(request.url())) {
      external.add(new URL(request.url()).host);
    }
  });
  context.on('requestfailed', request => {
    if (!checkIsLocal(request.url())) {
      failed.add(request.url());
    }
  });
  try {
    const page = await context.newPage();
    if (proxy !== undefined) {
      await page.goto(`http://127.0.0.1:${port}/`);
      const reached = await page.evaluate(async url => {
        return fetch(url, {mode: 'no-cors', cache: 'no-store'}).then(
          () => true,
          () => false
        );
      }, UNREACHABLE_PROBE);
      expect(reached, 'The blocked browser still reached the network.').toBe(false);
    }
    const times: Record<string, number> = {};
    for (const [language, text] of Object.entries(LANGUAGE_NOTEBOOKS)) {
      const started = Date.now();
      await openNotebook(page, port, text);
      const status = page
        .getByRole('article', {name: 'Cell answer', exact: true})
        .locator('header > [role="status"][title]');
      await expect.poll(() => status.getAttribute('title'), {timeout: LANGUAGE_RUN_MS}).toMatch(RAN);
      times[language] = Date.now() - started;
    }
    return {times, external: [...external].toSorted(), failed: [...failed].toSorted()};
  } finally {
    await context.close();
    expect(await stopServer(server)).toBe(0);
  }
}

function checkIsLocal(url: string): boolean {
  const {hostname} = new URL(url);
  return hostname === '127.0.0.1' || hostname.endsWith('.localhost') || !url.startsWith('http');
}

function describeRun(run: LanguageRun): string {
  const times = Object.entries(run.times)
    .map(([language, ms]) => `${language} ${(ms / 1000).toFixed(1)} s`)
    .join(', ');
  return `${times}. Hosts asked: ${run.external.join(', ') || 'none'}. Failed: ${run.failed.join(' ') || 'none'}.`;
}

/** @sideEffect Runs `command` and collects its output. */
function run(
  command: string,
  args: readonly string[],
  cwd: string
): Promise<{readonly code: number; readonly stdout: string; readonly stderr: string}> {
  return new Promise(resolve => {
    execFile(command, args, {cwd, maxBuffer: 64 * 1024 * 1024}, (error, stdout, stderr) => {
      resolve({code: error === null ? 0 : Number(error.code ?? 1), stdout, stderr});
    });
  });
}

/** Waits until the server prints `line`, or fails with what it printed instead. */
function waitForOutput(server: ChildProcess, line: string): Promise<void> {
  return new Promise((ready, failing) => {
    const output: string[] = [];
    const timer = setTimeout(
      () => failing(new Error(`No start within ${START_MS} ms:\n${output.join('')}`)),
      START_MS
    );
    const onData = (chunk: Buffer): void => {
      output.push(chunk.toString());
      if (output.join('').includes(line)) {
        clearTimeout(timer);
        ready();
      }
    };
    server.stdout?.on('data', onData);
    server.stderr?.on('data', onData);
    server.once('exit', code => {
      clearTimeout(timer);
      failing(new Error(`The server exited with ${code}:\n${output.join('')}`));
    });
  });
}

/** An app port whose next two ports are free too. */
async function findFreePorts(): Promise<number> {
  const port = await findFreePort();
  const isFree = await Promise.all([port + 1, port + 2].map(checkIsPortFree));
  return isFree.every(Boolean) ? port : findFreePorts();
}

/** @sideEffect Listens on the loopback for a moment. */
async function findFreePort(): Promise<number> {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  await once(probe, 'close');
  if (address === null || typeof address === 'string') {
    throw new Error('The probe listened without a port.');
  }
  return address.port;
}

/** @sideEffect Listens on `port` for a moment. */
async function checkIsPortFree(port: number): Promise<boolean> {
  const probe = createServer();
  probe.listen(port, '127.0.0.1');
  try {
    await once(probe, 'listening');
  } catch {
    return false;
  }
  probe.close();
  await once(probe, 'close');
  return true;
}
