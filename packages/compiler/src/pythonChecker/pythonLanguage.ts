import {parser} from '@lezer/python';

import {PRIVATE_SOURCE_MODULE, REVEAL_MODULE} from '#/pythonChecker/pythonProject.ts';
import type {PythonProject} from '#/pythonChecker/pythonProject.ts';
import {
  computePythonReferences,
  findPythonSymbol,
  readPythonDefinitions,
  renamePythonSymbol
} from '#/pythonChecker/pythonSymbols.ts';
import {
  computePythonLines,
  consumePythonRange,
  createPythonPosition,
  withPythonWorkspace
} from '#/pythonChecker/pythonWorkspace.ts';
import {checkRenameName} from '#/rename.ts';
import type {LanguageAnswer, LanguageQuestion} from '#/types/checker.ts';
import type {
  CellCompletion,
  CellCompletions,
  CellEdit,
  CellHover,
  CellSignature,
  CellSignatureHelp,
  CellSpan,
  LanguageCompletionItem,
  ResolvedCompletion
} from '#/types/language.ts';
import type {SharedSymbol} from '#/types/python.ts';
import type {Completion, FileHandle, SignatureInformation, TextEdit, Workspace} from '#/vendor/ty/ty_wasm.js';

/*
 * Types.
 */

type CompletionData = ResolvedCompletion & {
  readonly kind: 'python';
  readonly projectToken: string;
  readonly cell: string;
};

/*
 * Constants.
 */

