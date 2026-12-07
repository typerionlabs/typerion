import {createLuaPositionMap} from '#/luaChecker/luaPositions.ts';
import {checkRenameName} from '#/rename.ts';
import type {CellEdit, CellRenameChange, RenameOutcome} from '#/types/language.ts';

export type LuaRenameCell = {readonly name: string; readonly source: string};
export type LuaRenameQuery = {
  readonly name: string;
  readonly cell: string;
  readonly offset: number;
  readonly new_name: string;
};
type Location = {readonly uri: string; readonly from: number; readonly to: number};
type AnalyzerEdit = Location & {readonly insert: string};
export type LuaRenameAnswer = {
  readonly decl?: string;
  readonly member?: boolean;
  readonly dynamic_keys?: boolean;
  readonly references?: readonly {readonly uri: string; readonly from: number; readonly to: number}[];
  readonly rename?: readonly {
    readonly uri: string;
    readonly from: number;
    readonly to: number;
    readonly insert: string;
  }[];
};

const LUA_KEYWORDS = new Set([
  'and',
  'break',
  'do',
  'else',
  'elseif',
  'end',
  'false',
  'for',
  'function',
  'goto',
  'if',
  'in',
  'local',
  'nil',
  'not',
  'or',
  'repeat',
  'return',
  'then',
  'true',
  'until',
  'while'
]);
const UNSAFE = 'The rename could change which value a name refers to, so it changes nothing.';
const DYNAMIC = 'A computed Lua key may refer to this member, so it cannot be renamed safely.';

/** Plans an atomic rename and rechecks the resulting snapshot before returning edits. */
export function planLuaRename(options: {
  readonly cells: readonly LuaRenameCell[];
  readonly cell: string;
  readonly offset: number;
  readonly newName: string;
  readonly analyze: (
    cells: readonly LuaRenameCell[],
    queries: readonly LuaRenameQuery[]
  ) => readonly (LuaRenameAnswer | undefined)[];
  /** Check edits in other languages and any cross-language binding collisions. */
  readonly checkConsumers: (changes: readonly CellRenameChange[], newName: string) => string | undefined;
}): RenameOutcome {
  const {cells, cell, offset, newName, analyze, checkConsumers} = options;
  const invalid = checkRenameName(newName);
  if (invalid !== undefined) {
    return {kind: 'refused', reason: invalid};
  }
  if (LUA_KEYWORDS.has(newName)) {
    return {kind: 'refused', reason: `\`${newName}\` is a Lua keyword. Choose another name.`};
  }
  const selected = cells.find(item => item.name === cell);
  const byte =
    selected === undefined ? undefined : createLuaPositionMap(selected.source).offsetToByte(offset);
  if (byte === undefined) {
    return {kind: 'refused', reason: UNSAFE};
  }
  const query = {name: 'rename', cell, offset: byte, new_name: newName};
  const initial = analyze(cells, [query])[0];
  if (
    initial?.decl === undefined ||
    initial.decl === 'None' ||
    initial.rename === undefined ||
    initial.rename.length === 0
  ) {
    return {kind: 'refused', reason: UNSAFE};
  }
  if (initial.member && initial.dynamic_keys) {
    return {kind: 'refused', reason: DYNAMIC};
  }
  const changes = placeEdits(cells, initial.rename);
  if (changes === undefined) {
    return {kind: 'refused', reason: UNSAFE};
  }
  const consumerRefusal = checkConsumers(changes, newName);
  if (consumerRefusal !== undefined) {
    return {kind: 'refused', reason: consumerRefusal};
  }
  return recheckLuaRename(options, query, initial, changes);
}

function recheckLuaRename(
  {cells, cell, offset, newName, analyze}: Parameters<typeof planLuaRename>[0],
  query: LuaRenameQuery,
  initial: LuaRenameAnswer,
  changes: readonly CellRenameChange[]
): RenameOutcome {
  const candidates = cells.map(item => ({
    ...item,
    source: applyEdits(item.source, changes.find(change => change.cell === item.name)?.edits ?? [])
  }));
  const anchors = findNameQueries(cells, newName);
  const before = analyze(cells, anchors);
  const mappedAnchors = anchors.map(anchor => mapQuery(anchor, cells, candidates, changes));
  const selectedEdit = changes
    .find(change => change.cell === cell)
    ?.edits.find(edit => edit.from <= offset && offset < edit.to);
  if (selectedEdit === undefined || mappedAnchors.some(anchor => anchor === undefined)) {
    return {kind: 'refused', reason: UNSAFE};
  }
  const candidateOffset = mapOffset(
    selectedEdit.from,
    changes.find(change => change.cell === cell)?.edits ?? []
  );
  const candidateCell = candidates.find(item => item.name === cell)!;
  const candidateByte = createLuaPositionMap(candidateCell.source).offsetToByte(candidateOffset);
  if (candidateByte === undefined) {
    return {kind: 'refused', reason: UNSAFE};
  }
  const after = analyze(candidates, [
    {...query, offset: candidateByte},
    ...mappedAnchors.filter((anchor): anchor is LuaRenameQuery => anchor !== undefined)
  ]);
  if (!sameMappedReferences(initial, after[0], cells, candidates, changes)) {
    return {kind: 'refused', reason: UNSAFE};
  }
  if (
    before.some(
      (answer, index) =>
        answer === undefined ||
        (answer.decl !== undefined &&
          answer.decl !== 'None' &&
          !sameMappedReferences(answer, after[index + 1], cells, candidates, changes))
    )
  ) {
    return {kind: 'refused', reason: UNSAFE};
  }
  return {kind: 'renamed', changes};
}

