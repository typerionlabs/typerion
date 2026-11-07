/*
 * The task supervisor wired to Bun: each group of dev tasks is a detached process, so it leads a group
 * of its own, and this process receives Ctrl+C alone. It passes the signal to the groups and waits for
 * them, so the tailnet's proxies outlast the servers behind them.
 */

import {fileURLToPath} from 'node:url';

import {createTaskSupervisor} from '#/taskSupervisor.ts';

/*
 * Constants.
 */

/** The repo root, where each dev command runs its tasks. */
export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

/*
 * Helpers.
 */

/**
 * A supervisor whose groups run from the repo root and stop on this process's shutdown signals.
 * Away from the terminal's group, tasks read no input from it.
 * @sideEffect Listens for shutdown signals.
 */
export function superviseDevTasks(): ReturnType<typeof createTaskSupervisor> {
  const supervisor = createTaskSupervisor({
    spawn: (command, env) =>
      Bun.spawn([...command], {cwd: REPO_ROOT, env, stdio: ['ignore', 'inherit', 'inherit'], detached: true}),
    signalGroup,
    exit: code => process.exit(code)
  });
  for (const signal of SHUTDOWN_SIGNALS) {
    process.on(signal, () => supervisor.onSignal(signal));
  }
  return supervisor;
}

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
