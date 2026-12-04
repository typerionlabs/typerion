import type {Notebook} from '@typerionlabs/format';

import type {LuaAnalyzer} from '#/luaChecker/luaChecker.ts';
import {createLuaPositionMap} from '#/luaChecker/luaPositions.ts';
import {planLuaRename} from '#/luaChecker/luaRename.ts';
import type {LuaRenameAnswer, LuaRenameCell, LuaRenameQuery} from '#/luaChecker/luaRename.ts';
import type {CellReferences, RenameOutcome} from '#/types/language.ts';

export type LuaSharedSymbol = {readonly cell: string; readonly name: string};
type Probe = {
  readonly symbol: LuaSharedSymbol;
  readonly cell: string;
  readonly source: string;
  readonly offset: number;
};
type Result = {readonly queries: readonly LuaRenameAnswer[]};

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const KEYWORDS = new Set([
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
const UNSAFE = 'Lua readers could not be resolved safely, so the rename changes nothing.';

/** Resolve a Lua use against known notebook exports by asking the analyzer about synthetic imports. */
export function resolveLuaSharedSymbol(
  analyze: LuaAnalyzer,
  notebook: Notebook,
  cell: string,
  offset: number,
  candidates: readonly LuaSharedSymbol[]
): LuaSharedSymbol | undefined {
  const real = notebook.cells.filter(item => item.language === 'lua');
  const source = real.find(item => item.name === cell)?.source;
  const byte = source === undefined ? undefined : createLuaPositionMap(source).offsetToByte(offset);
  if (byte === undefined) {
    return undefined;
  }
  const project = createProbeProject(notebook, candidates);
  const queries = [
    {name: 'selected', cell, offset: byte, new_name: ''},
    ...project.probes.map(createProbeQuery)
  ];
  const answers = runLuaQueries(analyze, project.cells, queries);
  const selected = answers[0]?.decl;
  if (selected === undefined || selected === 'None') {
    return undefined;
  }
  const matches = project.probes.filter((_, index) => answers[index + 1]?.decl === selected);
  return matches.length === 1 ? matches[0]?.symbol : undefined;
}

/** Find only analyzer-resolved Lua uses of a notebook export. Undefined means the probe failed. */
export function findLuaImporters(
  analyze: LuaAnalyzer,
  notebook: Notebook,
  symbol: LuaSharedSymbol
): readonly CellReferences[] | undefined {
  const real = notebook.cells.filter(item => item.language === 'lua');
  if (real.length === 0) {
    return [];
  }
  const project = createProbeProject(notebook, [symbol]);
  const probe = project.probes[0];
  if (probe === undefined) {
    return undefined;
  }
  const answer = runLuaQueries(analyze, project.cells, [createProbeQuery(probe)])[0];
  if (answer?.decl === undefined || answer.decl === 'None' || answer.references === undefined) {
    return undefined;
  }
  const probeCells = new Set(
    project.cells.filter(item => !real.some(cell => cell.name === item.name)).map(item => item.name)
  );
  const parsed = answer.references.map(location => {
    const cell = project.cells.find(item => readCellUri(item.name) === location.uri);
    if (cell === undefined) {
      return undefined;
    }
    if (probeCells.has(cell.name)) {
      return {cell: cell.name, span: undefined};
    }
    const map = createLuaPositionMap(cell.source);
    const from = map.byteToOffset(location.from);
    const to = map.byteToOffset(location.to);
    return from === undefined || to === undefined || from >= to
      ? undefined
      : {cell: cell.name, span: {from, to}};
  });
  if (parsed.some(place => place === undefined)) {
    return undefined;
  }
  return real.flatMap(cell => {
    const spans = parsed
      .flatMap(place => (place?.cell === cell.name && place.span !== undefined ? [place.span] : []))
      .filter(
        (span, index, all) =>
          all.findIndex(other => other.from === span.from && other.to === span.to) === index
      )
      .toSorted((left, right) => left.from - right.from || left.to - right.to);
    return spans.length === 0 ? [] : [{cell: cell.name, source: cell.source, spans}];
  });
}

/** Rename Lua uses using the native collision and snapshot checks, excluding synthetic files. */
export function renameLuaImporters(
  analyze: LuaAnalyzer,
  notebook: Notebook,
  symbol: LuaSharedSymbol,
  newName: string
): RenameOutcome {
  const real = notebook.cells.filter(item => item.language === 'lua');
  if (real.length === 0) {
    return {kind: 'renamed', changes: []};
  }
  const project = createProbeProject(notebook, [symbol]);
  const probe = project.probes[0];
  if (probe === undefined) {
    return {kind: 'refused', reason: UNSAFE};
  }
  const result = planLuaRename({
    cells: project.cells,
    cell: probe.cell,
    offset: probe.offset,
    newName,
    analyze: (cells, queries) => runLuaQueries(analyze, cells, queries),
    checkConsumers: () => undefined
  });
  if (result.kind === 'refused') {
    return result;
  }
  const names = new Set(real.map(item => item.name));
  return {kind: 'renamed', changes: result.changes.filter(change => names.has(change.cell))};
}

function createProbeProject(
  notebook: Notebook,
  symbols: readonly LuaSharedSymbol[]
): {readonly cells: readonly LuaRenameCell[]; readonly probes: readonly Probe[]} {
  const real = notebook.cells
    .filter(cell => cell.language === 'lua')
    .map(({name, source}) => ({name, source}));
  const valid = symbols.filter(
    (symbol, index) =>
      notebook.cells.some(cell => cell.name === symbol.cell) &&
      symbols.findIndex(other => other.cell === symbol.cell && other.name === symbol.name) === index
  );
  const owners = notebook.cells.filter(
    cell => cell.language !== 'lua' && valid.some(symbol => symbol.cell === cell.name)
  );
  const stubs = owners.map(owner => ({
    name: owner.name,
    source: `return {${valid
      .filter(symbol => symbol.cell === owner.name)
      .map(symbol =>
        IDENTIFIER.test(symbol.name) && !KEYWORDS.has(symbol.name)
          ? `${symbol.name} = false`
          : `[${writeLuaString(symbol.name)}] = false`
      )
      .join(', ')}}`
  }));
  const occupied = new Set(notebook.cells.map(cell => cell.name));
  const fresh = (index: number): string => {
    const name = `typerion_probe_${index}`;
    return occupied.has(name) ? fresh(index + valid.length + 1) : name;
  };
  const probes = valid.map((symbol, index) => {
    const cell = fresh(index);
    const member = IDENTIFIER.test(symbol.name) && !KEYWORDS.has(symbol.name);
    const prefix = `local module = require(${writeLuaString(`cell.${symbol.cell}`)})\nreturn module${member ? '.' : '['}`;
    const key = member ? symbol.name : writeLuaString(symbol.name);
    return {symbol, cell, offset: prefix.length, source: `${prefix}${key}${member ? '' : ']'}\n`};
  });
  return {cells: [...real, ...stubs, ...probes.map(({cell, source}) => ({name: cell, source}))], probes};
}

function createProbeQuery(probe: Probe): LuaRenameQuery {
  return {
    name: probe.cell,
    cell: probe.cell,
    offset: createLuaPositionMap(probe.source).offsetToByte(probe.offset)!,
    new_name: ''
  };
}

function writeLuaString(value: string): string {
  let text = '"';
  for (const character of value) {
    const point = character.codePointAt(0)!;
    if (character === '\\' || character === '"') {
      text += `\\${character}`;
    } else if (point < 32 || point === 127) {
      text += `\\${point.toString().padStart(3, '0')}`;
    } else {
      text += character;
    }
  }
  return `${text}"`;
}

function runLuaQueries(
  analyze: LuaAnalyzer,
  cells: readonly LuaRenameCell[],
  queries: readonly LuaRenameQuery[]
): readonly LuaRenameAnswer[] {
  return (JSON.parse(analyze(JSON.stringify({cells, queries}))) as Result).queries;
}

function readCellUri(name: string): string {
  return new URL(`/workspace/cell/${name}.lua`, 'file://').href;
}
