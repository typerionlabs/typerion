/*
 * Every answer holds for the text it was asked about, so each is checked against the cells as they
 * stand before it changes or shows anything.
 */

import {listBuiltInExports} from '@typerionlabs/compiler';
import type {
  CellEdit,
  CellRenameChange,
  CellSpan,
  DefinitionTarget,
  ReferencesAnswer
} from '@typerionlabs/compiler';
import type {NotebookChecker} from '@typerionlabs/compiler/browser';
import {
  CHECKING_LANGUAGES,
  type LanguageFeature,
  readLanguageFeatureRoute
} from '@typerionlabs/compiler/languages';
import type {Notebook} from '@typerionlabs/format';
import {findShareDefinition, readRNameAt} from '@typerionlabs/format/cells';
import {LANGUAGE_NAMES, isCodeCell} from '@typerionlabs/format/languages';
import type {RAnswer, RQuestion} from '@typerionlabs/runtime';

import {createEditHistoryGroup} from '#/editHistory.ts';
import type {EditHistoryGroup} from '#/editHistory.ts';
import {
  computeFrameCompletions,
  mergeFrameCompletions,
  readFrameBinding,
  readFrameContext
} from '#/frameCompletion.ts';
import type {FrameColumns, FrameContext} from '#/frameCompletion.ts';
import {readRNamespaceCompletions} from '#/rNamespaceCompletions.ts';
import {
  computeRCompletions,
  computeRHover,
  computeRSignatureHelp,
  findRCall,
  readRCompletionQuestion
} from '#/rSessionLanguage.ts';
import {
  readRTableCompletions,
  readRTableHover,
  readRTableSignatureHelp,
  resolveRTableCompletion
} from '#/rTableLanguage.ts';
import type {
  CellLanguageService,
  PackageHover,
  PackageSelection,
  ImportableSpecifier,
  SymbolReference,
  SymbolReferences
} from '#/types/language.ts';

/*
 * Types.
 */

/** What the language service asks of the page its cells are on. */
export type LanguagePage = {
  /** The notebook with each cell's latest text. */
  readonly readNotebook: () => Notebook;
  readonly readPackageHover: (cell: string, source: string, offset: number) => PackageHover | undefined;
  readonly openPackage: (selection: PackageSelection) => void;
  /** Applies `edits`, made against the cell's current text, to the cell. */
  readonly editCell: (cellName: string, edits: readonly CellEdit[], history?: EditHistoryGroup) => void;
  /** Shows `span` of the cell in its editor. */
  readonly reveal: (cellName: string, span: CellSpan) => void;
  /** The name of the cell drawn as `cellId`, or `undefined` once it's gone. */
  readonly readCellName: (cellId: string) => string | undefined;
  /** What R says about the cell as it last ran, or `undefined` before R runs or while it's busy. */
  readonly askR: (
    cellName: string,
    question: RQuestion,
    options: {readonly signal: AbortSignal}
  ) => Promise<RAnswer | undefined>;
  /** The value names the cell or notebook at `specifier` shares, as the newest check found them. */
  readonly readSharedNames: (specifier: string) => readonly string[] | undefined;
  /** Columns from a successful run, never inferred from unevaluated source. */
  readonly readFrameColumns?: (
    cellName: string,
    exportName: string,
    language: 'r' | 'py' | 'lua'
  ) => FrameColumns | undefined | Promise<FrameColumns | undefined>;
  /** Reserves a window during the gesture, before the checker finds an external definition. */
  readonly prepareNodeNavigation: () => {
    readonly open: (specifier: string, name: string | undefined) => string | undefined;
    /** Closes the reservation only if it has not navigated. */
    readonly close: () => void;
  };
};

/** A feature's questions, of which a cell has one in flight at a time. */
type Feature = 'hover' | 'complete' | 'resolve' | 'signatureHelp' | 'definition' | 'references' | 'rename';

/*
 * Constants.
 */

const CHANGED_WHILE_RENAMING = 'The notebook changed while renaming. Rename again.';

const CHANGED_WHILE_FINDING = 'The notebook changed while finding references. Find them again.';

