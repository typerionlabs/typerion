import {readCompilers} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {computeCellCompletions, computeResolvedCompletion} from '#/completion.ts';
import {computeDefinitionTarget} from '#/definition.ts';
import {computeCellHover} from '#/hover.ts';
import {checkIsCellPath, computeNotebookProgram} from '#/notebookProgram.ts';
import type {NotebookProgram, ProgramCell} from '#/notebookProgram.ts';
import {computeCellReferences} from '#/references.ts';
import {checkRenameName, computeRenameOutcome, describeRenameRefusal} from '#/rename.ts';
import {computeCellSignatureHelp} from '#/signatureHelp.ts';
import {computePosition, readIdentifier, readWordAt} from '#/sourcePositions.ts';
import type {LanguageAnswer, LanguageQuestion} from '#/types/checker.ts';
import type {TypeScriptSession} from '#/types/compile.ts';
import type {
  CellCompletions,
  CellHover,
  CellSignatureHelp,
  DefinitionTarget,
  RenameOutcome,
  TypeScriptCompletionItem,
  TypeScriptRename
} from '#/types/language.ts';

/*
 * Types.
 */

type QuestionContext = {
  readonly session: TypeScriptSession;
  readonly files: ReadonlyMap<string, string>;
  readonly program: NotebookProgram;
  readonly cell: ProgramCell;
};

/**
 * Every file but the cells' stays as the last check left it, so a question never resolves a node or
 * fetches a package.
 * @sideEffect Updates the TypeScript session's open files, and starts a session when none is running.
 */
export function answerLanguageQuestion(tools: CompileTools, question: LanguageQuestion): LanguageAnswer {
  const program = computeNotebookProgram(question.notebook.cells, []);
  const cell = readTypeScriptCell(program, question.cell);
  if (question.feature === 'resolveCompletion' && !checkIsCellItem(question.item, cell)) {
    throw new Error(
      `That completion wasn't one \`${question.cell}\` offered, so it can't be resolved there.`
    );
  }
  if (question.feature === 'rename') {
    const refusal = checkRenameName(question.newName);
    if (refusal !== undefined) {
      return {feature: 'rename', value: {kind: 'refused', reason: refusal}};
    }
  }
  return readCompilers(tools).askTypeScript(
    openFiles => computeQuestionFiles(openFiles, program),
    (session, files) => answerOnSession({session, files, program, cell}, question)
  );
}

/*
 * Helpers.
 */

function answerOnSession(context: QuestionContext, question: LanguageQuestion): LanguageAnswer {
  switch (question.feature) {
    case 'hover':
      return {feature: 'hover', value: answerHover(context, question.offset)};
    case 'complete':
      return {
        feature: 'complete',
        value: answerCompletion(context, question.offset, question.triggerCharacter)
      };
    case 'resolveCompletion': {
      const resolved = context.session.resolveCompletion(question.item);
      return {feature: 'resolveCompletion', value: computeResolvedCompletion(resolved, context.cell.source)};
    }
    case 'signatureHelp':
      return {
        feature: 'signatureHelp',
        value: answerSignatureHelp(context, question.offset, question.triggerCharacter)
      };
    case 'definition':
      return {feature: 'definition', value: answerDefinition(context, question.offset)};
    case 'references': {
      const {session, files, program, cell} = context;
      const locations = session.references(cell.path, computePosition(cell.source, question.offset));
      return {feature: 'references', value: computeCellReferences(locations, program, files)};
    }
    case 'rename':
      return {feature: 'rename', value: renameSymbol(context, question.offset, question.newName)};
  }
}

function answerHover({session, cell}: QuestionContext, offset: number): CellHover | undefined {
  const hover = session.hover(cell.path, computePosition(cell.source, offset));
  return hover === undefined ? undefined : computeCellHover(hover, cell.source, offset);
}

function answerCompletion(
  {session, cell}: QuestionContext,
  offset: number,
  triggerCharacter: string | undefined
): CellCompletions | undefined {
  const list = session.complete(cell.path, computePosition(cell.source, offset), triggerCharacter);
  return list === undefined ? undefined : computeCellCompletions(list, cell.source, offset);
}

