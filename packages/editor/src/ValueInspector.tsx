import type {InspectedLevel, RuntimeHost, RuntimeLoad} from '@typerionlabs/runtime';
import {ValueTree} from '@typerionlabs/ui';
import type {ValueSeparator, ValueTreeNode} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useRef, useState} from 'react';

import type {CellRun} from '#/runStates.ts';

/*
 * Types.
 */

/**
 * What an inspector needs from the cell around it, which keeps the open rows so they outlast the
 * inspector itself, as when a failed run shows no exports for a while.
 */
export type ValueInspection = {
  readonly runtimeLoad: RuntimeLoad;
  readonly expandedIds: ReadonlySet<string>;
  readonly onExpandedChange: (expandedIds: ReadonlySet<string>) => void;
  readonly onInspect: RuntimeHost['inspectValue'];
};

/**
 * What the inspector last heard of one open level: the runtime's answer, `waiting` while no runtime
 * could answer, as on a page that shows its record or one whose runtime is still loading, or `unanswered`
 * when a ready runtime let the question go, as when newer ones crowd it out. Neither of the last two is
 * an answer, so the level asks again whenever it shows. A level asked again keeps its last answer until
 * the next arrives, so a rerun never blanks it.
 */
type LevelAnswer = InspectedLevel | 'waiting' | 'unanswered';

type LevelState = {
  /** The cell's completed revision this level was asked at, so a later run asks again. */
  readonly askedAt: number;
  readonly answer: LevelAnswer;
};

type Where = {readonly exportName: string; readonly path: readonly number[]};

type Notes = Readonly<Record<'loading' | Exclude<LevelAnswer, InspectedLevel>, string>>;

/** What the rows draw from: each open level's last answer, and what a level says while it has none. */
type Shown = {readonly levels: ReadonlyMap<string, LevelState>; readonly notes: Notes};

/*
 * Constants.
 */

/** A cell's completed revision before its first live run, as a recorded cell's stays. */
const NO_RUN_REVISION = 0;

const GONE_NOTE = 'This value is no longer available. Run the cell again.';

const UNREADABLE_NOTE = 'This value throws as it is read.';

/** What an open level says until the runtime answers with its children. */
const NOTES = {
  loading: 'Loading…',
  waiting: 'Opens once the notebook runs.',
  unanswered: "This value didn't load. Close it and open it again."
} as const satisfies Notes;

/** A runtime that couldn't load won't answer, so a level waiting on it says why, not that it will. */
const NOTES_BY_LOAD = {
  loading: NOTES,
  ready: NOTES,
  unreachable: {...NOTES, waiting: "The runtime couldn't load, so this value can't open."}
} as const satisfies Record<RuntimeLoad, Notes>;

/*
 * Components.
 */

/**
 * A cell's exports as a tree a reader opens one level at a time. Each level is asked of the runtime as
 * it opens, so a large value costs only what is shown. Values stay in the runtime: this holds only the
 * previews it sent. Its caller keeps which rows are open, so they stay open through any run, one that
 * fails or is skipped included, and each open level asks again once the cell runs or its runtime is
 * ready.
 */
export function ValueInspector({
  cellName,
  run,
  label,
  inspection
}: {
  readonly cellName: string;
  readonly run: Pick<CellRun, 'exports' | 'completedRevision'>;
  readonly label: string;
  readonly inspection: ValueInspection;
}) {
  const {runtimeLoad, expandedIds, onExpandedChange, onInspect} = inspection;
  const [levels, setLevels] = useState<ReadonlyMap<string, LevelState>>(new Map());
  // The questions still out, by level and revision, so a level shown again never asks twice at once.
  const pending = useRef(new Set<string>());
  const revision = run.completedRevision;

  /** @sideEffect Asks the runtime for one level and keeps its answer unless a later one came first. */
  const ask = (id: string): void => {
    const askedAt = revision;
    const question = `${askedAt} ${id}`;
    if (pending.current.has(question)) {
      return;
    }
    pending.current.add(question);
    const {exportName, path} = readWhere(id);
    const isAnswerable = runtimeLoad === 'ready' && askedAt !== NO_RUN_REVISION;
    const take = (level: InspectedLevel | undefined): void => {
      pending.current.delete(question);
      const answer = computeAnswer(level, isAnswerable);
      // An answer from an earlier run never takes the place of a later one's, answered or not.
      setLevels(current =>
        (current.get(id)?.askedAt ?? askedAt) > askedAt ? current : withLevel(current, id, {askedAt, answer})
      );
    };
    // A question that fails is one left unanswered, so the level asks again rather than wait forever.
    void onInspect(cellName, exportName, path).then(take, () => take(undefined));
  };

  /** @sideEffect Asks for each level the cell's latest run hasn't answered. */
  const askStale = (ids: Iterable<string>): void => {
    for (const id of ids) {
      if (checkNeedsAsking(levels.get(id), revision)) {
        ask(id);
      }
    }
  };
  const nodes = run.exports.flatMap(entry => {
    const id = computeId(entry.name, []);
    const node = computeValueNode(
      {levels, notes: NOTES_BY_LOAD[runtimeLoad]},
      id,
      entry.name,
      '=',
      entry.preview,
      entry.isExpandable
    );
    return entry.isPageElement === true
      ? [
          node,
          computeNote(id, `A page element. Add it to the cell's view to show it: view.append(${entry.name}).`)
        ]
      : [node];
  });
  // An effect event, so only a new run, the runtime coming up, or the inspector showing again asks,
  // never a new answer. Only the levels a reader sees ask: an open row under a closed one, or under an
  // export the run no longer has, waits until shown.
  const askOpenLevels = useEffectEvent(() => askStale(listShownOpenIds(nodes, expandedIds)));
  useEffect(() => askOpenLevels(), [revision, runtimeLoad]);

  const changeExpanded = (next: ReadonlySet<string>): void => {
    askStale(listShownOpenIds(nodes, next));
    onExpandedChange(next);
  };

  return (
    <ValueTree aria-label={label} nodes={nodes} expandedIds={expandedIds} onExpandedChange={changeExpanded} />
  );
}

