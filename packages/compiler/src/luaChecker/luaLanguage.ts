import {checkIsLuaName} from '@typerionlabs/format/cells';
import * as v from 'valibot';

import {analyzeLua} from '#/luaChecker/luaChecker.ts';
import type {LuaAnalyzer, LuaStub} from '#/luaChecker/luaChecker.ts';
import {createLuaPositionMap} from '#/luaChecker/luaPositions.ts';
import {planLuaRename} from '#/luaChecker/luaRename.ts';
import type {LuaRenameAnswer} from '#/luaChecker/luaRename.ts';
import type {LanguageAnswer, LanguageQuestion} from '#/types/checker.ts';
import type {CellReferences, CellSignatureHelp, CellSpan, DefinitionTarget} from '#/types/language.ts';

type Location = {readonly uri: string; readonly from: number; readonly to: number};
type QueryAnswer = LuaRenameAnswer & {
  readonly token?: string;
  readonly token_range?: Location;
  readonly hover?: {readonly display: string};
  readonly completion?: readonly {
    readonly name: string;
    readonly type: string;
    readonly documentation?: string;
  }[];
  readonly signatureHelp?: CellSignatureHelp;
  readonly definition?: Location;
};

const completionDataSchema = v.object({
  cellSource: v.string(),
  offset: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
});

export function askLua(
  analyzer: LuaAnalyzer,
  question: LanguageQuestion,
  stubs: readonly LuaStub[]
): LanguageAnswer {
  if (question.feature === 'resolveCompletion') {
    return resolveLuaCompletion(analyzer, question, stubs);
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
      return {feature: 'signatureHelp', value: answer?.signatureHelp ?? undefined};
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
    path !== undefined && path.startsWith('/workspace/typerion/') ? [{kind: 'declaration', path}] : [];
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
  const items = (answer.completion ?? [])
    .filter(member => checkIsLuaName(member.name))
    .map(member => ({
      label: member.name,
      labelDetail: undefined,
      source: undefined,
      kind: undefined,
      detail: member.type,
      sortText: member.name,
      edit: {from, to: offset, insert: member.name},
      item: {
        label: member.name,
        detail: member.type,
        documentation: member.documentation ?? undefined,
        data: {cellSource: cell.source, offset}
      }
    }));
  return {feature: 'complete', value: {cellSource: cell.source, from, isIncomplete: false, items}};
}

function resolveLuaCompletion(
  analyzer: LuaAnalyzer,
  question: Extract<LanguageQuestion, {feature: 'resolveCompletion'}>,
  stubs: readonly LuaStub[]
): LanguageAnswer {
  const cell = question.notebook.cells.find(cell => cell.name === question.cell && cell.language === 'lua');
  const empty = {
    feature: 'resolveCompletion',
    value: {cellSource: cell?.source ?? '', detail: undefined, documentation: undefined, additionalEdits: []}
  } as const;
  if (cell === undefined) {
    return empty;
  }
  const offset = readCompletionOffset(question.item.data, cell.source);
  if (offset === undefined) {
    return empty;
  }
  const answer = askLua(
    analyzer,
    {
      feature: 'complete',
      notebook: question.notebook,
      cell: cell.name,
      offset,
      triggerCharacter: undefined
    },
    stubs
  );
  if (answer.feature !== 'complete') {
    return empty;
  }
  const item = answer.value?.items.find(item => item.label === question.item.label);
  return {
    feature: 'resolveCompletion',
    value: {
      cellSource: cell.source,
      detail: item?.detail,
      documentation: typeof item?.item.documentation === 'string' ? item.item.documentation : undefined,
      additionalEdits: []
    }
  };
}

function readCompletionOffset(data: unknown, source: string): number | undefined {
  const parsed = v.safeParse(completionDataSchema, data);
  if (!parsed.success) {
    return undefined;
  }
  if (parsed.output.cellSource !== source || parsed.output.offset > source.length) {
    return undefined;
  }
  return parsed.output.offset;
}
