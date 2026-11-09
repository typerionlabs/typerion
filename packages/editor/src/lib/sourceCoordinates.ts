import type {CellSpan} from '@typerionlabs/compiler';

/** Keeps canonical UTF-16 spans aligned with CodeMirror's LF-normalized document. */
export function createSourceEditorSpanMapper(source: string) {
  const pairs: number[] = [];
  let index = source.indexOf('\r\n');
  while (index !== -1) {
    pairs.push(index);
    index = source.indexOf('\r\n', index + 2);
  }
  return <Span extends CellSpan>(span: Span): Span => {
    const from = span.from - computePrecedingPairs(pairs, span.from);
    const to = span.to - computePrecedingPairs(pairs, span.to);
    if (from === span.from && to === span.to) {
      return span;
    }
    return {...span, from, to};
  };
}

function computePrecedingPairs(pairs: readonly number[], position: number): number {
  let lower = 0;
  let upper = pairs.length;
  while (lower < upper) {
    const middle = lower + Math.floor((upper - lower) / 2);
    const pair = pairs[middle];
    if (pair === undefined || pair >= position) {
      upper = middle;
    } else {
      lower = middle + 1;
    }
  }
  return lower;
}
