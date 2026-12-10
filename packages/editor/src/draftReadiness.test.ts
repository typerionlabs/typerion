import type {Cell} from '@typerionlabs/format';
import {describe, expect, it} from 'vitest';

import {deriveDraftReadiness, INITIAL_DRAFT_OBSERVATION, listEmptyCodeCells} from '#/draftReadiness.ts';
import type {DraftObservation} from '#/draftReadiness.ts';
import {prepareRunSignatures, prepareRunSources} from '#/readerProgram.ts';
import {applyRuntimeMessage, IDLE_RUN, NO_RUN} from '#/runStates.ts';

/*
 * Constants.
 */

const green = {
  kind: 'checked',
  errorCount: 0,
  isEveryErrorATypeError: true,
  notebookProblem: undefined
} as const;
/** A notebook with no diagram, whose diagram check has nothing to wait for. */
const NO_DIAGRAMS = {kind: 'checked', errorCount: 0} as const;

const signatureByCell = new Map(['a', 'b', 'c', 'd'].map(name => [name, `program:${name}`]));
const settled = {
  revision: 1,
  check: green,
  names: ['a', 'b', 'c', 'd'],
  emptyCells: new Set<string>(),
  signatureByCell,
  blockedReason: undefined
};
const observation: DraftObservation = {
  ...INITIAL_DRAFT_OBSERVATION,
  revision: 1,
  settled,
  admission: {
    revision: 1,
    frameKey: 0,
    runId: 1,
    scope: 'near',
    signatureByCell,
    previous: new Map()
  }
};

/*
 * Tests.
 */