/** The `cell.x::` or `cell.x:::` an R cell reads a name through. */
const R_NAMESPACE_PREFIX = /^.*:::?/;

const NO_DEFINITION = 'There’s no definition to go to here.';

const DECLARED_ELSEWHERE = 'This is defined in a package’s or the language’s types, which don’t open here.';

const NO_REFERENCES = 'There’s no name here to find references to.';

/** The modules every notebook may import, as an import specifier's list names them. */
const BUILT_IN_SPECIFIERS: readonly ImportableSpecifier[] = Object.keys(listBuiltInExports()).map(
  specifier => ({specifier, detail: 'built-in'})
);

/*
 * Helpers.
 */

/** @sideEffect The returned service asks `checker` questions, and calls back to show and change cells. */
export function createNotebookLanguage(
  checker: NotebookChecker,
  searchImportableNodes: CellLanguageService['searchImportableNodes']
): {
  /** The service for the cell drawn as `cellId`, which keeps its id through a rename. */
  readonly forCell: (cellId: string) => CellLanguageService;
  /** Gives the service the page it shows and changes cells in, which a newer render replaces. */
  readonly attach: (page: LanguagePage) => void;
} {
  const attached: {page: LanguagePage | undefined} = {page: undefined};
  const readPage = (): LanguagePage => {
    if (attached.page === undefined) {
      throw new Error('The language service was asked a question before its page was attached.');
    }
    return attached.page;
  };
  const readNotebook = (): Notebook => readPage().readNotebook();
  const inFlight = new Map<string, AbortController>();

  /** A fresh signal for `feature` in the cell, which ends the question asked before it. */
  const startQuestion = (cellId: string, feature: Feature): AbortSignal => {
    const key = `${cellId}\n${feature}`;
    inFlight.get(key)?.abort();
    const controller = new AbortController();
    inFlight.set(key, controller);
    return controller.signal;
  };

  const ask = (cellName: string, source: string, offset: number) => ({
    notebook: computeNotebookWith(readNotebook(), cellName, source),
    cell: cellName,
    offset
  });

  const showDefinition = (
    targets: readonly DefinitionTarget[],
    navigation: ReturnType<LanguagePage['prepareNodeNavigation']>
  ): string | undefined => {
    const target = targets.find(candidate => candidate.kind !== 'declaration');
    if (target === undefined) {
      return targets.length === 0 ? NO_DEFINITION : DECLARED_ELSEWHERE;
    }
    if (target.kind === 'node') {
      return navigation.open(target.specifier, target.name);
    }
    if (target.kind === 'cell') {
      readPage().reveal(target.cell, {from: target.from, to: target.to});
      return undefined;
    }
    if (target.kind === 'export') {
      const cell = readNotebook().cells.find(candidate => candidate.name === target.cell);
      if (cell === undefined) {
        return NO_DEFINITION;
      }
      readPage().reveal(target.cell, computeShareDefinition(cell.source, target.name));
    }
    return undefined;
  };

  const forCell = (cellId: string): CellLanguageService => {
    // Read at each question, so a cell renamed since its editor loaded is asked about by its new name.
    const readName = (): string => readPage().readCellName(cellId) ?? cellId;
    const readLanguage = () => {
      const cellName = readName();
      return readNotebook().cells.find(cell => cell.name === cellName)?.language;
    };
    const readFeatureRoute = (feature: LanguageFeature) => readLanguageFeatureRoute(readLanguage(), feature);
    // R has no checker, so these ask R itself about the cell as it last ran.
    const askR = (feature: Feature, question: RQuestion): Promise<RAnswer | undefined> =>
      readPage().askR(readName(), question, {signal: startQuestion(cellId, feature)});
    const askRHover = async (source: string, offset: number, signal: AbortSignal) => {
      const span = readRNameAt(source, offset, 'chain');
      const answer =
        span === undefined
          ? undefined
          : await readPage().askR(readName(), {kind: 'hover', name: span.name}, {signal});
      return span !== undefined && answer?.kind === 'hover' ? computeRHover(span, answer) : undefined;
    };
    const askRCompletions = async (source: string, offset: number) => {
      const question = readRCompletionQuestion(source, offset);
      const answer = question === undefined ? undefined : await askR('complete', question);
      return answer?.kind === 'complete' ? computeRCompletions(source, offset, answer) : undefined;
    };
    const askRSignatureHelp = async (source: string, offset: number) => {
      const call = findRCall(source, offset);
      const answer =
        call === undefined ? undefined : await askR('signatureHelp', {kind: 'signature', name: call.name});
      return call !== undefined && answer?.kind === 'signature'
        ? computeRSignatureHelp(call, answer.parameters)
        : undefined;
    };
    const readRFrameColumns = async (context: FrameContext): Promise<FrameColumns | undefined> => {
      const answer = await askR('complete', {kind: 'complete', token: `${context.target}$`, call: undefined});
      if (answer?.kind !== 'complete' || answer.items.length === 0) {
        return undefined;
      }
      return {names: answer.items.map(item => item.slice(item.lastIndexOf('$') + 1)), isStale: false};
    };
    const completeFrames = async (source: string, offset: number) => {
      const cellName = readName();
      const cell = readNotebook().cells.find(candidate => candidate.name === cellName);
      const frameLanguage =
        cell === undefined ? undefined : CHECKING_LANGUAGES[cell.language].frameCompletion;
      if (cell === undefined || frameLanguage === undefined) {
        return undefined;
      }
      const context = readFrameContext(source, offset, frameLanguage);
      if (context === undefined) {
        return undefined;
      }
      const binding = await readFrameBinding(source, context.target, frameLanguage, cell.name);
      const recorded = await readPage().readFrameColumns?.(
        binding.cellName,
        binding.exportName,
        frameLanguage
      );
      const columns =
        recorded ??
        (readLanguageFeatureRoute(cell.language, 'complete') === 'r-editor'
          ? await readRFrameColumns(context)
          : undefined);
      return columns === undefined
        ? undefined
        : computeFrameCompletions(source, offset, frameLanguage, context, columns);
    };
    const completeNative = async (source: string, offset: number, triggerCharacter: string | undefined) => {
      if (readFeatureRoute('complete') === 'r-editor') {
        return (
          readRNamespaceCompletions(source, offset, readPage().readSharedNames) ??
          readRTableCompletions(source, offset) ??
          (await askRCompletions(source, offset))
        );
      }
      const signal = startQuestion(cellId, 'complete');
      const outcome = await checker.complete(ask(readName(), source, offset), {signal, triggerCharacter});
      return outcome.kind === 'answered' ? outcome.value : undefined;
    };
    const readHover = async (source: string, offset: number, signal: AbortSignal) => {
      if (readFeatureRoute('hover') === 'r-editor') {
        return readRTableHover(source, offset) ?? (await askRHover(source, offset, signal));
      }
      const outcome = await checker.hover(ask(readName(), source, offset), {signal});
      return outcome.kind === 'answered' ? outcome.value : undefined;
    };
    return {
      hover: async (source, offset) => {
        const pinned = readPage().readPackageHover(readName(), source, offset);
        if (pinned !== undefined) {
          return pinned;
        }
        const signal = startQuestion(cellId, 'hover');
        const hover = await readHover(source, offset, signal);
        if (signal.aborted || (hover === undefined && readFeatureRoute('hover') !== 'r-editor')) {
          return undefined;
        }
        const definition = await checker.definition(ask(readName(), source, offset), {
          signal,
          purpose: 'hover'
        });
        if (signal.aborted) {
          return undefined;
        }
        return computeDefinitionHover(hover, definition, source, offset);
      },
      openPackage: selection => readPage().openPackage(selection),
      complete: async (source, offset, triggerCharacter) => {
        const frames = await completeFrames(source, offset);
        return mergeFrameCompletions(frames, await completeNative(source, offset, triggerCharacter));
      },
      resolve: async (source, item) => {
        if (
          item.data &&
          typeof item.data === 'object' &&
          'provider' in item.data &&
          item.data.provider === 'frame-columns'
        ) {
          return undefined;
        }
        if (readFeatureRoute('resolveCompletion') === undefined) {
          return undefined;
        }
        if (readFeatureRoute('resolveCompletion') === 'r-editor') {
          return resolveRTableCompletion(source, item);
        }
        const signal = startQuestion(cellId, 'resolve');
        const {notebook, cell} = ask(readName(), source, 0);
        const outcome = await checker.resolveCompletion({notebook, cell}, item, {signal});
        return outcome.kind === 'answered' ? outcome.value : undefined;
      },
      signatureHelp: async (source, offset, triggerCharacter) => {
        if (readFeatureRoute('signatureHelp') === undefined) {
          return undefined;
        }
        if (readFeatureRoute('signatureHelp') === 'r-editor') {
          return readRTableSignatureHelp(source, offset) ?? (await askRSignatureHelp(source, offset));
        }
        const signal = startQuestion(cellId, 'signatureHelp');
        const outcome = await checker.signatureHelp(ask(readName(), source, offset), {
          signal,
          triggerCharacter
        });
        return outcome.kind === 'answered' ? outcome.value : undefined;
      },
      goToDefinition: async (source, offset) => {
        const navigation = readPage().prepareNodeNavigation();
        try {
          const signal = startQuestion(cellId, 'definition');
          const outcome = await checker.definition(ask(readName(), source, offset), {signal});
          if (
            outcome.kind === 'cancelled' ||
            signal.aborted ||
            readPage().readCellName(cellId) === undefined
          ) {
            return undefined;
          }
          return outcome.kind === 'crashed' ? outcome.message : showDefinition(outcome.value, navigation);
        } finally {
          navigation.close();
        }
      },
      rename: async (source, offset, newName) => {
        const language = readLanguage();
        const refusal = language === undefined ? undefined : CHECKING_LANGUAGES[language].renameRefusal;
        if (refusal !== undefined) {
          return refusal;
        }
        const signal = startQuestion(cellId, 'rename');
        const cellName = readName();
        const outcome = await checker.rename(ask(cellName, source, offset), newName, {signal});
        if (outcome.kind === 'cancelled' || signal.aborted || readPage().readCellName(cellId) !== cellName) {
          return CHANGED_WHILE_RENAMING;
        }
        if (outcome.kind === 'crashed') {
          return outcome.message;
        }
        if (outcome.value.kind === 'refused') {
          return outcome.value.reason;
        }
        return applySymbolRename(outcome.value.changes, readNotebook(), readPage);
      },
      findReferences: async (source, offset) => {
        const signal = startQuestion(cellId, 'references');
        const outcome = await checker.references(ask(readName(), source, offset), {signal});
        if (outcome.kind === 'cancelled') {
          return CHANGED_WHILE_FINDING;
        }
        if (outcome.kind === 'crashed') {
          return outcome.message;
        }
        return computeSymbolReferences(outcome.value, readNotebook());
      },
      revealReference: reference => readPage().reveal(reference.cellName, reference.span),
      revealCell: cellName => readPage().reveal(cellName, {from: 0, to: 0}),
      cancel: () => {
        for (const [key, controller] of inFlight) {
          if (key.startsWith(`${cellId}\n`)) {
            controller.abort();
            inFlight.delete(key);
          }
        }
      },
      readImportableSpecifiers: () => listImportableSpecifiers(readNotebook(), readName()),
      searchImportableNodes,
      readSqlCompletionCatalog: async () => {
        const signal = startQuestion(cellId, 'complete');
        const cell = readName();
        const notebook = readNotebook();
        const snapshot = JSON.stringify(notebook.cells);
        const outcome = await checker.sqlCompletionCatalog({notebook, cell}, {signal});
        return outcome.kind === 'answered' &&
          !signal.aborted &&
          readName() === cell &&
          JSON.stringify(readNotebook().cells) === snapshot
          ? outcome.value
          : undefined;
      }
    };
  };

  return {
    forCell,
    attach: page => {
      attached.page = page;
    }
  };
}

