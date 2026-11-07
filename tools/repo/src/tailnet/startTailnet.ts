/*
 * The tailnet's serving wired to Bun: the Tailscale CLI as a process, the proxy on the network, and
 * the console. It needs nothing but Bun and Node's own modules, so a dev command runs it before an
 * install.
 */

import type {TailnetChoice} from '#/tailnet/tailnetArgs.ts';
import {startTailnetProxy} from '#/tailnet/tailnetProxy.ts';
import {announceTailnet, serveTailnet, waitForServers} from '#/tailnet/tailnetServing.ts';
import type {ServedTailnet} from '#/tailnet/tailnetServing.ts';
import type {TailnetServer} from '#/tailnet/tailnetSummary.ts';

/*
 * Constants.
 */

/** How often each shown server is asked whether it's up, before the addresses are printed. */
const READY_POLL_MS = 250;

/**
 * Past a cold dev server's first page, which compiles the app before it answers. A shorter wait drops
 * that request, and the server logs the dropped connection as an error.
 */
const READY_TIMEOUT_MS = 60_000;

/*
 * Helpers.
 */

/**
 * The tailnet served for `servers`, unless `choice` keeps them on the loopback or Tailscale isn't up.
 * @sideEffect Runs the Tailscale CLI, listens on the Tailscale addresses, and may print a note.
 */
export function startTailnet(
  servers: readonly TailnetServer[],
  choice: TailnetChoice
): Promise<ServedTailnet | undefined> {
  return serveTailnet(servers, choice, {run: runCli, startProxy: startTailnetProxy, print: console.log});
}

/**
 * Prints the tailnet's addresses once the shown servers answer, unless `exited` settles first.
 * @sideEffect Polls the servers, and prints.
 */
export function announceWhenAnswering(served: ServedTailnet, exited: Promise<unknown>): Promise<void> {
  return announceTailnet(served, exited, {
    checkIsAnswering,
    pause: () => Bun.sleep(READY_POLL_MS),
    print: console.log
  });
}

/**
 * Whether every one of `urls` answers before `exited` settles.
 * @sideEffect Polls the servers.
 */
export function waitUntilAnswering(
  urls: readonly string[],
  exited: Promise<unknown>
): Promise<'answering' | 'exited'> {
  return waitForServers(urls, exited, {checkIsAnswering, pause: () => Bun.sleep(READY_POLL_MS)});
}

/**
 * The CLI's output, or `undefined` when it's missing, fails, or outlasts `timeoutMs`. Bun Shell takes
 * no timeout, and a stuck daemon would hold the dev command forever, so this spawns the CLI itself.
 * @sideEffect Runs a process.
 */
async function runCli(cli: string, args: readonly string[], timeoutMs: number): Promise<string | undefined> {
  if (!(await checkIsFound(cli))) {
    return undefined;
  }
  const child = Bun.spawn([cli, ...args], {
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
    timeout: timeoutMs
  });
  const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return exitCode === 0 ? stdout : undefined;
}

/** Whether `cli` is a file, when it's a path, or a command on the PATH. */
async function checkIsFound(cli: string): Promise<boolean> {
  if (cli.startsWith('/')) {
    return Bun.file(cli).exists();
  }
  return Bun.which(cli) !== null;
}

/** Whether a server answers `url` at all, with any status. */
async function checkIsAnswering(url: string): Promise<boolean> {
  try {
    await fetch(url, {signal: AbortSignal.timeout(READY_TIMEOUT_MS)});
    return true;
  } catch {
    return false;
  }
}