describe('draft readiness', () => {
  it('reads as checking until the diagram check has answered for the text as it stands', () => {
    expect(deriveDraftReadiness(observation, NO_RUN, 0, {kind: 'checking'}).check).toEqual({
      kind: 'checking'
    });
    const failed = {kind: 'crashed', message: 'The diagram check couldn’t run.'} as const;
    expect(deriveDraftReadiness(observation, NO_RUN, 0, failed).check).toEqual({
      ...failed,
      cause: 'diagram-check'
    });
  });

  it('names the type checker as the cause of its own crash, whatever the diagrams say', () => {
    const crashed = {kind: 'crashed', cause: 'type-checker', message: 'tsrs stopped.'} as const;
    const failedDiagrams = {kind: 'crashed', message: 'The diagram check couldn’t run.'} as const;
    const observed = {...observation, settled: {...settled, check: crashed}};
    expect(deriveDraftReadiness(observed, NO_RUN, 0, failedDiagrams).check).toEqual(crashed);
  });

  it('counts a diagram that won’t draw as an error, not a type error', () => {
    expect(deriveDraftReadiness(observation, NO_RUN, 0, {kind: 'checked', errorCount: 1}).check).toEqual({
      ...green,
      errorCount: 1,
      isEveryErrorATypeError: false
    });
  });

  it('does not expose an older green check or run after an edit', () => {
    const result = deriveDraftReadiness({...observation, revision: 2}, NO_RUN, 0, NO_DIAGRAMS);
    expect(result.check).toEqual({kind: 'checking'});
    expect(result.run.freshness).toBe('stale');
    expect(
      deriveDraftReadiness(
        {...observation, revision: 2, settled: {...settled, revision: 2}},
        NO_RUN,
        0,
        NO_DIAGRAMS
      ).check
    ).toEqual(green);
  });

  it('distinguishes changed execution inputs from a replaced runtime', () => {
    const replaced = deriveDraftReadiness(observation, NO_RUN, 1, NO_DIAGRAMS).run;
    expect(replaced).toMatchObject({freshness: 'stale', hasSourceChanges: false});
    const signatures = new Map(signatureByCell).set('a', 'changed source');
    const edited = {
      ...observation,
      revision: 2,
      settled: {...settled, revision: 2, signatureByCell: signatures}
    };
    expect(deriveDraftReadiness(edited, NO_RUN, 0, NO_DIAGRAMS).run).toMatchObject({
      freshness: 'stale',
      hasSourceChanges: true
    });
    const refused = {...observation, settled: {...settled, blockedReason: 'Runtime unavailable'}};
    expect(deriveDraftReadiness(refused, NO_RUN, 0, NO_DIAGRAMS).run.hasSourceChanges).toBe(false);
  });

  it('distinguishes held, running, failed and skipped cells and keeps uncaught errors independent', () => {
    const run = {
      ...NO_RUN,
      uncaught: 'timer failed',
      cells: new Map([
        ['a', {...IDLE_RUN, status: 'running' as const}],
        ['b', {...IDLE_RUN, status: 'failed' as const}],
        ['c', {...IDLE_RUN, status: 'skipped' as const}]
      ])
    };
    expect(deriveDraftReadiness(observation, run, 0, NO_DIAGRAMS).run).toMatchObject({
      freshness: 'current',
      running: ['a'],
      failed: ['b'],
      skipped: ['c'],
      unrun: ['d'],
      uncaught: 'timer failed'
    });
  });

  it('keeps completed code current after checked text edits but rejects changed execution inputs', () => {
    const cells = new Map(
      settled.names.map(name => [name, {...IDLE_RUN, status: 'finished' as const, completedRevision: 1}])
    );
    const run = {...NO_RUN, cells, lastRunSignatureByCell: signatureByCell};
    const edited = {...observation, revision: 2};
    expect(deriveDraftReadiness(edited, run, 0, NO_DIAGRAMS).run.freshness).toBe('stale');
    const checked = {...edited, settled: {...settled, revision: 2}};
    expect(deriveDraftReadiness(checked, run, 0, NO_DIAGRAMS).run).toMatchObject({
      freshness: 'current',
      unrun: []
    });
    expect(deriveDraftReadiness(checked, run, 1, NO_DIAGRAMS).run.freshness).toBe('stale');
    const changed = new Map(signatureByCell).set('a', 'changed source or imports');
    const changedCheck = {...checked, settled: {...checked.settled, signatureByCell: changed}};
    expect(deriveDraftReadiness(changedCheck, run, 0, NO_DIAGRAMS).run.freshness).toBe('stale');
    const blocked = {...checked, settled: {...checked.settled, signatureByCell: undefined}};
    expect(deriveDraftReadiness(blocked, run, 0, NO_DIAGRAMS).run.freshness).toBe('stale');
    const refused = {...checked, settled: {...checked.settled, blockedReason: 'Input unavailable'}};
    expect(deriveDraftReadiness(refused, run, 0, NO_DIAGRAMS).run.freshness).toBe('stale');
  });

  it('keeps a single-cell run current after checked plain text edits and moves', () => {
    const partial = {
      ...observation,
      admission: {...observation.admission!, scope: 'all' as const}
    };
    const pending = prepareRunSignatures(prepareRunSources(NO_RUN, 1, new Map()), 1, signatureByCell, ['a']);
    const finished = applyRuntimeMessage(pending, {
      channel: 'typerion-runtime',
      type: 'cell-finished',
      runId: 1,
      name: 'a',
      durationMs: 1,
      exports: [],
      controls: []
    });
    const run = applyRuntimeMessage(finished, {
      channel: 'typerion-runtime',
      type: 'run-finished',
      runId: 1
    });
    const before = deriveDraftReadiness(partial, run, 0, NO_DIAGRAMS).run;
    for (const revision of [2, 3]) {
      const checked = {...partial, revision, settled: {...settled, revision}};
      expect(deriveDraftReadiness(checked, run, 0, NO_DIAGRAMS).run).toEqual(before);
      expect(deriveDraftReadiness(checked, run, 0, NO_DIAGRAMS).run).toMatchObject({
        freshness: 'current',
        unrun: ['b', 'c', 'd']
      });
    }
  });

  it.each([
    new Map([...signatureByCell].toReversed()),
    new Map([...signatureByCell].filter(([name]) => name !== 'b')),
    new Map(signatureByCell).set('new', 'new executable cell')
  ])('rejects reordered, removed or added executable cells: %j', signatures => {
    const checked = {
      ...observation,
      revision: 2,
      settled: {...settled, revision: 2, signatureByCell: signatures}
    };
    expect(deriveDraftReadiness(checked, NO_RUN, 0, NO_DIAGRAMS).run.freshness).toBe('stale');
  });

  it('does not let an unrelated completed admission validate changed source or inputs', () => {
    const cells = new Map(
      settled.names.map(name => [name, {...IDLE_RUN, status: 'finished' as const, completedRevision: 1}])
    );
    const previous = {
      ...observation,
      admission: {...observation.admission!, scope: 'all' as const, previous: cells}
    };
    const changed = {
      ...NO_RUN,
      cells: new Map(cells).set('b', {...cells.get('b')!, outdated: [{name: 'a', kind: 'changed' as const}]}),
      lastRunSignatureByCell: new Map(signatureByCell).set('a', 'previous source')
    };
    expect(deriveDraftReadiness(previous, changed, 0, NO_DIAGRAMS).run).toMatchObject({
      unrun: ['a', 'b'],
      hasSourceChanges: true
    });
    const current = {...changed, cells, lastRunSignatureByCell: signatureByCell};
    expect(deriveDraftReadiness(previous, current, 0, NO_DIAGRAMS).run).toMatchObject({
      unrun: [],
      hasSourceChanges: false
    });
  });

  it('allows a completed failure after a source edit to keep its previous output', () => {
    const cells = new Map(
      settled.names.map(name => [name, {...IDLE_RUN, status: 'finished' as const, completedRevision: 1}])
    );
    const previous = {
      ...observation,
      admission: {...observation.admission!, scope: 'all' as const, previous: cells}
    };
    const edited = {
      ...NO_RUN,
      cells: new Map(cells).set('a', {...cells.get('a')!, outdated: 'code' as const}),
      lastRunSignatureByCell: signatureByCell
    };
    const failed = applyRuntimeMessage(edited, {
      channel: 'typerion-runtime',
      type: 'cell-failed',
      runId: 1,
      name: 'a',
      durationMs: 1,
      error: 'Intentional failure'
    });
    expect(deriveDraftReadiness(previous, failed, 0, NO_DIAGRAMS).run).toMatchObject({
      unrun: [],
      failed: ['a'],
      hasSourceChanges: false
    });
    expect(deriveDraftReadiness(previous, failed, 1, NO_DIAGRAMS).run.hasSourceChanges).toBe(false);
  });

  it('does not treat output retained across runtime replacement as a new execution', () => {
    const old = {...IDLE_RUN, status: 'finished' as const, completedRevision: 1};
    const run = {...NO_RUN, cells: new Map([['a', old]]), lastRunSignatureByCell: signatureByCell};
    expect(deriveDraftReadiness(observation, run, 1, NO_DIAGRAMS).run.freshness).toBe('stale');
    const replacement = {
      ...observation,
      admission: {...observation.admission!, frameKey: 1, previous: run.cells}
    };
    expect(deriveDraftReadiness(replacement, run, 1, NO_DIAGRAMS).run.unrun).toContain('a');
    const moved = {...run, cells: new Map([['a', {...old, picks: {...old.picks, revision: 1}}]])};
    expect(deriveDraftReadiness(replacement, moved, 1, NO_DIAGRAMS).run.unrun).toContain('a');
    const finished = {...run, cells: new Map([['a', {...old, completedRevision: 2}]])};
    expect(deriveDraftReadiness(replacement, finished, 1, NO_DIAGRAMS).run.unrun).not.toContain('a');
  });

  it('waits for a full admission to settle before accepting unchanged cached outputs', () => {
    const old = {...IDLE_RUN, status: 'finished' as const, completedRevision: 1};
    const run = {
      ...NO_RUN,
      cells: new Map([['a', old]]),
      lastRunSignatureByCell: signatureByCell,
      sourcesByRun: new Map([[1, new Map()]])
    };
    const full: DraftObservation = {
      ...observation,
      admission: {...observation.admission!, scope: 'all', previous: run.cells}
    };
    const pending = {...run, pendingRunId: 1};
    expect(deriveDraftReadiness(full, pending, 0, NO_DIAGRAMS).run).toMatchObject({
      isPreparing: true,
      unrun: ['a', 'b', 'c', 'd']
    });
    expect(deriveDraftReadiness(full, run, 0, NO_DIAGRAMS).run).toMatchObject({
      isPreparing: false,
      unrun: ['b', 'c', 'd']
    });
  });

  it('never counts a cell with no code as unrun, and keeps the rule for one with code', () => {
    const withEmpty = {...observation, settled: {...settled, emptyCells: new Set(['a', 'd'])}};
    expect(deriveDraftReadiness(withEmpty, NO_RUN, 0, NO_DIAGRAMS).run.unrun).toEqual(['b', 'c']);
  });

  it('lists a code cell with no code, whitespace aside, but not a comment, text or data', () => {
    const cell = (name: string, language: Cell['language'], source: string) =>
      ({name, language, source}) as Cell;
    expect(
      listEmptyCodeCells([
        cell('blank', 'ts', ''),
        cell('spaces', 'r', ' \n\t '),
        cell('comment', 'ts', '// todo'),
        cell('code', 'py', 'x = 1'),
        cell('text', 'md', ''),
        cell('table', 'data', '')
      ])
    ).toEqual(new Set(['blank', 'spaces']));
  });
});