function placeEdits(
  cells: readonly LuaRenameCell[],
  edits: readonly AnalyzerEdit[]
): readonly CellRenameChange[] | undefined {
  const changes = cells.map(cell => {
    const uri = new URL(`/workspace/cell/${cell.name}.lua`, 'file://').href;
    const map = createLuaPositionMap(cell.source);
    const placed = edits
      .filter(edit => edit.uri === uri)
      .map(edit => {
        const from = map.byteToOffset(edit.from);
        const to = map.byteToOffset(edit.to);
        return from === undefined || to === undefined ? undefined : {from, to, insert: edit.insert};
      });
    return {cell: cell.name, source: cell.source, edits: placed};
  });
  if (
    changes.some(change => change.edits.some(edit => edit === undefined)) ||
    changes.reduce((count, change) => count + change.edits.length, 0) !== edits.length
  ) {
    return undefined;
  }
  const result = changes.map(change => ({
    ...change,
    edits: (change.edits as CellEdit[]).toSorted((a, b) => a.from - b.from)
  }));
  if (
    result.some(change =>
      change.edits.some(
        (edit, index) => edit.from >= edit.to || (index > 0 && change.edits[index - 1]!.to > edit.from)
      )
    )
  ) {
    return undefined;
  }
  return result.filter(change => change.edits.length > 0);
}

function applyEdits(source: string, edits: readonly CellEdit[]): string {
  return edits
    .toReversed()
    .reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
}

function mapOffset(offset: number, edits: readonly CellEdit[]): number {
  return (
    offset +
    edits
      .filter(edit => edit.to <= offset)
      .reduce((delta, edit) => delta + edit.insert.length - (edit.to - edit.from), 0)
  );
}

function findNameQueries(cells: readonly LuaRenameCell[], name: string): readonly LuaRenameQuery[] {
  const pattern = new RegExp(`\\b${name}\\b`, 'g');
  return cells.flatMap(cell =>
    [...cell.source.matchAll(pattern)].flatMap((match, index) => {
      const byte = createLuaPositionMap(cell.source).offsetToByte(match.index);
      return byte === undefined
        ? []
        : [{name: `${cell.name}:${index}`, cell: cell.name, offset: byte, new_name: name}];
    })
  );
}

function mapQuery(
  query: LuaRenameQuery,
  before: readonly LuaRenameCell[],
  after: readonly LuaRenameCell[],
  changes: readonly CellRenameChange[]
): LuaRenameQuery | undefined {
  const oldCell = before.find(cell => cell.name === query.cell);
  const newCell = after.find(cell => cell.name === query.cell);
  if (oldCell === undefined || newCell === undefined) {
    return undefined;
  }
  const offset = createLuaPositionMap(oldCell.source).byteToOffset(query.offset);
  if (offset === undefined) {
    return undefined;
  }
  const mapped = mapOffset(offset, changes.find(change => change.cell === query.cell)?.edits ?? []);
  const byte = createLuaPositionMap(newCell.source).offsetToByte(mapped);
  return byte === undefined ? undefined : {...query, offset: byte};
}

function sameMappedReferences(
  before: LuaRenameAnswer | undefined,
  after: LuaRenameAnswer | undefined,
  oldCells: readonly LuaRenameCell[],
  newCells: readonly LuaRenameCell[],
  changes: readonly CellRenameChange[]
): boolean {
  if (
    before?.references === undefined ||
    after?.references === undefined ||
    after.decl === undefined ||
    after.decl === 'None'
  ) {
    return false;
  }
  const expected = before.references.map(place => {
    const cell = oldCells.find(
      item => new URL(`/workspace/cell/${item.name}.lua`, 'file://').href === place.uri
    );
    const next = newCells.find(item => item.name === cell?.name);
    if (cell === undefined || next === undefined) {
      return undefined;
    }
    const from = createLuaPositionMap(cell.source).byteToOffset(place.from);
    const to = createLuaPositionMap(cell.source).byteToOffset(place.to);
    if (from === undefined || to === undefined) {
      return undefined;
    }
    const edits = changes.find(change => change.cell === cell.name)?.edits ?? [];
    const replacement = edits.find(edit => edit.from === from && edit.to === to);
    const start = mapOffset(from, edits);
    const end = replacement === undefined ? mapOffset(to, edits) : start + replacement.insert.length;
    const map = createLuaPositionMap(next.source);
    return `${place.uri}:${map.offsetToByte(start)}:${map.offsetToByte(end)}`;
  });
  const compare = (left: string, right: string): number => {
    if (left < right) {
      return -1;
    }
    return left === right ? 0 : 1;
  };
  const actual = after.references.map(place => `${place.uri}:${place.from}:${place.to}`).toSorted(compare);
  return (
    !expected.includes(undefined) &&
    JSON.stringify(expected.toSorted((left, right) => compare(left ?? '', right ?? ''))) ===
      JSON.stringify(actual)
  );
}
