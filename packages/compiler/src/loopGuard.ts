import type {Node} from 'acorn';

/*
 * Types.
 */

type Insertion = {
  readonly offset: number;
  readonly text: string;
  readonly rank: number;
};

export type LoopNode = Node & {readonly body: Node};

/*
 * Constants.
 */

const LOOP_CHECK_EVERY = 4096;

const TICKS_NAME = '__typerionLoopTicks';

const CHECK_NAME = '__typerionLoopCheck';

const PRELUDE = `let ${TICKS_NAME} = 0; const ${CHECK_NAME} = globalThis[Symbol.for('typerion.loopCheck')] ?? (() => {}); `;

const CHECK = `if (++${TICKS_NAME} === ${LOOP_CHECK_EVERY}) { ${TICKS_NAME} = 0; ${CHECK_NAME}(); } `;

export const LOOP_TYPES: ReadonlySet<string> = new Set([
  'WhileStatement',
  'DoWhileStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement'
]);

const PRELUDE_RANK = Number.NEGATIVE_INFINITY;

/** Ranks openings past every closing, so a closing brace never lands after an opening. */
const OPENING_RANK_BASE = 1_000_000;

/**
 * `javascript` with a check at the top of every loop body, so `while (true) {}` throws instead of
 * freezing the page. It adds no line break, so error stacks still point at the author's lines. It
 * catches mistakes, not a hostile notebook: the sandbox origin is what contains one.
 */
export function guardLoops(javascript: string, loops: readonly LoopNode[]): string {
  if (loops.length === 0) {
    return javascript;
  }
  const insertions = [
    ...computeLoopDepths(loops).flatMap(({loop, depth}) => guardBody(loop.body, depth)),
    {offset: computePreludeOffset(javascript), text: PRELUDE, rank: PRELUDE_RANK}
  ];
  return applyInsertions(javascript, insertions);
}

/*
 * Helpers.
 */

/** Depth orders braces that close at one offset so they nest the right way round. */
function computeLoopDepths(
  loops: readonly LoopNode[]
): readonly {readonly loop: LoopNode; readonly depth: number}[] {
  const open: LoopNode[] = [];
  return loops
    .toSorted((left, right) => left.start - right.start)
    .map(loop => {
      while (open.length > 0 && (open.at(-1)?.end ?? 0) <= loop.start) {
        open.pop();
      }
      const depth = open.length;
      open.push(loop);
      return {loop, depth};
    });
}

function guardBody(body: Node, depth: number): readonly Insertion[] {
  if (body.type === 'BlockStatement') {
    return [{offset: body.start + 1, text: CHECK, rank: OPENING_RANK_BASE + depth}];
  }
  return [
    {offset: body.start, text: `{ ${CHECK}`, rank: OPENING_RANK_BASE + depth},
    {offset: body.end, text: ' }', rank: -depth}
  ];
}

/** A hashbang line must stay first. */
function computePreludeOffset(javascript: string): number {
  if (!javascript.startsWith('#!')) {
    return 0;
  }
  const lineEnd = javascript.indexOf('\n');
  return lineEnd === -1 ? javascript.length : lineEnd + 1;
}

function applyInsertions(javascript: string, insertions: readonly Insertion[]): string {
  const ordered = insertions.toSorted((left, right) => left.offset - right.offset || left.rank - right.rank);
  const cuts = [0, ...ordered.map(insertion => insertion.offset), javascript.length];
  return cuts
    .slice(1)
    .map((cut, index) => `${javascript.slice(cuts[index], cut)}${ordered[index]?.text ?? ''}`)
    .join('');
}
