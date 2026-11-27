import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

import {computeGatePlan} from '#/gatePlan.ts';
import type {GateStep} from '#/gatePlan.ts';

/*
 * Constants.
 */

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const MS_PER_SECOND = 1000;

/*
 * Script.
 */

try {
  const selection = readSelection();
  const steps = computeGatePlan(selection.files).map(step =>
    step.name === 'fallow:audit'
      ? {...step, command: [...step.command, '--base', selection.base] as const}
      : step
  );
  console.log(JSON.stringify({mode: 'shadow', ...selection, steps}, undefined, 2));
  if (!selection.isPlan) {
    requireCommittedHead(selection.head);
    await runSteps(steps);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

/*
 * Helpers.
 */

/** @sideEffect Reads the committed diff without changing the checkout. */
function readSelection() {
  const args = process.argv.slice(2);
  const {values, positionals} = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    options: {plan: {type: 'boolean'}, head: {type: 'string', default: 'HEAD'}},
    allowPositionals: true
  });
  if (positionals.length !== 1) {
    throw new Error('Usage: bun run gate -- <base-ref> [--plan] [--head <revision>]');
  }
  const base = git(['rev-parse', '--verify', '--end-of-options', `${positionals[0]}^{commit}`]).trim();
  const head = git(['rev-parse', '--verify', '--end-of-options', `${values.head}^{commit}`]).trim();
  const files = git(['diff', '--name-only', '--no-renames', '-z', base, head, '--'])
    .split('\0')
    .filter(Boolean);
  return {base, head, files, isPlan: values.plan === true};
}

/** @sideEffect Refuses execution against source other than the selected committed tree. */
function requireCommittedHead(head: string): void {
  if (head !== git(['rev-parse', 'HEAD']).trim()) {
    throw new Error('--head is selection-only with --plan. Check out the revision before running its gate.');
  }
  if (git(['status', '--porcelain', '--untracked-files=normal']).trim() !== '') {
    throw new Error('The gate executes committed source. Run it from a clean committed checkout.');
  }
}

/** @sideEffect Executes independent proof steps and forwards termination to the current child. */
async function runSteps(steps: readonly GateStep[]): Promise<void> {
  const started = performance.now();
  const failures = new Set<string>();
  const controller = new AbortController();
  const stop = (): void => controller.abort();
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  try {
    for (const step of steps) {
      if (controller.signal.aborted) {
        break;
      }
      if ((await runStep(step, controller.signal, failures)) === 'stop') {
        break;
      }
    }
  } finally {
    process.removeListener('SIGTERM', stop);
    process.removeListener('SIGINT', stop);
  }
  finishGate(started, failures, controller.signal);
}

/** @sideEffect Runs one selected command and records its real exit status and wall time. */
async function runStep(
  step: GateStep,
  signal: AbortSignal,
  failures: Set<string>
): Promise<'continue' | 'stop'> {
  const started = performance.now();
  const [command, ...args] = step.command;
  console.log(`GATE START ${step.name}: ${step.why}`);
  const child = spawn(command, args, {cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit']});
  const terminate = (): void => {
    child.kill('SIGTERM');
  };
  signal.addEventListener('abort', terminate, {once: true});
  try {
    const [status] = (await once(child, 'exit')) as [number | null];
    const code = status ?? 1;
    console.log(
      `GATE END ${step.name} rc=${code} seconds=${((performance.now() - started) / MS_PER_SECOND).toFixed(2)}`
    );
    if (code === 0) {
      return 'continue';
    }
    failures.add(step.name);
    return step.phase === 'prerequisite' ? 'stop' : 'continue';
  } finally {
    signal.removeEventListener('abort', terminate);
  }
}

/** @sideEffect Reads Git state without changing the checkout. */
function git(args: readonly string[]): string {
  const result = spawnSync('git', ['-C', ROOT, ...args], {encoding: 'utf8'});
  if (result.status !== 0) {
    throw new Error(result.error?.message ?? result.stderr.trim());
  }
  return result.stdout;
}

/** @sideEffect Reports the gate outcome and sets the process exit status. */
function finishGate(started: number, failures: ReadonlySet<string>, signal: AbortSignal): void {
  const failedNames = failures.size === 0 ? 'none' : [...failures].join(', ');
  console.log(
    `GATE shadow: ${((performance.now() - started) / MS_PER_SECOND).toFixed(2)} seconds; failures: ${failedNames}. Full-pass policy is unchanged.`
  );
  process.exitCode = signal.aborted ? 143 : Number(failures.size > 0);
}
