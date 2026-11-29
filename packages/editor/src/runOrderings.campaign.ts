import {spawnSync} from 'node:child_process';
import {parseArgs} from 'node:util';

import fc from 'fast-check';

/*
 * Constants.
 */

const BATCH_SIZE = 500;
const {values} = parseArgs({
  options: {
    seed: {type: 'string', default: '40402026'},
    runs: {type: 'string', default: '5000'},
    path: {type: 'string'},
    worker: {type: 'boolean', default: false}
  }
});
const seed = readInteger(values.seed, 'seed');
const runs = readInteger(values.runs, 'runs');
if (runs < 1) {
  throw new Error('runs must be a positive integer.');
}

/*
 * Script.
 */

console.log(`Ordering campaign: seed=${seed}, runs=${runs}, path=${values.path ?? '0'}`);
if (values.worker) {
  await runBatch();
} else {
  runCampaign();
}

/*
 * Helpers.
 */

/** @sideEffect Runs fresh Node processes so module realms cannot accumulate across the campaign. */
function runCampaign(): void {
  for (const batch of listBatches()) {
    const child = spawnSync(
      process.execPath,
      [
        '--import',
        'vite-plus/register',
        '--experimental-vm-modules',
        new URL(import.meta.url).pathname,
        '--worker',
        '--seed',
        String(seed),
        '--runs',
        String(batch.count),
        '--path',
        batch.path
      ],
      {stdio: 'inherit'}
    );
    if (child.status !== 0) {
      console.error('Campaign worker failed:', child.status, child.signal, child.error);
      process.exitCode = 1;
      return;
    }
  }
  console.log(`Campaign completed; seed=${seed}, requested runs=${runs}, path=${values.path ?? '0'}`);
}

function listBatches(): readonly {readonly count: number; readonly path: string}[] {
  if (values.path !== undefined) {
    return [{count: runs, path: values.path}];
  }
  return Array.from({length: Math.ceil(runs / BATCH_SIZE)}, (_, index) => ({
    count: Math.min(BATCH_SIZE, runs - index * BATCH_SIZE),
    path: String(index * BATCH_SIZE)
  }));
}

/** @sideEffect Executes and shrinks one bounded replay segment, printing an exact failure replay. */
async function runBatch(): Promise<void> {
  // The parent must not initialize compiler WASM or retain module realms between bounded workers.
  const {exerciseOrderings, orderingSequences} = await import('#/runOrderings.fixture.ts');
  const observations = {text: 0, convergence: 0};
  const result = await fc.check(
    fc.asyncProperty(orderingSequences, async commands => {
      const observed = await exerciseOrderings(commands);
      observations.text += observed.text;
      observations.convergence += observed.convergence;
    }),
    {seed, numRuns: runs, path: values.path ?? '0'}
  );
  console.log(
    JSON.stringify({
      seed,
      path: values.path,
      sequences: result.numRuns,
      observations,
      rssMiB: Math.round(process.memoryUsage().rss / 1024 / 1024)
    })
  );
  if (result.failed) {
    console.error('Shrunk sequence:', JSON.stringify(result.counterexample));
    console.error(result.errorInstance);
    console.error(
      `Replay: bun run --cwd packages/editor campaign --seed ${result.seed} --runs 1 --path '${result.counterexamplePath}'`
    );
    process.exitCode = 1;
  }
}

function readInteger(value: string, name: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`${name} must be an integer.`);
  }
  return parsed;
}
