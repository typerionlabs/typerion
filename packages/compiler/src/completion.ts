import {RESERVED_PREFIX} from '#/emittedJavaScript.ts';
import {checkIsQueryModuleSpecifier} from '#/notebookProgram.ts';
import type {ProgramCell} from '#/notebookProgram.ts';
import {computeSpan, computeWordStart} from '#/sourcePositions.ts';
import {mapTextSpan} from '#/textCells.ts';
import type {
  CellCompletion,
  CellCompletions,
  CellEdit,
  ResolvedCompletion,
  TypeScriptCompletionItem,
  TypeScriptCompletionList
} from '#/types/language.ts';

/*
 * Types.
 */

type TextMapping = {
  readonly segments: Extract<ProgramCell['module'], {readonly kind: 'text'}>['mapping'];
  readonly path: string;
};

/*
 * Constants.
 */

/**
 * The service takes no formatting settings and writes
 * `import { a, b }`, where notebooks write `import {a, b}`.
 */
const SPACED_IMPORT_BRACES = /^(\s*import\s+(?:type\s+)?)\{\s+([^}]*?)\s+\}/gm;

/** LSP method, field, property and enum-member kinds preserve quoted keys that share a helper's prefix. */
const MEMBER_COMPLETION_KINDS: ReadonlySet<number> = new Set([2, 5, 10, 20]);

export function computeCellCompletions(
  list: TypeScriptCompletionList,
  source: string,
  offset: number,
  cell?: ProgramCell,
  path?: string
): CellCompletions {
  const from = computeWordStart(source, offset);
  const mapping = readTextMapping(cell, path);
  const authoredFrom =
    mapping === undefined ? from : mapTextSpan(mapping.segments, {from, to: from}, mapping.path)?.from;
  if (authoredFrom === undefined) {
    throw new Error('The completion starts outside its live value.');
  }
  const documentPath = path ?? cell?.path;
  const items = list.items.flatMap(item => {
    if (checkIsPrivateQueryImport(item, documentPath)) {
      return [];
    }
    return computeCellCompletion(item, source, from, offset, mapping) ?? [];
  });
  return {cellSource: cell?.source ?? source, from: authoredFrom, isIncomplete: list.isIncomplete, items};
}

/*
 * Helpers.
 */

export function computeResolvedCompletion(
  item: TypeScriptCompletionItem,
  source: string,
  cell?: ProgramCell,
  path?: string
): ResolvedCompletion {
  if (checkIsPrivateQueryImport(item, path ?? cell?.path)) {
    throw new Error(
      'That completion imports an editor-only document, so it cannot be applied to this notebook.'
    );
  }
  const mapping = readTextMapping(cell, path);
  return {
    cellSource: cell?.source ?? source,
    detail: item.detail,
    documentation: readMarkup(item.documentation),
    additionalEdits: (item.additionalTextEdits ?? []).map(edit => {
      const placed = placeCompletionEdit(
        {...computeSpan(source, edit.range), insert: tidyImportBraces(edit.newText)},
        mapping
      );
      if (placed === undefined) {
        throw new Error(
          'That completion would edit outside a live value, so it cannot be applied to Markdown.'
        );
      }
      return placed;
    })
  };
}

/** Markdown, or `undefined` for none, since the language service sends an empty string for none. */
export function readMarkup(content: TypeScriptCompletionItem['documentation']): string | undefined {
  const text = typeof content === 'string' ? content : content?.value;
  return text === '' ? undefined : text;
}

function readTextMapping(cell: ProgramCell | undefined, path: string | undefined): TextMapping | undefined {
  return cell?.module.kind === 'text' ? {segments: cell.module.mapping, path: path ?? cell.path} : undefined;
}

function checkIsPrivateQueryImport(item: TypeScriptCompletionItem, path: string | undefined): boolean {
  const source = item.labelDetails?.description;
  return source !== undefined && path !== undefined && checkIsQueryModuleSpecifier(source, path);
}

function computeCellCompletion(
  item: TypeScriptCompletionItem,
  source: string,
  from: number,
  offset: number,
  mapping: TextMapping | undefined
): CellCompletion | undefined {
  const importSource = item.labelDetails?.description;
  if (mapping !== undefined && checkIsUnavailableCompletion(item, importSource)) {
    return undefined;
  }
  const edit = placeCompletionEdit(computeCompletionEdit(item, source, from, offset), mapping);
  if (edit === undefined || checkHasUnplacedEdits(item, source, mapping)) {
    return undefined;
  }
  return {
    label: item.label,
    labelDetail: item.labelDetails?.detail,
    source: importSource,
    kind: item.kind,
    detail: item.detail,
    sortText: item.sortText ?? item.label,
    edit,
    item
  };
}

function checkIsUnavailableCompletion(
  item: TypeScriptCompletionItem,
  importSource: string | undefined
): boolean {
  if (importSource !== undefined && importSource.length > 0) {
    return true;
  }
  return (
    item.label.startsWith(RESERVED_PREFIX) &&
    (item.kind === undefined || !MEMBER_COMPLETION_KINDS.has(item.kind))
  );
}

function checkHasUnplacedEdits(
  item: TypeScriptCompletionItem,
  source: string,
  mapping: TextMapping | undefined
): boolean {
  return (
    mapping !== undefined &&
    (item.additionalTextEdits ?? []).some(
      edit => mapTextSpan(mapping.segments, computeSpan(source, edit.range), mapping.path) === undefined
    )
  );
}

function placeCompletionEdit(edit: CellEdit, mapping: TextMapping | undefined): CellEdit | undefined {
  if (mapping === undefined) {
    return edit;
  }
  const span = mapTextSpan(mapping.segments, edit, mapping.path);
  return span === undefined ? undefined : {...span, insert: edit.insert};
}

/** An insert-or-replace edit offers two spans. Inserting keeps the text after the cursor, as editors do. */
function computeCompletionEdit(
  item: TypeScriptCompletionItem,
  source: string,
  from: number,
  offset: number
): CellEdit {
  const {textEdit} = item;
  if (textEdit === undefined) {
    return {from, to: offset, insert: item.insertText ?? item.label};
  }
  const range = 'range' in textEdit ? textEdit.range : textEdit.insert;
  return {...computeSpan(source, range), insert: tidyImportBraces(textEdit.newText)};
}

function tidyImportBraces(text: string): string {
  return text.replace(SPACED_IMPORT_BRACES, '$1{$2}');
}