/**
 * The references in notebook order, each with its line, and the cells that read the name where no
 * search can place it, or why there are none to list. They hold only while every cell they're in reads
 * as it did when they were found.
 */
export function computeSymbolReferences(
  found: ReferencesAnswer,
  notebook: Notebook
): SymbolReferences | string {
  const entries = [
    ...found.places.map(entry => ({...entry, scope: 'place' as const})),
    ...found.firstReads.map(entry => ({...entry, scope: 'cell' as const}))
  ];
  if (!entries.every(entry => readCellSource(notebook, entry.cell) === entry.source)) {
    return CHANGED_WHILE_FINDING;
  }
  const order = new Map(notebook.cells.map((cell, index) => [cell.name, index]));
  const references = entries
    .toSorted((a, b) => (order.get(a.cell) ?? 0) - (order.get(b.cell) ?? 0))
    .flatMap(entry => entry.spans.map(span => computeReference(entry.cell, entry.source, span, entry.scope)));
  const [first] = references;
  if (first === undefined) {
    return NO_REFERENCES;
  }
  const named = references.find(reference => reference.scope === 'place') ?? first;
  // An R cell's first read marks `cell.x::name` whole, so its name is what follows `::`.
  const name = named.text.slice(named.match.from, named.match.to).replace(R_NAMESPACE_PREFIX, '');
  return {name, references, unlisted: found.unlisted};
}

