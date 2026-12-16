# Authoring behavior

Contributor reference for how authoring works today. For notebook-writing instructions, start with
the [author guide](../packages/library/src/guide/start.md).

A notebook holds data cells, code cells and text cells. This page covers what an author edits and
what a reader sees for each, and the values that pass between them.

## Data cells

A data cell is a `csv` fence. In edit mode it opens as a full-width spreadsheet-style grid
(`DataGrid`). Read mode shows the output table. Large grids scroll through virtual rows, and Find
searches every row.

Undo and redo restore the CSV and its column settings together. Column names stay byte-exact, while
row line endings may normalize. Each column's menu sets its type, key or fixed set. Symbol rename
refuses to change a column from code and points to its grid header.

The cell's menu imports a CSV or TSV file, to replace the table or append rows by column name, and
exports the current table. An import with ragged rows or duplicate column names reports the problem
and leaves the table and its undo history unchanged. Unknown attributes, classes, read settings and
front matter survive every grid edit.

## Vim key bindings

Settings turns on Vim key bindings for every code editor and data grid. The browser stores the
choice and shares it across tabs. `j` and `k` cross cell boundaries, and `yy` and `p` share one
register across editors and grids. Language popups take keys before Vim, and Vim takes them before
the app's shortcuts. A grid row paste refuses rows wider than the table rather than drop fields.

## Text cells

A Markdown cell shows prose with live expressions such as `${cell.code.count}`. Edit opens the
source beside its preview, and Done returns to prose. A text cell shows a run status only when it
has live expressions. Plain prose has no executable module.

`typerion:text` exports `display(...values)` for live text from code. Pass signals directly: their
text updates without rerunning the cell body. One update accepts at most 1,000 values and 1,000,000
UTF-16 code units. A refusal fails its cell even if authored code catches the error.

Live strings always render as text, never as Markdown, HTML, TeX or diagram source.

### Formulas, notes and citations

`$…$` and `$$…$$` write formulas, `[^note]` writes a static note, and `[@source]` cites an entry in
the notebook's BibTeX, edited in Sources after the cells. In reading mode, only cited entries form
the Sources list. Note ownership and citation numbering follow cell order across the whole notebook.

### Markdown rendering

All prose shares one renderer, `ProseSurface` in `packages/editor/src/TextProse.tsx`. `TextProse` is
Edit's split preview. `ArticleProse` renders resting cells, Preview, library articles and published
notebooks. They share one type scale and spacing.

`renderTextTemplate` prepares trusted markup at the source boundary. `prepareArticleText` prepares
local articles, and `prepareNotebookReader` gives published readers serializable templates. A
prepared reader fills live values without loading Markdown, KaTeX or highlighting engines.

The parser is `markdown-it`'s default preset with `html: false`, `linkify: true` and
`typographer: true`, and no plugins. Notes, citations, formulas, live values, diagrams and read-only
task-list checkboxes are Typerion's own additions. Code fences use Shiki during preparation.

### Differences from GitHub Markdown

