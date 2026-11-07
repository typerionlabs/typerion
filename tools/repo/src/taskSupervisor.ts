/*
 * Runs a dev command's long-lived tasks, each in a process group of its own, and stops them together.
 * A signal reaches every process in a group, a stuck grandchild holding a port among them. Every
 * process start, signal and exit goes through the caller's `deps`.
 */

/*
 * Types.
 */

/** A running group of tasks: its leader's pid, which names the group, and its exit code to come. */
export type TaskGroup = {readonly pid: number; readonly exited: Promise<number>};

/** A signal that asks the tasks to stop, as Ctrl+C or a process manager sends it. */
export type ShutdownSignal = 'SIGINT' | 'SIGTERM';

/** How tasks start, how a group is signalled, and how the command leaves. */
export type SupervisorDeps = {
  readonly spawn: (
    command: readonly string[],
    env: Readonly<Record<string, string | undefined>>
  ) => TaskGroup;
  readonly signalGroup: (pid: number, signal: ShutdownSignal | 'SIGKILL') => void;
  readonly exit: (code: number) => void;
};

/*
 * Constants.
 */

/** What a shell reports for a process ended by `SIGKILL`. */
const FORCED_EXIT_CODE = 137;

/*
 * Helpers.
 */

/**
 * A supervisor for task groups. `onSignal` passes the first shutdown signal to every group and lets
 * them stop, and a second, which means a group is stuck, kills every group and leaves at once.
 * `waitForFirstExit` answers the first group's exit code once every group has stopped.
 * @sideEffect Starts, signals and stops processes, through `deps`.
 */
export function createTaskSupervisor(deps: SupervisorDeps) {
  const groups: TaskGroup[] = [];
  const shutdown = {signalCount: 0};
  return {
    start: (command: readonly string[], env: Readonly<Record<string, string | undefined>>): TaskGroup => {
      const group = deps.spawn(command, env);
      groups.push(group);
      return group;
    },
    /** Settles when any group started so far exits. */
    anyExited: (): Promise<number> => Promise.race(groups.map(group => group.exited)),
    onSignal: (signal: ShutdownSignal): void => {
      shutdown.signalCount += 1;
      if (shutdown.signalCount === 1) {
        signalAll(groups, signal, deps);
        return;
      }
      signalAll(groups, 'SIGKILL', deps);
      deps.exit(FORCED_EXIT_CODE);
    },
    waitForFirstExit: async (): Promise<number> => {
      const exitCode = await Promise.race(groups.map(group => group.exited));
      signalAll(groups, 'SIGTERM', deps);
      await Promise.all(groups.map(group => group.exited));
      return exitCode;
    }
  };
}

function signalAll(
  groups: readonly TaskGroup[],
  signal: ShutdownSignal | 'SIGKILL',
  deps: SupervisorDeps
): void {
  for (const group of groups) {
    deps.signalGroup(group.pid, signal);
  }
}