/** @sideEffect Applies source edits as one history group. */
function applySymbolRename(
  changes: readonly CellRenameChange[],
  notebook: Notebook,
  readPage: () => LanguagePage
): string | undefined {
  if (!changes.every(change => readCellSource(notebook, change.cell) === change.source)) {
    return CHANGED_WHILE_RENAMING;
  }
  const history = createEditHistoryGroup();
  for (const change of changes) {
    readPage().editCell(change.cell, change.edits, history);
  }
  return undefined;
}

/**
 * Where a cell of another language writes a name it shares: its assignment, or its `def` or `class`. The
 * cell's start when its text names none, as a name an R cell shares through a list may.
 */
function computeShareDefinition(source: string, name: string | undefined): CellSpan {
  return (name === undefined ? undefined : findShareDefinition(source, name)) ?? {from: 0, to: 0};
}

/** The cells above `cellName`, as `cell:` specifiers, then the built-ins. Prose shares nothing to import. */
function listImportableSpecifiers(notebook: Notebook, cellName: string): readonly ImportableSpecifier[] {
  const index = notebook.cells.findIndex(cell => cell.name === cellName);
  const cells = notebook.cells
    .slice(0, Math.max(index, 0))
    .filter(isCodeCell)
    .map(cell => ({specifier: `cell:${cell.name}`, detail: LANGUAGE_NAMES[cell.language].name}));
  return [...cells, ...BUILT_IN_SPECIFIERS];
}

