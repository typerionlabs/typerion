/*
 * Types.
 */

export type StepOutcome = 'finished' | 'failed' | 'skipped';

export type SchedulableStep = {
  readonly name: string;
  readonly cellImports: readonly string[] | undefined;
};

type Progress = {
  readonly outcomes: Map<string, StepOutcome>;
  readonly resolve: () => void;
  readonly reject: (reason: unknown) => void;
  remaining: number;
  failure: {readonly reason: unknown} | undefined;
};

type Entry<Step, Context> = {
  readonly context: Context;
  readonly step: Step;
  readonly progress: Progress;
  state: 'queued' | 'running' | 'ending' | 'ended';
};

/**
 * Conflicting reads and writes keep admission order while unrelated lanes make progress.
 * @sideEffect Runs admitted steps and resolves each batch after its own steps end.
 */
export function createRunScheduler<Step extends SchedulableStep, Context, Lane extends string>(hooks: {
  readonly readLane: (step: Step) => Lane;
  readonly checkHasConflict: (
    context: Context,
    step: Step,
    earlierContext: Context,
    earlierStep: Step
  ) => boolean;
  readonly runStep: (context: Context, step: Step) => Promise<StepOutcome>;
  readonly skipStep: (context: Context, step: Step, blockedBy: string) => void;
  readonly onActivityChange?: (activity: 'busy' | 'idle') => void;
}): {
  readonly add: (context: Context, steps: readonly Step[]) => Promise<void>;
  readonly has: (predicate: (context: Context, step: Step) => boolean) => boolean;
  readonly findHasQueued: (predicate: (context: Context, step: Step) => boolean) => boolean;
  readonly readQueued: () => readonly {readonly context: Context; readonly step: Step}[];
  readonly prune: (checkShouldDrop: (context: Context, step: Step) => boolean) => void;
} {
  const entries: Entry<Step, Context>[] = [];
  const busyLanes = new Set<Lane>();
  const dispatchState = {active: false, version: 0};

  function end(entry: Entry<Step, Context>, outcome?: StepOutcome): void {
    if (entry.state === 'ended') {
      return;
    }
    entry.state = 'ended';
    entries.splice(entries.indexOf(entry), 1);
    dispatchState.version += 1;
    if (outcome !== undefined) {
      entry.progress.outcomes.set(entry.step.name, outcome);
    }
    entry.progress.remaining -= 1;
    if (entry.progress.remaining === 0) {
      if (entry.progress.failure !== undefined) {
        entry.progress.reject(entry.progress.failure.reason);
      } else {
        entry.progress.resolve();
      }
    }
    if (entries.length === 0) {
      hooks.onActivityChange?.('idle');
    }
  }

  function fail(entry: Entry<Step, Context>, reason: unknown): void {
    entry.progress.failure ??= {reason};
    end(entry, 'failed');
  }

  function findBlocker(entry: Entry<Step, Context>): string | undefined {
    return entry.step.cellImports?.find(name => {
      const outcome = entry.progress.outcomes.get(name);
      return outcome === 'failed' || outcome === 'skipped';
    });
  }

  function computeHasConflict(entry: Entry<Step, Context>, earlier: Entry<Step, Context>): boolean {
    if (checkIsConflict(entry.step, earlier.step)) {
      return true;
    }
    try {
      return hooks.checkHasConflict(entry.context, entry.step, earlier.context, earlier.step);
    } catch (reason: unknown) {
      if (entry.state === 'queued') {
        fail(entry, reason);
      }
      return true;
    }
  }

  function start(entry: Entry<Step, Context>, lane: Lane): void {
    entry.state = 'running';
    busyLanes.add(lane);
    function settle(outcome: StepOutcome, failure?: {readonly reason: unknown}): void {
      busyLanes.delete(lane);
      if (failure !== undefined) {
        fail(entry, failure.reason);
      } else {
        end(entry, outcome);
      }
      dispatch();
    }
    try {
      hooks.runStep(entry.context, entry.step).then(
        outcome => settle(outcome),
        (reason: unknown) => settle('failed', {reason})
      );
    } catch (reason: unknown) {
      settle('failed', {reason});
    }
  }

  /** @sideEffect Reports a blocked step before resolving its batch. */
  function skip(entry: Entry<Step, Context>, blockedBy: string): void {
    entry.state = 'ending';
    try {
      hooks.skipStep(entry.context, entry.step, blockedBy);
      end(entry, 'skipped');
    } catch (reason: unknown) {
      fail(entry, reason);
    }
  }

  function dispatch(): void {
    if (dispatchState.active) {
      return;
    }
    dispatchState.active = true;
    try {
      for (;;) {
        const version = dispatchState.version;
        const candidate = [...entries].find(entry => {
          const index = entries.indexOf(entry);
          return (
            index !== -1 &&
            entry.state === 'queued' &&
            !entries.slice(0, index).some(earlier => computeHasConflict(entry, earlier)) &&
            entry.state === 'queued' &&
            (findBlocker(entry) !== undefined || computeCanStart(entry))
          );
        });
        if (candidate === undefined && version !== dispatchState.version) {
          continue;
        }
        if (candidate === undefined) {
          return;
        }
        const blocker = findBlocker(candidate);
        if (blocker !== undefined) {
          skip(candidate, blocker);
        } else {
          // `computeCanStart` claims a lane before selecting an entry.
          const lane = lanes.get(candidate);
          if (lane !== undefined) {
            lanes.delete(candidate);
            start(candidate, lane);
          }
        }
      }
    } finally {
      dispatchState.active = false;
    }
  }

  const lanes = new Map<Entry<Step, Context>, Lane>();
  function computeCanStart(entry: Entry<Step, Context>): boolean {
    try {
      const lane = hooks.readLane(entry.step);
      if (entry.state !== 'queued') {
        return false;
      }
      if (busyLanes.has(lane)) {
        return false;
      }
      lanes.set(entry, lane);
      return true;
    } catch (reason: unknown) {
      if (entry.state === 'queued') {
        fail(entry, reason);
      }
      return false;
    }
  }

  return {
    add: (context, steps) => {
      if (steps.length === 0) {
        return Promise.resolve();
      }
      const promise = new Promise<void>((resolve, reject) => {
        const progress: Progress = {
          outcomes: new Map(),
          resolve,
          reject,
          remaining: steps.length,
          failure: undefined
        };
        const wasIdle = entries.length === 0;
        entries.push(...steps.map(step => ({context, step, progress, state: 'queued' as const})));
        dispatchState.version += 1;
        if (wasIdle) {
          hooks.onActivityChange?.('busy');
        }
      });
      dispatch();
      return promise;
    },
    has: predicate =>
      entries.some(
        entry =>
          (entry.state === 'queued' || entry.state === 'running') && predicate(entry.context, entry.step)
      ),
    findHasQueued: predicate =>
      entries.some(entry => entry.state === 'queued' && predicate(entry.context, entry.step)),
    readQueued: () =>
      entries.filter(entry => entry.state === 'queued').map(({context, step}) => ({context, step})),
    prune: checkShouldDrop => {
      try {
        for (let index = entries.length - 1; index >= 0; index -= 1) {
          const entry = entries[index];
          if (
            entry?.state === 'queued' &&
            checkShouldDrop(entry.context, entry.step) &&
            entry.state === 'queued'
          ) {
            end(entry);
          }
        }
      } finally {
        dispatch();
      }
    }
  };
}

/*
 * Helpers.
 */

function checkIsConflict(later: SchedulableStep, earlier: SchedulableStep): boolean {
  return (
    later.name === earlier.name ||
    (later.cellImports?.includes(earlier.name) ?? false) ||
    (earlier.cellImports?.includes(later.name) ?? false)
  );
}
