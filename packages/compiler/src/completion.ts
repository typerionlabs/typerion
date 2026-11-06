import {computeSpan, computeWordStart} from '#/sourcePositions.ts';
import type {
  CellCompletion,
  CellCompletions,
  CellEdit,
  ResolvedCompletion,
  TypeScriptCompletionItem,
  TypeScriptCompletionList
} from '#/types/language.ts';

/*
 * Constants.
 */

/**
 * The service takes no formatting settings and writes
 * `import { a, b }`, where notebooks write `import {a, b}`.
 */
const SPACED_IMPORT_BRACES = /^(\s*import\s+(?:type\s+)?)\{\s+([^}]*?)\s+\}/gm;

export function computeCellCompletions(
  list: TypeScriptCompletionList,
  source: string,
  offset: number
): CellCompletions {
  const from = computeWordStart(source, offset);
  const items = list.items.map((item): CellCompletion => ({
    label: item.label,
    labelDetail: item.labelDetails?.detail,
    source: item.labelDetails?.description,
    kind: item.kind,
    detail: item.detail,
    sortText: item.sortText ?? item.label,
    edit: computeCompletionEdit(item, source, from, offset),
    item
  }));
  return {cellSource: source, from, isIncomplete: list.isIncomplete, items};
}

/*
 * Helpers.
 */

export function computeResolvedCompletion(
  item: TypeScriptCompletionItem,
  source: string
): ResolvedCompletion {
  return {
    cellSource: source,
    detail: item.detail,
    documentation: readMarkup(item.documentation),
    additionalEdits: (item.additionalTextEdits ?? []).map(edit => ({
      ...computeSpan(source, edit.range),
      insert: tidyImportBraces(edit.newText)
    }))
  };
}

/** Markdown, or `undefined` for none, since the language service sends an empty string for none. */
export function readMarkup(content: TypeScriptCompletionItem['documentation']): string | undefined {
  const text = typeof content === 'string' ? content : content?.value;
  return text === '' ? undefined : text;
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