/*
 * Hooks.
 */

/** The open rows of a cell's inspector, kept by the cell's output, which outlasts any one run's exports. */
export function useValueInspection(
  onInspect: RuntimeHost['inspectValue'],
  runtimeLoad: RuntimeLoad
): ValueInspection {
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set());
  return {runtimeLoad, expandedIds, onExpandedChange: setExpandedIds, onInspect};
}

/*
 * Helpers.
 */

/** A runtime that could answer and didn't let the question go. One that couldn't is waited on. */
function computeAnswer(level: InspectedLevel | undefined, isAnswerable: boolean): LevelAnswer {
  if (level !== undefined) {
    return level;
  }
  return isAnswerable ? 'unanswered' : 'waiting';
}

function checkNeedsAsking(level: LevelState | undefined, revision: number): boolean {
  return level === undefined || level.askedAt < revision || typeof level.answer === 'string';
}

function computeValueNode(
  shown: Shown,
  id: string,
  label: string,
  separator: ValueSeparator,
  preview: string,
  isExpandable: true | undefined
): ValueTreeNode {
  const children = isExpandable === true ? computeChildren(shown, id) : [];
  return {kind: 'value', id, label, separator, preview, isExpandable: isExpandable === true, children};
}

/** The open rows a reader sees: each open, under rows that are all open, from the exports down. */
function listShownOpenIds(nodes: readonly ValueTreeNode[], expandedIds: ReadonlySet<string>): string[] {
  return nodes.flatMap(node =>
    node.kind === 'value' && node.isExpandable && expandedIds.has(node.id)
      ? [node.id, ...listShownOpenIds(node.children, expandedIds)]
      : []
  );
}

function computeChildren(shown: Shown, id: string): readonly ValueTreeNode[] {
  const answer = shown.levels.get(id)?.answer ?? 'loading';
  if (typeof answer === 'string') {
    return [computeNote(id, shown.notes[answer])];
  }
  if (answer.outcome === 'gone') {
    return [computeNote(id, GONE_NOTE)];
  }
  if (answer.outcome === 'unreadable') {
    return [computeNote(id, UNREADABLE_NOTE)];
  }
  const {exportName, path} = readWhere(id);
  const entries = answer.entries.map((entry, index) =>
    computeValueNode(
      shown,
      computeId(exportName, [...path, index]),
      entry.label,
      entry.separator ?? '=',
      entry.preview,
      entry.isExpandable
    )
  );
  const leftOut = answer.totalCount - answer.entries.length;
  return leftOut > 0 ? [...entries, computeNote(id, `… ${leftOut.toLocaleString('en-US')} more`)] : entries;
}

function computeNote(parentId: string, text: string): ValueTreeNode {
  return {kind: 'note', id: `${parentId} note`, text};
}

/** An id from the value's place, so a value keeps its row and its open state across runs. */
function computeId(exportName: string, path: readonly number[]): string {
  return JSON.stringify([exportName, ...path]);
}

function readWhere(id: string): Where {
  const [exportName, ...path] = JSON.parse(id) as [string, ...number[]];
  return {exportName, path};
}

function withLevel(
  levels: ReadonlyMap<string, LevelState>,
  id: string,
  level: LevelState
): ReadonlyMap<string, LevelState> {
  return new Map([...levels, [id, level]]);
}