function answerSignatureHelp(
  {session, cell}: QuestionContext,
  offset: number,
  triggerCharacter: string | undefined
): CellSignatureHelp | undefined {
  const help = session.signatureHelp(cell.path, computePosition(cell.source, offset), triggerCharacter);
  return help === undefined ? undefined : computeCellSignatureHelp(help);
}

function answerDefinition(
  {session, files, program, cell}: QuestionContext,
  offset: number
): readonly DefinitionTarget[] {
  return session
    .definition(cell.path, computePosition(cell.source, offset))
    .map(location => computeDefinitionTarget(location, program, files));
}

/**
 * Renames at the cursor, which renames a local name, a property or an import's own alias as written.
 * Only a name imported as is, which the cursor's rename would alias in this cell alone, is renamed at
 * its definition, so its export and every import of it follow.
 */
function renameSymbol(context: QuestionContext, offset: number, newName: string): RenameOutcome {
  const {session, files, program, cell} = context;
  const position = computePosition(cell.source, offset);
  const atCursor = session.rename(cell.path, position, newName);
  const definitions = session.definition(cell.path, position).map(location => ({
    location,
    target: computeDefinitionTarget(location, program, files)
  }));
  const owner = definitions.find(({target}) => target.kind !== 'declaration');
  if (atCursor.kind === 'refused') {
    return describeCursorRefusal(atCursor, definitions, program);
  }
  const name = readWordAt(cell.source, offset);
  const isImportedAsIs =
    name !== undefined &&
    checkAliasesImport(atCursor, name, newName) &&
    owner !== undefined &&
    readIdentifier(files.get(owner.location.path) ?? '', owner.location.range) === name;
  if (!isImportedAsIs) {
    return computeRenameOutcome(atCursor, program, files);
  }
  const refusal = describeRenameRefusal(owner.target, program);
  if (refusal !== undefined) {
    return {kind: 'refused', reason: refusal};
  }
  const atDefinition = session.rename(owner.location.path, owner.location.range.start, newName);
  return computeRenameOutcome(atDefinition, program, files);
}

/** A name only declarations define comes from a package or the language, which says more than "nothing". */
function describeCursorRefusal(
  refused: RenameOutcome,
  definitions: readonly {readonly target: DefinitionTarget}[],
  program: NotebookProgram
): RenameOutcome {
  const [first] = definitions;
  if (first === undefined || definitions.some(({target}) => target.kind !== 'declaration')) {
    return refused;
  }
  return {kind: 'refused', reason: describeRenameRefusal(first.target, program) ?? ''};
}

/** The language service keeps an import's name by writing `name as newName` in its braces. */
function checkAliasesImport(rename: TypeScriptRename, name: string, newName: string): boolean {
  if (rename.kind === 'refused') {
    return false;
  }
  const alias = `${name} as ${newName}`;
  return [...rename.editsByPath.values()].some(edits => edits.some(edit => edit.newText === alias));
}

/**
 * A completion item names the file and offset it was made for. One from another cell, or not from the
 * language service at all, would crash the session, so it's refused first.
 */
function checkIsCellItem(item: TypeScriptCompletionItem, cell: ProgramCell): boolean {
  const {data} = item;
  return typeof data === 'object' && data !== null && 'fileName' in data && data.fileName === cell.path;
}

function computeQuestionFiles(
  openFiles: ReadonlyMap<string, string>,
  program: NotebookProgram
): ReadonlyMap<string, string> {
  const others = [...openFiles].filter(([path]) => !checkIsCellPath(path));
  return new Map([...others, ...program.files]);
}

function readTypeScriptCell(program: NotebookProgram, name: string): ProgramCell {
  const cell = program.cells.find(candidate => candidate.name === name);
  if (cell?.module.kind !== 'source') {
    throw new Error(`The notebook has no TypeScript cell named \`${name}\` to ask about.`);
  }
  return cell;
}
