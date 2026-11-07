/*
 * `bun run dev`: builds `ui`'s and the editor's styles, then runs every workspace's dev task. The
 * servers listen on this machine's loopback alone. With `--tailscale`, as `bun run dev:tailscale` passes
 * it, the local app is also served on the tailnet, over HTTPS at this machine's tailnet name, so a phone
 * on the tailnet opens it as a secure page.
 */

import {fileURLToPath} from 'node:url';

import {$} from 'bun';

import {DEV_SERVERS} from '#/devServers.ts';
import {announceWhenAnswering, startTailnet} from '#/tailnet/startTailnet.ts';
import {parseTailnetArgs} from '#/tailnet/tailnetArgs.ts';
import {computeServerEnv} from '#/tailnet/tailnetServing.ts';

/*
 * Constants.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * The repo root's own package, left out of the workspaces' dev tasks: its `dev` is this script, which
 * would start itself again.
 */
const ROOT_PACKAGE = 'typerion';

const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

/** What a shell reports for a process ended by `SIGKILL`. */
const FORCED_EXIT_CODE = 137;

/*
 * Script.
 */

const tailnetChoice = parseTailnetArgs(process.argv.slice(2));

await $`vp run --filter @typerionlabs/ui codegen`.cwd(REPO_ROOT);
await $`vp run --filter @typerionlabs/editor codegen`.cwd(REPO_ROOT);

const tailnet = await startTailnet(DEV_SERVERS, tailnetChoice);

// The tasks get a process group of their own, so a signal reaches every process under them, a stuck
// grandchild holding a port among them. Away from the terminal's group they read no input from it.
const devTasks = Bun.spawn(['vp', 'run', '--filter', `!${ROOT_PACKAGE}`, '--parallel', 'dev'], {
  cwd: REPO_ROOT,
  env: computeServerEnv(process.env, tailnet),
  stdio: ['ignore', 'inherit', 'inherit'],
  detached: true
});

// Ctrl+C reaches this process alone, which passes it to the tasks' group and waits for them, so the
// tailnet's proxies outlast the servers behind them. A second signal means the tasks are stuck, so it
// kills their whole group and leaves at once.
const shutdown = {signalCount: 0};
for (const signal of SHUTDOWN_SIGNALS) {
  process.on(signal, () => {
    shutdown.signalCount += 1;
    if (shutdown.signalCount === 1) {
      signalGroup(devTasks.pid, signal);
      return;
    }
    signalGroup(devTasks.pid, 'SIGKILL');
    process.exit(FORCED_EXIT_CODE);
  });
}

if (tailnet !== undefined) {
  void announceWhenAnswering(tailnet, devTasks.exited);
}

const exitCode = await devTasks.exited;
await tailnet?.stop();
process.exit(exitCode);

/*
 * Helpers.
 */

/**
 * Sends `signal` to every process in the group `leaderPid` leads. A group that has already ended
 * needs none.
 * @sideEffect Signals processes.
 */
function signalGroup(leaderPid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-leaderPid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
      throw error;
    }
  }
}
