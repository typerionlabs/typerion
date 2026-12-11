import assert from 'node:assert/strict';

import fc from 'fast-check';
import {test} from 'vitest';

import {exerciseOrderings, ORDERING_SEED, orderingSequences} from '#/runOrderings.fixture.ts';
import type {Command} from '#/runOrderings.fixture.ts';

/*
 * Types.
 */

type Regression = {readonly name: string; readonly commands: readonly Command[]};

/*
 * Constants.
 */

const SUITE_RUNS = 50;
// Distinct shrinks from the readiness fault remain runnable without the generator.
const REGRESSIONS: readonly Regression[] = [
  {
    name: 'add → run → edit (seed 0)',
    commands: [
      {op: 'add', target: 0, source: 0},
      {op: 'run', target: 0, source: 0},
      {op: 'edit', target: 13, source: 0}
    ]
  },
  {
    name: 'run → move → add (seed 500, 13000)',
    commands: [
      {op: 'run', target: 0, source: 0},
      {op: 'move', target: 11, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'control → move → add (seed 1000, 14000, 16500)',
    commands: [
      {op: 'control', target: 0, source: 0},
      {op: 'move', target: 5, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'control → move → add (seed 1500)',
    commands: [
      {op: 'control', target: 0, source: 0},
      {op: 'move', target: 11, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'run → edit → add (seed 2000, 13500, 15500)',
    commands: [
      {op: 'run', target: 0, source: 0},
      {op: 'edit', target: 11, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'delete → run → edit (seed 2500)',
    commands: [
      {op: 'delete', target: 0, source: 0},
      {op: 'run', target: 6, source: 0},
      {op: 'edit', target: 9, source: 0}
    ]
  },
  {
    name: 'move → control → move → add (seed 3000)',
    commands: [
      {op: 'move', target: 11, source: 7},
      {op: 'control', target: 0, source: 0},
      {op: 'move', target: 7, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'run → move (seed 3500, 7500)',
    commands: [
      {op: 'run', target: 0, source: 0},
      {op: 'move', target: 5, source: 0}
    ]
  },
  {
    name: 'run → move → add (seed 4000, 9000)',
    commands: [
      {op: 'run', target: 0, source: 0},
      {op: 'move', target: 5, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'control → edit (seed 4500, 19000)',
    commands: [
      {op: 'control', target: 0, source: 0},
      {op: 'edit', target: 11, source: 0}
    ]
  },
  {
    name: 'delete → control → edit (seed 5000)',
    commands: [
      {op: 'delete', target: 0, source: 0},
      {op: 'control', target: 0, source: 0},
      {op: 'edit', target: 4, source: 0}
    ]
  },
  {
    name: 'add → control → move → add (seed 5500)',
    commands: [
      {op: 'add', target: 7, source: 0},
      {op: 'control', target: 0, source: 0},
      {op: 'move', target: 13, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'run → edit → add (seed 6000, 18500)',
    commands: [
      {op: 'run', target: 0, source: 0},
      {op: 'edit', target: 5, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'add → run → edit → add (seed 6500)',
    commands: [
      {op: 'add', target: 0, source: 0},
      {op: 'run', target: 0, source: 0},
      {op: 'edit', target: 6, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'control → edit (seed 7000)',
    commands: [
      {op: 'control', target: 0, source: 0},
      {op: 'edit', target: 5, source: 0}
    ]
  },
  {
    name: 'delete → run → edit → add (seed 8000)',
    commands: [
      {op: 'delete', target: 0, source: 0},
      {op: 'run', target: 1, source: 0},
      {op: 'edit', target: 9, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'run → edit (seed 8500)',
    commands: [
      {op: 'run', target: 0, source: 0},
      {op: 'edit', target: 11, source: 0}
    ]
  },
  {
    name: 'control → move (seed 9500)',
    commands: [
      {op: 'control', target: 0, source: 0},
      {op: 'move', target: 11, source: 0}
    ]
  },
  {
    name: 'control → edit → add (seed 10000, 12500)',
    commands: [
      {op: 'control', target: 0, source: 0},
      {op: 'edit', target: 11, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'delete → delete → control → move (seed 10500)',
    commands: [
      {op: 'delete', target: 0, source: 0},
      {op: 'delete', target: 0, source: 0},
      {op: 'control', target: 0, source: 0},
      {op: 'move', target: 7, source: 0}
    ]
  },
  {
    name: 'add → add → control → move → add (seed 11000)',
    commands: [
      {op: 'add', target: 0, source: 0},
      {op: 'add', target: 0, source: 0},
      {op: 'control', target: 0, source: 0},
      {op: 'move', target: 7, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'add → run → edit → add (seed 11500, 12000)',
    commands: [
      {op: 'add', target: 0, source: 0},
      {op: 'run', target: 0, source: 0},
      {op: 'edit', target: 13, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'delete → add → run → edit → add (seed 14500)',
    commands: [
      {op: 'delete', target: 0, source: 0},
      {op: 'add', target: 5, source: 0},
      {op: 'run', target: 15, source: 0},
      {op: 'edit', target: 4, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'add → run → move → add (seed 15000)',
    commands: [
      {op: 'add', target: 0, source: 0},
      {op: 'run', target: 0, source: 0},
      {op: 'move', target: 13, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'delete → run → move (seed 16000)',
    commands: [
      {op: 'delete', target: 0, source: 0},
      {op: 'run', target: 1, source: 0},
      {op: 'move', target: 14, source: 0}
    ]
  },
  {
    name: 'add → run → move → add (seed 17000)',
    commands: [
      {op: 'add', target: 0, source: 0},
      {op: 'run', target: 0, source: 0},
      {op: 'move', target: 6, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'add → move → run → move (seed 17500)',
    commands: [
      {op: 'add', target: 7, source: 0},
      {op: 'move', target: 6, source: 1},
      {op: 'run', target: 0, source: 0},
      {op: 'move', target: 8, source: 0}
    ]
  },
  {
    name: 'control → edit → add (seed 18000)',
    commands: [
      {op: 'control', target: 0, source: 0},
      {op: 'edit', target: 5, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  },
  {
    name: 'delete → control → edit → add (seed 19500)',
    commands: [
      {op: 'delete', target: 0, source: 0},
      {op: 'control', target: 0, source: 0},
      {op: 'edit', target: 4, source: 0},
      {op: 'add', target: 0, source: 0}
    ]
  }
];

/*
 * Tests.
 */

test('edit and run orderings preserve liveness, freshness, prose readiness and Run all outputs', async () => {
  await fc.assert(
    fc.asyncProperty(orderingSequences, async commands => {
      await exerciseOrderings(commands);
    }),
    {seed: ORDERING_SEED, numRuns: SUITE_RUNS}
  );
});

for (const regression of REGRESSIONS) {
  test(`single-cell readiness: ${regression.name}`, async () => {
    const observed = await exerciseOrderings(regression.commands);
    assert(observed.text > 0, 'The original prose transition must still be exercised');
  });
}
