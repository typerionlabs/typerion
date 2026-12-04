import {analyzeLua} from '#/luaChecker/luaChecker.ts';
import type {LuaAnalyzer, LuaStub} from '#/luaChecker/luaChecker.ts';
import {createLuaPositionMap} from '#/luaChecker/luaPositions.ts';
import {planLuaRename} from '#/luaChecker/luaRename.ts';
import type {LuaRenameAnswer} from '#/luaChecker/luaRename.ts';
import type {LanguageAnswer, LanguageQuestion} from '#/types/checker.ts';
import type {CellReferences, CellSpan, DefinitionTarget} from '#/types/language.ts';

type Location = {readonly uri: string; readonly from: number; readonly to: number};
type QueryAnswer = LuaRenameAnswer & {
  readonly token?: string;
  readonly token_range?: Location;
  readonly hover?: {readonly display: string};
  readonly completion?: readonly {readonly name: string; readonly type: string}[];
  readonly definition?: Location;
};

export function askLua(
  analyzer: LuaAnalyzer,
  question: LanguageQuestion,
  stubs: readonly LuaStub[]
): LanguageAnswer {
  if (question.feature === 'resolveCompletion') {
    throw new Error('Lua completions do not need resolving.');
  }
  const cells = question.notebook.cells.filter(cell => cell.language === 'lua');
  const cell = cells.find(candidate => candidate.name === question.cell);
  const offset =
    cell === undefined ? undefined : createLuaPositionMap(cell.source).offsetToByte(question.offset);
  const query = {
    name: 'query',
    cell: question.cell,
    feature: question.feature,
    offset: offset ?? 0,
    new_name: question.feature === 'rename' ? question.newName : ''
  };
  const answer =
    offset === undefined
      ? undefined
      : (analyzeLua(analyzer, question.notebook, [query], stubs).queries[0] as QueryAnswer | undefined);
  const place = (location: Location): {cell: string; span: CellSpan} | undefined => {
    const path = new URL(location.uri).pathname;
    if (!path.startsWith('/workspace/cell/')) {
      return undefined;
    }
    const name = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1).replace(/\.lua$/, ''));
    const source = cells.find(candidate => candidate.name === name)?.source;
    if (source === undefined) {
      return undefined;
    }
    const positions = createLuaPositionMap(source);
    const from = positions.byteToOffset(location.from);
    const to = positions.byteToOffset(location.to);
    return from === undefined || to === undefined ? undefined : {cell: name, span: {from, to}};
  };
  return answerLuaQuestion(analyzer, question, stubs, cells, cell, answer, place);
}

function answerLuaQuestion(
  analyzer: LuaAnalyzer,
  question: Exclude<LanguageQuestion, {feature: 'resolveCompletion'}>,
  stubs: readonly LuaStub[],
  cells: readonly {readonly name: string; readonly source: string}[],
  cell: {readonly name: string; readonly source: string} | undefined,
  answer: QueryAnswer | undefined,
  place: (location: Location) => {cell: string; span: CellSpan} | undefined
): LanguageAnswer {
  switch (question.feature) {
    case 'definition':
      return answerLuaDefinition(answer, place);
    case 'references':
      return answerLuaReferences(cells, answer, place);
    case 'rename': {
      const value = planLuaRename({
        cells,
        cell: question.cell,
        offset: question.offset,
        newName: question.newName,
        analyze: (next, queries) => {
          const notebook = {
            ...question.notebook,
            cells: question.notebook.cells.map(current => {
              const replacement = next.find(item => item.name === current.name);
              return replacement === undefined ? current : {...current, source: replacement.source};
            })
          };
          return analyzeLua(analyzer, notebook, queries, stubs).queries as readonly LuaRenameAnswer[];
        },
        checkConsumers: () => undefined
      });
      return {feature: 'rename', value};
    }
    case 'hover':
      return answerLuaHover(cell, answer, place);
    case 'complete':
      return answerLuaCompletion(question.offset, cell, answer);
    case 'signatureHelp':
      return {feature: 'signatureHelp', value: undefined};
  }
}

function answerLuaDefinition(
  answer: QueryAnswer | undefined,
  place: (location: Location) => {cell: string; span: CellSpan} | undefined
): LanguageAnswer {
  const target = answer?.definition === undefined ? undefined : place(answer.definition);
  const path = answer?.definition === undefined ? undefined : new URL(answer.definition.uri).pathname;
  if (target !== undefined) {
    return {feature: 'definition', value: [{kind: 'cell', cell: target.cell, ...target.span}]};
  }
  const value: readonly DefinitionTarget[] =
    path !== undefined && (path === '/workspace/value.lua' || path.startsWith('/workspace/typerion/'))
      ? [{kind: 'declaration', path}]
      : [];
  return {feature: 'definition', value};
}

function answerLuaReferences(
  cells: readonly {readonly name: string; readonly source: string}[],
  answer: QueryAnswer | undefined,
  place: (location: Location) => {cell: string; span: CellSpan} | undefined
): LanguageAnswer {
  const references = (answer?.references ?? []).flatMap(location => place(location) ?? []);
  const places: CellReferences[] = cells.flatMap(candidate => {
    const spans = references
      .filter(reference => reference.cell === candidate.name)
      .map(reference => reference.span);
    return spans.length === 0 ? [] : [{cell: candidate.name, source: candidate.source, spans}];
  });
  return {feature: 'references', value: {places, firstReads: [], unlisted: []}};
}

function answerLuaHover(
  cell: {readonly name: string; readonly source: string} | undefined,
  answer: QueryAnswer | undefined,
  place: (location: Location) => {cell: string; span: CellSpan} | undefined
): LanguageAnswer {
  if (cell === undefined || answer?.hover === undefined || answer.token === undefined) {
    return {feature: 'hover', value: undefined};
  }
  const span = answer.token_range === undefined ? undefined : place(answer.token_range)?.span;
  return {
    feature: 'hover',
    value: span === undefined ? undefined : {...span, markdown: `\`\`\`lua\n${answer.hover.display}\n\`\`\``}
  };
}

function answerLuaCompletion(
  offset: number,
  cell: {readonly name: string; readonly source: string} | undefined,
  answer: QueryAnswer | undefined
): LanguageAnswer {
  if (cell === undefined || answer === undefined) {
    return {feature: 'complete', value: undefined};
  }
  const prefix = cell.source.slice(0, offset).match(/[A-Za-z_][A-Za-z_0-9]*$/)?.[0] ?? '';
  const from = offset - prefix.length;
  const items = (answer.completion ?? []).map(member => ({
    label: member.name,
    labelDetail: undefined,
    source: undefined,
    kind: undefined,
    detail: member.type,
    sortText: member.name,
    edit: {from, to: offset, insert: member.name},
    item: {label: member.name}
  }));
  return {feature: 'complete', value: {cellSource: cell.source, from, isIncomplete: false, items}};
}