| Construct         | Typerion behavior                                            | Reason                                                 |
| ----------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| Raw HTML          | Escaped text, not elements.                                  | Authored HTML must not run or change the page.         |
| Quotes and dashes | Typographic punctuation.                                     | Prose gets reading typography. Code stays literal.     |
| Bare URLs         | Linkified by `markdown-it`, not GitHub's autolink grammar.   | One `linkify` policy on every prose surface.           |
| Task lists        | Disabled checkboxes.                                         | A reader cannot change notebook source.                |
| Unsafe URLs       | Active schemes and non-raster `data:` URLs are rejected.     | Links and images must not become an execution channel. |
| Footnotes         | Numbered across the notebook, shown below their owning text. | One notebook is one document.                          |
| Heading anchors   | See [heading anchors](#heading-anchors).                     | One notebook is one document.                          |

### Heading anchors

Heading ids follow GitHub's slug rules, with these differences:

- Repeats are numbered across all text cells, not per cell.
- An empty or symbol-only heading gets `heading`.
- An id that would collide with an app namespace, such as `cell-`, `note-N` or `main-content`, gets
  a `heading-` prefix.
- Ids come from authored text, never from live values.

Stored reader builds get the same anchors from their prepared HTML on the server. The notebook
checker does not validate link destinations or heading targets.

### Safety

Authored HTML is escaped, not filtered through an allowlist. URLs reject control characters and the
`javascript:`, `vbscript:`, `file:` and `data:` schemes, except raster `data:image` URLs. Diagrams
pass through DOMPurify and draw as isolated SVG images. Nothing permits raw SVG or HTML in Markdown.

### Diagrams

Root-level `mermaid` and `dot` fences draw diagrams. DOT runs off the main thread under the limits
in `packages/editor/src/diagramLimits.ts`.

Live values go only in DOT's quoted label attributes, or in Mermaid's plain quoted flowchart node
labels, each on its own line. A diagram with live values sets its direction in its `flowchart` or
`graph` header.

### Tests

`packages/editor/src/textElements.fixture.ts` is the reference document, checked by
`markdownConformance.test.ts` and `TextProse.test.tsx`. `commonmark.test.ts` runs the vendored
[CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/spec.json) examples, with named allowlists
for our options. CommonMark examples are copyright John MacFarlane, 2014–16, under [CC BY-SA
4.0](https://creativecommons.org/licenses/by-sa/4.0/). Storybook's `Editor/TextProse` → **Every
element** shows every supported element.

App builds ship one `THIRD_PARTY_NOTICES.txt` for the whole app. Notebooks store no notices.

## React cells

Import `mount` and `useSignal` from `typerion:react` in a cell with a view shell, such as
`<div data-view></div>`. Pin `react` and `react-dom` in the notebook's lock: the runtime loads those
pinned modules, not a React of its own. `useSignal` updates the component without rerunning the cell
body. Retiring the run unmounts the root.

Hosts pass the build's `moduleUrlByPackage` to `RuntimeHost.run`. See
`packages/runtime/fixtures/react-view.typerion.md` for a working example.

## Reader inputs

Runtime number controls keep a typed draft until Enter or blur, then clamp it to the author's bounds
and step.

Each `file()` call draws a file chooser:

```ts
import {file} from 'typerion:input';

export const notes = file({accept: ['.txt'], label: 'Notes'});
export const contents = notes.isEmpty ? 'Choose notes.' : await notes.get().text();
```

`get()` returns the browser `File`, or an array with `multiple: true`, and throws when nothing is
chosen. Python's `typerion.input.file()` and R's `typerion::file()` return a native path that
ordinary readers such as `pandas.read_csv` accept, or `None` and `NULL` when empty. Python and R get
files only, not the other controls.

Python and R receive the bytes in bounded chunks and stage them read-only. A staged file lasts as
long as its choice, cell and worker, and is never saved in the notebook. One input accepts at most
100 MB and 1,000 files in total. A selection over either limit is refused whole and keeps the
previous choice.

A cell that fails or skips with a reachable empty chooser names the cell that needs a file, and
reruns when the choice changes.

## Tables

CSV data cells and Python and R workers keep column types through nested values, including empty and
all-null tables. JavaScript receives ordinary arrays.

### Number display

`@typerionlabs/format/numbers` formats computed numbers that have no author format: integers whole,
other values to six significant digits. Records keep full-precision text and format it when drawn. A
display change needs no record regeneration. Editing, sorting, search and picks use the original
value. Authored data and the value inspector show every stored digit.

### Python and R tables

`table()` from `typerion.view` in Python, or `typerion::table()` in R, shows a data frame, or in
Python a list of dictionaries:

```python
from typerion.view import table

picked = table([{"name": "Mars"}, {"name": "Venus"}], select="many", key="name")
```

`select="many"` returns the selected rows as the same kind of value, in table order. `select="one"`
returns one row, or `None` and `NULL`. With neither `select` nor `key`, the call only shows the
table. `key` names a column of unique values. Without one, each row is known by all its displayed
values. Reader picks and filter matches rerun the cell.

R selections subset the original frame. Factors, dates and R-only columns survive. Show each table
or chart in its own cell.

## Shared pick values

A chart pick keeps its value across TypeScript, Python and R, including open range ends, categories,
point rows and dates. In SQL, a range binds to `BETWEEN`, categories to `IN`, a point's x to a
scalar and a points pick to rows. A SQL cell that reads a pick may contain only `SELECT` statements.

R pick identity uses webR's internal `webr:::obj_address`. Before changing the webR pin, run the
identity cases in `packages/runtime/src/sandbox/r/rLane.test.ts`.
