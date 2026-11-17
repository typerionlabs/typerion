/*
 * Completion in the Sources editor. After an `@` at the start of a line it offers the common entry
 * types, each as a ready-made entry to fill in, and inside an entry it offers the fields a reference
 * list shows. Most authors fill in a template rather than type BibTeX's braces.
 */

import {snippetCompletion} from '@codemirror/autocomplete';
import type {Completion, CompletionContext, CompletionResult} from '@codemirror/autocomplete';

/*
 * Types.
 */

type EntryTemplate = {
  readonly type: string;
  /** What the entry is for, in the words an author would look for. */
  readonly detail: string;
  readonly fields: readonly string[];
};

/*
 * Constants.
 */

/** An entry type being typed at the start of a line. */
const ENTRY_TYPE_BEFORE_PATTERN = /^\s*@[A-Za-z]*$/;

/** A field name being typed at the start of a line inside an entry. */
const FIELD_BEFORE_PATTERN = /^\s+[A-Za-z]*$/;

/** The last entry's start, with no other entry after it. */
const LAST_ENTRY_PATTERN = /@[A-Za-z]+\s*\{[^@]*$/;

const ENTRY_TEMPLATES: readonly EntryTemplate[] = [
  {type: 'misc', detail: 'Website, or anything else', fields: ['author', 'title', 'year', 'url']},
  {type: 'article', detail: 'Journal paper', fields: ['author', 'title', 'journal', 'year', 'doi']},
  {type: 'book', detail: 'Book', fields: ['author', 'title', 'publisher', 'year']},
  {
    type: 'inproceedings',
    detail: 'Conference paper',
    fields: ['author', 'title', 'booktitle', 'year', 'doi']
  },
  {type: 'techreport', detail: 'Report', fields: ['author', 'title', 'institution', 'year', 'url']},
  {type: 'dataset', detail: 'Dataset', fields: ['author', 'title', 'year', 'url', 'licence']}
];

/** The fields a reference list reads, with what each holds. */
const FIELDS: readonly {readonly name: string; readonly detail: string}[] = [
  {name: 'author', detail: 'Names joined by "and", as "Last, First"'},
  {name: 'title', detail: 'The title, the one field every entry needs'},
  {name: 'year', detail: 'The year it was published'},
  {name: 'journal', detail: 'Where a paper was published'},
  {name: 'booktitle', detail: 'The proceedings a paper is in'},
  {name: 'publisher', detail: 'Who published it'},
  {name: 'institution', detail: 'Who issued a report'},
  {name: 'howpublished', detail: 'Where it was published, for anything else'},
  {name: 'url', detail: 'Where to read it'},
  {name: 'doi', detail: 'Its DOI, which links when there is no URL'},
  {name: 'licence', detail: 'Its terms of use, such as CC BY 4.0'},
  {name: 'note', detail: 'Anything a reader should know'}
];

const ENTRY_COMPLETIONS: readonly Completion[] = ENTRY_TEMPLATES.map(template =>
  snippetCompletion(
    `@${template.type}{\${key},\n${template.fields.map(field => `  ${field} = {\${}}`).join(',\n')}\n}`,
    {label: `@${template.type}`, detail: template.detail, type: 'keyword'}
  )
);

const FIELD_COMPLETIONS: readonly Completion[] = FIELDS.map(field =>
  snippetCompletion(`${field.name} = {\${}},`, {label: field.name, detail: field.detail, type: 'property'})
);

/*
 * Helpers.
 */

/** Entry types at the start of a line outside an entry, and field names at the start of one inside. */
export function completeBibtex(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  const isInsideEntry = computeEntryDepth(context.state.doc.sliceString(0, line.from)) > 0;
  if (!isInsideEntry && ENTRY_TYPE_BEFORE_PATTERN.test(before)) {
    return {from: line.from + before.indexOf('@'), options: ENTRY_COMPLETIONS, validFor: /^@[A-Za-z]*$/};
  }
  if (isInsideEntry && FIELD_BEFORE_PATTERN.test(before)) {
    const word = context.matchBefore(/[A-Za-z]*/);
    return {from: word?.from ?? context.pos, options: FIELD_COMPLETIONS, validFor: /^[A-Za-z]*$/};
  }
  return null;
}

/** How many braces are open at the end of `text`, counted from the last entry's start. */
function computeEntryDepth(text: string): number {
  const entryStart = text.search(LAST_ENTRY_PATTERN);
  if (entryStart === -1) {
    return 0;
  }
  const entry = text.slice(entryStart);
  return (entry.match(/\{/g)?.length ?? 0) - (entry.match(/\}/g)?.length ?? 0);
}