function computeReference(
  cellName: string,
  source: string,
  span: CellSpan,
  scope: SymbolReference['scope']
): SymbolReference {
  const lineStart = source.lastIndexOf('\n', span.from - 1) + 1;
  const nextBreak = source.indexOf('\n', span.from);
  const lineEnd = nextBreak === -1 ? source.length : nextBreak;
  const line = source.slice(0, lineStart).split('\n').length;
  return {
    cellName,
    scope,
    span,
    line,
    text: source.slice(lineStart, lineEnd),
    match: {from: span.from - lineStart, to: Math.min(span.to, lineEnd) - lineStart}
  };
}

function computeNotebookWith(notebook: Notebook, cellName: string, source: string): Notebook {
  return {
    ...notebook,
    cells: notebook.cells.map(cell => (cell.name === cellName ? {...cell, source} : cell))
  };
}

function readCellSource(notebook: Notebook, cellName: string): string | undefined {
  return notebook.cells.find(cell => cell.name === cellName)?.source;
}

function computeDefinitionHover(
  hover: PackageHover | undefined,
  definition: Awaited<ReturnType<NotebookChecker['definition']>>,
  source: string,
  offset: number
): PackageHover | undefined {
  const hasDefinition =
    definition.kind === 'answered' && definition.value.some(target => target.kind !== 'declaration');
  if (hover !== undefined) {
    return {...hover, hasDefinition};
  }
  const span = hasDefinition ? readRNameAt(source, offset, 'chain') : undefined;
  return span === undefined ? undefined : {from: span.from, to: span.to, markdown: '', hasDefinition};
}
