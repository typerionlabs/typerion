import {answerLaneRuns, postLaneReply} from '#/sandbox/laneWorker.ts';
import {prepareTableClone} from '#/sandbox/tableColumns.ts';

/*
 * Types.
 */

type FixtureGraph = {
  readonly rows: readonly unknown[];
  readonly self: unknown;
  readonly shared: unknown;
  readonly lookup: ReadonlyMap<unknown, unknown>;
  readonly values: ReadonlySet<unknown>;
};

/*
 * Constants.
 */

const dropped = new Map<
  number,
  {readonly cellName: string; readonly modulePath: string; readonly generation: number}
>();

const lifetime = new AbortController();
const state = {runs: 0};

/*
 * Script.
 */

lifetime.signal.addEventListener('abort', () => {
  self.postMessage(prepareTableClone({type: 'disposed'}));
});

answerLaneRuns(
  async request => {
    state.runs += 1;
    if (request.source === 'park') {
      self.postMessage(prepareTableClone({type: 'entered'}));
      await new Promise<never>(() => undefined);
    }
    if (request.source === 'count') {
      return {type: 'finished', id: request.id, exports: {runs: state.runs}, code: {}};
    }
    if (request.source === 'fail') {
      return {type: 'failed', id: request.id, error: 'Fixture cell failed.', isFatal: false};
    }
    const nested = request.inputs['cell.source']?.values.nested;
    assertHasRows(nested);
    assertHasContainers(nested);
    assertGraphIdentity(nested);
    postLaneReply({
      type: 'log',
      cellName: request.cellName,
      generation: request.generation,
      entries: [{level: 'log', text: 'ran'}],
      omitted: 0
    });
    return {
      type: 'finished',
      id: request.id,
      exports: {nested, rows: nested.rows, dropped: [...dropped.values()]},
      code: {}
    };
  },
  async request => {
    dropped.set(request.generation, request);
    postLaneReply({
      type: 'log',
      cellName: request.cellName,
      generation: request.generation,
      entries: [{level: 'log', text: 'dropped'}],
      omitted: 0
    });
  },
  lifetime
);

/*
 * Helpers.
 */

function assertHasRows(value: unknown): asserts value is {readonly rows: readonly unknown[]} {
  if (value === null || typeof value !== 'object' || !('rows' in value) || !Array.isArray(value.rows)) {
    throw new Error('The worker fixture needs nested table rows.');
  }
  if (Object.keys(value.rows).includes('columnTypes')) {
    throw new Error('Worker inputs must not enumerate column metadata.');
  }
}

function assertHasContainers(value: {readonly rows: readonly unknown[]}): asserts value is FixtureGraph {
  if (
    !('self' in value) ||
    !('lookup' in value) ||
    !(value.lookup instanceof Map) ||
    !('shared' in value) ||
    !('values' in value) ||
    !(value.values instanceof Set)
  ) {
    throw new Error('Worker inputs must retain their native graph containers.');
  }
}

function assertGraphIdentity(value: FixtureGraph): void {
  if (
    value.self !== value ||
    value.lookup.get(value.shared) !== value.rows ||
    !value.values.has(value.rows) ||
    !value.values.has(value.shared)
  ) {
    throw new Error('Worker inputs must preserve aliases and cycles across native containers.');
  }
}