const IDENTIFIER_SUFFIX = /[_\p{ID_Continue}]*$/u;
const COMPLETION_ORDER_WIDTH = 8;
const STRING_PREFIX_PATTERN = /^[rRuUbB]{0,2}(?:'''|"""|'|")/;
const MAX_STRING_PREFIX_LENGTH = 5;
const PRIVATE_MODULE_PREFIX = `${PRIVATE_SOURCE_MODULE}.`;
const REVEAL_MODULE_PREFIX = `${REVEAL_MODULE}.`;
const EMPTY_EDITS: readonly CellEdit[] = [];

/**
 * Native answers contain plain data that survives the query workspace.
 * @sideEffect Creates and frees a native query workspace.
 */
export function askPythonLanguage(
  project: PythonProject,
  projectToken: string,
  question: LanguageQuestion
): LanguageAnswer {
  const path = project.sourcePathByCell.get(question.cell);
  const source = path === undefined ? undefined : project.files.get(path);
  if (question.feature === 'resolveCompletion') {
    return {
      feature: question.feature,
      value: resolvePythonCompletion(question.item, projectToken, question.cell, source)
    };
  }
  switch (question.feature) {
    case 'definition':
      return withPythonWorkspace(project, (workspace, handles) => ({
        feature: 'definition',
        value: readPythonDefinitions(workspace, handles, project, question.cell, question.offset)
      }));
    case 'references':
    case 'rename':
      return askPythonSymbol(project, question).answer;
    default:
      if (path === undefined || source === undefined) {
        return {feature: question.feature, value: undefined};
      }
      return withPythonWorkspace(project, (workspace, handles): LanguageAnswer => {
        const handle = handles.get(path);
        const lines = computePythonLines(source);
        if (handle === undefined) {
          return {feature: question.feature, value: undefined};
        }
        switch (question.feature) {
          case 'hover':
            return {feature: question.feature, value: readHover(workspace, handle, lines, question.offset)};
          case 'complete':
            return {
              feature: question.feature,
              value: readCompletions(
                workspace,
                handle,
                lines,
                source,
                question.offset,
                projectToken,
                question.cell
              )
            };
          case 'signatureHelp':
            return {
              feature: question.feature,
              value: readSignatures(workspace, handle, lines, question.offset)
            };
        }
      });
  }
}

/**
 * A rename or a search for a Python cell's symbol, with the name it shares when another cell may read
 * it, so the other languages' cells can follow.
 * @sideEffect Creates and frees a native query workspace.
 */
export function askPythonSymbol(
  project: PythonProject,
  question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>
): {readonly answer: LanguageAnswer; readonly shared: SharedSymbol | undefined} {
  if (question.feature === 'rename') {
    const refusal = checkRenameName(question.newName);
    if (refusal !== undefined) {
      return {answer: {feature: 'rename', value: {kind: 'refused', reason: refusal}}, shared: undefined};
    }
  }
  const symbol = withPythonWorkspace(project, (workspace, handles) =>
    findPythonSymbol(workspace, handles, project, question.cell, question.offset)
  );
  if (question.feature === 'references') {
    const places = symbol.kind === 'found' ? computePythonReferences(symbol, project) : [];
    return {
      answer: {feature: 'references', value: {places, firstReads: [], unlisted: []}},
      shared: symbol.kind === 'found' ? symbol.shared : undefined
    };
  }
  if (symbol.kind === 'refused') {
    return {answer: {feature: 'rename', value: symbol}, shared: undefined};
  }
  const value = renamePythonSymbol(symbol, project, question.newName);
  return {answer: {feature: 'rename', value}, shared: value.kind === 'renamed' ? symbol.shared : undefined};
}

/*
 * Helpers.
 */

function resolvePythonCompletion(
  item: LanguageCompletionItem,
  projectToken: string,
  cell: string,
  source: string | undefined
): ResolvedCompletion {
  const data = item.data;
  if (source !== undefined && typeof data === 'object' && data !== null) {
    const candidate = data as Partial<CompletionData>;
    if (
      candidate.kind === 'python' &&
      candidate.projectToken === projectToken &&
      candidate.cell === cell &&
      candidate.cellSource === source
    ) {
      // Only this current project's converter issues the token carried by these plain results.
      const completion = candidate as CompletionData;
      return {
        cellSource: completion.cellSource,
        detail: completion.detail,
        documentation: completion.documentation,
        additionalEdits: completion.additionalEdits
      };
    }
  }
  throw new Error('The Python completion expired. Request new suggestions.');
}

/** @sideEffect Reads and frees a native hover. */
function readHover(
  workspace: Workspace,
  handle: FileHandle,
  lines: readonly CellSpan[],
  offset: number
): CellHover | undefined {
  const position = createPythonPosition(lines, offset);
  if (position === undefined) {
    return undefined;
  }
  const hover = workspace.hover(handle, position);
  if (hover === undefined) {
    return undefined;
  }
  try {
    const span = consumePythonRange(hover.range, lines);
    return span === undefined ? undefined : {...span, markdown: hover.markdown};
  } finally {
    hover.free();
  }
}

/** @sideEffect Reads and frees native completions. */
function readCompletions(
  workspace: Workspace,
  handle: FileHandle,
  lines: readonly CellSpan[],
  source: string,
  offset: number,
  projectToken: string,
  cell: string
): CellCompletions | undefined {
  const position = createPythonPosition(lines, offset);
  if (position === undefined) {
    return undefined;
  }
  const completions = workspace.completions(handle, position);
  try {
    const from = computeCompletionFrom(source, offset);
    const items: CellCompletion[] = [];
    for (const completion of completions) {
      const item = readCompletion(completion, items.length, lines, source, from, offset, projectToken, cell);
      if (item !== undefined) {
        items.push(item);
      }
    }
    return {
      cellSource: source,
      from,
      // Native imports and documentation belong to this exact source snapshot.
      isIncomplete: true,
      items
    };
  } finally {
    for (const completion of completions) {
      completion.free();
    }
  }
}

/** ty inserts whole literal values, including spaces and escapes. */
function computeCompletionFrom(source: string, offset: number): number {
  const node = parser.parse(source).resolveInner(offset, -1);
  if (node.name === 'String') {
    const opening = STRING_PREFIX_PATTERN.exec(source.slice(node.from, node.from + MAX_STRING_PREFIX_LENGTH));
    if (opening !== null && node.from + opening[0].length <= offset) {
      return node.from + opening[0].length;
    }
  }
  const prefix = IDENTIFIER_SUFFIX.exec(source.slice(0, offset))?.[0] ?? '';
  return offset - prefix.length;
}

function checkIsCompilerModule(module: string | undefined): boolean {
  return (
    module === PRIVATE_SOURCE_MODULE ||
    module?.startsWith(PRIVATE_MODULE_PREFIX) === true ||
    module === REVEAL_MODULE ||
    module?.startsWith(REVEAL_MODULE_PREFIX) === true
  );
}

/** @sideEffect Reads and frees a native completion's edits. */
function readCompletion(
  completion: Completion,
  index: number,
  lines: readonly CellSpan[],
  source: string,
  from: number,
  to: number,
  projectToken: string,
  cell: string
): CellCompletion | undefined {
  const module = completion.module_name;
  if (checkIsCompilerModule(module)) {
    return undefined;
  }
  const label = completion.name;
  const detail = completion.detail;
  const documentation = completion.documentation;
  const nativeKind = completion.kind;
  const kind = nativeKind === undefined ? undefined : nativeKind + 1;
  const insert = completion.insert_text ?? label;
  const sortText = String(index).padStart(COMPLETION_ORDER_WIDTH, '0');
  const additionalEdits = readCompletionEdits(completion.additional_text_edits, lines);
  const data: CompletionData = {
    kind: 'python',
    projectToken,
    cell,
    cellSource: source,
    detail,
    documentation,
    additionalEdits
  };
  return {
    label,
    labelDetail: detail,
    source: module,
    kind,
    detail,
    sortText,
    edit: {from, to, insert},
    item: {label, kind, detail, documentation, sortText, insertText: insert, data}
  };
}

/** @sideEffect Converts and frees native completion edits. */
function readCompletionEdits(
  nativeEdits: readonly TextEdit[] | undefined,
  lines: readonly CellSpan[]
): readonly CellEdit[] {
  if (nativeEdits === undefined || nativeEdits.length === 0) {
    return EMPTY_EDITS;
  }
  try {
    const edits: CellEdit[] = [];
    for (const edit of nativeEdits) {
      const span = consumePythonRange(edit.range, lines);
      if (span !== undefined) {
        edits.push({...span, insert: edit.new_text});
      }
    }
    return edits;
  } finally {
    for (const edit of nativeEdits) {
      edit.free();
    }
  }
}

/** @sideEffect Reads and frees native signatures. */
function readSignatures(
  workspace: Workspace,
  handle: FileHandle,
  lines: readonly CellSpan[],
  offset: number
): CellSignatureHelp | undefined {
  const position = createPythonPosition(lines, offset);
  if (position === undefined) {
    return undefined;
  }
  const help = workspace.signatureHelp(handle, position);
  if (help === undefined) {
    return undefined;
  }
  try {
    const nativeSignatures = help.signatures;
    try {
      const signatures: CellSignature[] = [];
      for (const nativeSignature of nativeSignatures) {
        const signature = readSignature(nativeSignature);
        if (signature === undefined) {
          return undefined;
        }
        signatures.push(signature);
      }
      if (signatures.length === 0) {
        return undefined;
      }
      return {
        signatures,
        activeSignature: help.active_signature ?? 0
      };
    } finally {
      for (const signature of nativeSignatures) {
        signature.free();
      }
    }
  } finally {
    help.free();
  }
}

/** @sideEffect Reads and frees a native signature's parameters. */
function readSignature(signature: SignatureInformation): CellSignature | undefined {
  const label = signature.label;
  const parameters = signature.parameters;
  try {
    const spans: CellSpan[] = [];
    let nextFrom = label.indexOf('(') + 1;
    for (const parameter of parameters) {
      const parameterLabel = parameter.label;
      const from = label.indexOf(parameterLabel, nextFrom);
      if (from < 0 || parameterLabel.length === 0) {
        return undefined;
      }
      nextFrom = from + parameterLabel.length;
      spans.push({from, to: nextFrom});
    }
    return {
      label,
      parameters: spans,
      documentation: signature.documentation,
      activeParameter: signature.active_parameter
    };
  } finally {
    for (const parameter of parameters) {
      parameter.free();
    }
  }
}
