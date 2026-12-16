# Authoring behavior

Contributor reference for how authoring works today. For notebook-writing instructions, start with
the [author guide](../packages/library/src/guide/start.md).

A notebook holds three kinds of authored content: data cells, code cells and text cells. This page
covers what an author edits and what a reader sees for each, plus the values that pass between them.

## Data cells

A data cell is a `csv` fence. In edit mode it opens as a full-width editable grid, with no second
output table or exports pane. Read mode shows the output table. Large grids scroll through virtual
rows instead of paging, and Find searches every row, including rows outside the visible window.

### Editing values

- Type to replace a value. Double-click or press Enter to edit it.
- Arrows and Tab move. Shift and the arrows select a range.
- Copy, cut and paste work with spreadsheets. Clipboard parsing keeps line breaks inside quoted
  fields and column names intact.
- Enter or Tab past the last stored row offers a new row. Leaving it blank does not change the CSV.
- Undo and redo restore the CSV and its column settings together.

Row line endings may normalize on read, write or field edits. Column names stay exact, and a name
such as `__proto__` keeps its values without changing a row's prototype.

### Columns

Rename a column by editing its header. Its menu inserts or deletes columns, chooses an automatic or
explicit type, and marks a key or a fixed set. Checkbox columns accept checkbox words such as `yes`
and `no`.

Diagnostics reveal their original CSV field. F12 on a column or key read in code selects its grid
field. Symbol rename refuses to change a column from code and points to its grid header instead.

### Import and export

The cell's menu imports a CSV or TSV file to replace the table, or to append rows by column name.
**Export CSV** in the same menu downloads the current table. An import with short or long rows, or
with duplicate decoded column names, reports the problem and leaves the table and its undo history
unchanged.

Grid edits go through normal checking, autosave and download. Unknown attributes, classes, read
settings and front matter stay intact.

## Editor settings and tooltips

### Vim key bindings

Open Settings from the gear at the foot of the sidebar to turn on Vim key bindings for every code
editor and data grid. The browser remembers the choice and shares changes across tabs. When the
browser blocks storage, the live tab keeps the choice, even when its app provider is replaced.

- `j` and `k` cross cell boundaries.
- `yy` and `p` share one register across editors, in grid input order. `V` selects rows.
- Language popups take keys before Vim, and Vim takes them before the app's standard shortcuts.
- Native editors stay read-only until the shared register and earlier accepted grid commands are
  ready.
- A row paste refuses rows wider than the table rather than drop fields. The source, column
  settings, undo history and register stay unchanged.

### Tooltips

A visual tooltip repeats the control's name or description. Screen readers get that information from
the control once. Hover opens name tooltips only on devices that hover. Touch keeps keyboard-focus
tooltips, but tapping a control does not open one when hydrated chrome replaces it in the same
place.

Icon buttons show their name in a tooltip by default. Menu buttons repeated on every cell and
notebook row keep their accessible names without a visual tooltip, through `IconButton`'s
`tooltip="none"`.

## Text cells and live text

### Live text

`typerion:text` exports `display(...values)`. Pass signals directly: their text updates without
rerunning the cell body. The host receives ordered `cell-text` values for the current run
generation. Numbers use the reader's locale and the shared `@typerionlabs/format/numbers` policy.

One update accepts at most 1,000 values and 1,000,000 UTF-16 code units in total, inclusive. The
count check runs before any signal is read, and an oversized prefix stops before the next value is
formatted. A refusal fails its cell even if authored code catches the error. Retiring the run stops
its subscriptions, and a retained `display` function then rejects further use.

### Editing text cells

A Markdown cell shows prose with live expressions such as `${cell.code.count}`. Edit opens the
source beside its preview. Clicking non-link prose, or the cell's surrounding padding, also opens
the source. Done returns to prose. While editing, values stay matched by expression and occurrence
until the next run supplies replacements.

A text cell with live expressions shows its run status. Plain prose and literal code examples have
no executable module. Their headers omit idle and completed labels. Errors, active runs and waits
stay visible, including after an expression is removed.

The text parser keeps fence-looking lines inside a live JavaScript string or template as part of
that expression. Fenced and indented code outside live expressions stays literal. Live strings
render as text, never as Markdown, HTML, TeX or diagram instructions.

On narrow screens, long words wrap, quotes stop indenting after three levels, and wide formulas
scroll within their paragraph or list item.

### Formulas, notes and citations

- `$…$` and `$$…$$` write formulas.
- `[^note]` with a `[^note]: …` definition writes a static note.
- `[@source]` cites a source. Edit the notebook's BibTeX in Sources, after its cells. Activating a
  citation while authoring focuses Sources, selects its BibTeX entry and announces the source key.

In reading mode, only cited entries form the Sources list. A footnote that mentions a publication
needs a `[@source]` citation to list it there. A note directly below its citing text has no return
arrow. Notes listed separately keep returns to distant references, and Sources keeps its citation
returns. Return links and note-reference fragments land below the page bar.

Note ownership and citation numbering follow the notebook's cell order.

### Markdown rendering

The prose components share one renderer, `ProseSurface`:

- `TextProse` takes a raw Markdown `source`. Edit's split preview uses it.
- `ArticleProse` renders resting text cells, Preview, library articles and published notebooks,
  through `CellView` or `ReadCell`.
- `TextNotes` renders a cell's notes.

They share one heading scale, list markers, code, tables and spacing. The notebook title stays
larger than a cell's level-one heading, including on phones. First and last block margins stay
inside the cell's padding.

`renderTextTemplate` prepares trusted markup at the source boundary. `prepareArticleText` prepares
local articles, and `prepareNotebookReader` gives published readers serializable templates. Prepared
readers fill live values without importing Markdown, KaTeX or highlighting engines.

The parser is `markdown-it`'s default preset with `html: false`, `linkify: true` and
`typographer: true`, and no plugins. It supports headings 1 to 6, paragraphs, emphasis,
strikethrough, inline and block code, links and reference links, autolinks, nested lists,
blockquotes, horizontal rules, tables, images, escapes, and hard and soft breaks. Reference syntax
inside a link label stays literal. Cell links are ordinary Markdown links.

Notes, citations, formulas, live values and diagrams are Typerion's own extensions. A small core
rule renders task-list markers as disabled, labelled checkboxes. The box uses `ui`'s checkbox tokens
and `Icon`, prepared as markup with no reader script, and its checked state comes only from the
source. Nested and mixed lists keep plain items' markers. Formulas scroll without clipping task
boxes.

Code examples in TypeScript, JavaScript, Python, R, SQL, Markdown, CSV, HTML and CSS use the
reader's Shiki highlighter during preparation. Unknown fence languages and indented code stay plain.
Wide tables and code scroll inside their own box. Diagram images reserve their known SVG size before
decoding. Remote Markdown images have no authored size until the browser loads them.

### Differences from GitHub Markdown

| Construct                                                 | Typerion behavior                                                                                                    | Reason                                                                                              |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Raw HTML, including `<details>`, `<br>` and `<img width>` | Escaped text, not elements. Typography also applies to that text.                                                    | Authored HTML must not execute or change the surrounding page. Use Markdown images and hard breaks. |
| Quotes, dashes, ellipses and `(c)`                        | Typographic punctuation, including curly quotes.                                                                     | The `typographer` option gives prose its reading typography. Code stays literal.                    |
| Bare URLs and email addresses                             | Linkified by `markdown-it`, not GitHub's exact extended-autolink grammar.                                            | One `linkify` policy applies on every prose surface.                                                |
| Task lists                                                | Disabled native checkboxes, named by the item's inline text. No bullet on task items.                                | A reader cannot change notebook source. Links in task text stay links.                              |
| Unsafe URLs                                               | Active schemes and non-raster data images are rejected.                                                              | Prose links and images must not become an execution channel.                                        |
| Footnotes                                                 | Notebook-wide numbering, with adjacent notes below their owning text. Values inside static definitions stay literal. | Notes share notebook order and stay readable without running a cell.                                |
| Heading anchors                                           | Unicode letters, marks, numbers, underscores and hyphens survive. See [heading anchors](#heading-anchors).           | One notebook is one document in Edit, Preview, articles and published readers.                      |

### Heading anchors

`[see below](#results)` links to `## Results`. Ids follow these rules:

- Text is lowercased. Unicode letters, marks, numbers, underscores and hyphens survive. Whitespace
  becomes hyphens, and other punctuation and symbols disappear. Unicode categories, not GitHub's
  generated character table, decide what is a letter. Non-Latin letters and combining marks survive.
- Inline emphasis and links contribute their text, code its literal text, and images their alt text.
- Ids come from authored text, never live values. A formula heading uses its TeX source, with live
  expressions rather than their results.
- Repeats get `-1`, `-2` across all text cells. Allocation also reserves literal suffixed headings:
  `Results`, `Results-1`, `Results` become `results`, `results-1`, `results-2`.
- A note's headings count after its cell's body headings.
- Unlike GitHub, an empty or symbol-only heading gets `heading`.
- Ids that would collide with structural namespaces gain a `heading-` prefix. The namespaces are
  `cell-`, `source-N`, `note-N` and their prefixed forms, note-reference ids, `cites-`, `typerion-`,
  `page-`, `main-content`, `notebooks-sidebar`, `settings` and generated React ids.

Heading links are native. They update the address and focus the heading below the sticky chrome,
without animation. The prepared heading's `tabindex="-1"` lets the browser own click and keyboard
navigation. An initial fragment waits for fonts and holds the article layout while earlier cells
settle. Stored reader builds get the same anchors from their trusted prepared HTML on the server,
without changing their version or adding a reader parser or script.

The notebook checker does not validate Markdown link destinations or heading targets.

### Safety

Authored HTML is escaped, not passed through a tag allowlist. Live values stay escaped text.

Static and live URLs reject control characters and the `javascript:`, `vbscript:`, `file:` and
`data:` schemes. Raster `data:image/gif`, `png`, `jpeg` and `webp` URLs are the exception. Markdown
links use `Link`'s prose recipe with native same-tab navigation.

Generated diagrams use DOMPurify's SVG, SVG-filter, HTML and MathML profiles. They permit
`foreignObject` and `style`, and forbid `script`, links, images and URL attributes. Their sized SVG
stays isolated in an image document. None of this permits raw SVG or HTML in Markdown.

### Diagrams

Root-level `mermaid` and `dot` fences draw diagrams. Diagram source is limited to 50,000 UTF-16 code
units. DOT runs off the main thread, refuses SVG above 2,000,000 units, and stops after a 5-second
deadline that includes time spent queued. These bounds are not a memory cap.

Live values have fixed places:

- **DOT:** quoted `label`, `xlabel`, `headlabel` or `taillabel` text. Never syntax, HTML labels or
  other attributes.
- **Mermaid:** plain quoted rectangular flowchart node labels, each declared on its own line. Text
  that would need Mermaid escaping refuses clearly and suggests DOT.

A diagram with live values sets its direction in the `flowchart` or `graph` header, not with a
`direction` statement. Static diagrams keep their native syntax.

### Tests and fixtures

- `packages/editor/src/textElements.fixture.ts` is the fixed document. `markdownConformance.test.ts`
  holds its renderer assertions, and `TextProse.test.tsx` its layout and accessibility checks.
- `commonmark.test.ts` runs every example from the vendored [CommonMark 0.31.2
  JSON](https://spec.commonmark.org/0.31.2/spec.json), with named allowlists for `html: false`,
  `typographer` and `linkify`. It compares DOM structure after removing presentation-only
  highlighting and code accessibility wrappers. The fixture is test-only and fetches nothing at
  runtime. CommonMark examples are copyright John MacFarlane, 2014–16, under [CC BY-SA
  4.0](https://creativecommons.org/licenses/by-sa/4.0/). The JSON has only been reformatted.
- Storybook's `Editor/TextProse` → **Every element** renders one Markdown string with every
  supported element, notes and formulas, through the same styles as the reader wrappers.

### Third-party notices

App builds ship one `THIRD_PARTY_NOTICES.txt` for the whole app, with the dependency inventory and
extra font and embedded-engine terms. Development serves the rendering supplement only, and
production adds the dependency inventory. Notebooks store no notices.

## React cells

Import `mount` and `useSignal` from `typerion:react` in a cell with a container view shell, such as
`<div data-view></div>`. Pin `react` and `react-dom` to matching versions in the notebook's lock.
The runtime loads the same pinned modules as authored React imports and JSX, not a React copy of its
own.

`useSignal` updates the component without subscribing the cell body. Repeated `mount` calls reuse
the run's root, and retiring the run unmounts it. A retained `mount` or `useSignal` rejects use
after retirement.

Hosts pass the build's `moduleUrlByPackage` to `RuntimeHost.run`. The fixture
`packages/runtime/fixtures/react-view.typerion.md` shows slider subscriptions, React-local counter
state, repeated mounting and retirement.

## Reader inputs

### Typed number controls

Runtime number controls share the sliders' exact-value editor. Typing keeps its draft until Enter or
blur, then clamps it to the author's bounds and applies the author's step. Invalid or empty text
restores the current value. Text fields keep Vim command keys literal.

Optional numeric filters use `NumberField` instead, where clearing a field means an open bound.

### Reader files

Each `file()` call draws a file chooser. In TypeScript, import `file` from `typerion:input`:

```ts
export const notes = file({accept: ['.txt'], label: 'Notes'});
export const contents = notes.isEmpty ? 'Choose notes.' : await notes.get().text();
```

`get()` returns the original browser `File`, or a readonly array with `multiple: true`. It throws
when no file is chosen. Check `isEmpty` first. Sharing an empty file signal with Python or R does
not throw while those cells import other exports.

| Language | Call                                                                         | Empty single choice | Chosen file                                                                       | `multiple`                                                              |
| -------- | ---------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Python   | `import typerion.input as ui`, then `ui.file(accept=['.csv'], label='Data')` | `None`              | `os.PathLike` with `name`, `size` and `type`. `pandas.read_csv(chosen)` reads it. | `multiple=True` returns an ordered list.                                |
| R        | `typerion::file(accept = c(".csv"), label = "Data")`                         | `NULL`              | A path any R reader accepts, with `$path`, `$name`, `$size` and `$type`.          | `multiple = TRUE` returns an ordered path vector with metadata vectors. |

Python and R get files only, not the other TypeScript controls. They receive bounded sequential
chunks, never one whole-file JavaScript `arrayBuffer()`. Their staged files are read-only. Zero-byte
files are real choices, and different files with the same name keep distinct native paths. A staged
file is released when its choice, declaration, importing cell or worker retires. Native paths last
only that long and are never saved in notebooks.

One input accepts at most **100,000,000 bytes (100 MB) in total** and **1,000 files**. A single 100
MB file is allowed. Each input has its own limits. Going over either one refuses the whole selection
before reading or staging, and keeps the previous choice. A file too large on its own is named with
its size and the limit, such as "rain.csv is 250 MB. A file opened here can be at most 100 MB."
Chunk size and selection limits are not interpreter or notebook memory limits.

A chooser created before a body error stays available. A failed or skipped cell with a reachable
empty chooser shows which cell needs a file, and reruns when the choice changes. Its original error
stays recorded. **Try again** restores the latest in-memory choices the current field still accepts.
Saving and reopening a notebook does not keep the reader's file bytes.

The capture boundary takes one native snapshot per run, preserving aliases between exports and
cells. If that clone refuses, the runtime probes each export separately, omits only those that
cannot cross, then captures the rest together. On that path accessors can run more than once. Only
the final snapshot supplies imported values.

## Tables

### Values across languages

CSV data cells and Python and R workers preserve column types through nested values, including empty
and all-null tables. JavaScript receives ordinary arrays, not table wrappers. Unwritten SQL cells
keep their declared column types on empty rows without loading the SQL engine.

If collecting column metadata would read an accessor, the whole value travels without private column
hints. Hint discovery never evaluates authored getters or iterators.

### Number display

Computed numbers without an author format show:

- integers whole, without grouping
- other values with up to six significant digits
- powers of ten for non-integers below 10⁻⁶ or at or above 10⁹
- `NaN` and `±Infinity` by name, and missing values blank

Numeric cells are right-aligned with tabular figures, and their titles keep the full value. Editing,
authored text, sorting, search and picks use the original. The rule covers TypeScript, Python, R and
SQL tables and charts' **Show data**. An explicit format given as text stays verbatim.

Authored data cells and value-inspector previews keep every stored digit, including nested entries
and imported constants. Inspector text has no record of its precision. Rounding it could hide a
reference value's published digits.

The rule lives in `@typerionlabs/format/numbers`. Records keep their full-precision text and format
it when drawn. A display change needs no record regeneration.

### Output tables

Blank or whitespace-only headers get distinct numbered labels in sort and filter controls, chosen to
avoid authored names. Column names, query keys and saved data stay unchanged.

A column's options filter, freeze or hide it. Frozen columns move to the start and stay visible
while the table scrolls. **Show all** restores hidden columns, including their frozen placement. The
last visible column cannot be hidden.

Selecting the first row or using **Clear** keeps the table's height. At phone widths, value columns
share their start padding with the selection column, while each header control keeps its touch area.

### Python tables

Import `table` from `typerion.view` to show a list of dictionaries, or a pandas or Polars data
frame:

```python
from typerion.view import table

picked = table([{"name": "Mars"}, {"name": "Venus"}], select="many", key="name")
```

- `select="many"` returns the selected dictionaries in a list, or a frame of the same kind. It is
  empty before a pick.
- `select="one"` returns one dictionary or a one-row frame, or `None`.
- With neither `select` nor `key`, the call shows the table and returns `None`.

Selected rows follow table order, not click order. `key` names a column with unique, non-missing
values. Without a key, each row is known by all its displayed values. Missing or duplicate keys
refuse.

Reader changes rerun the native body, including selections that match a search or column filters.
Show each table or chart in its own cell. Python completion, hover and signature help use the
built-in API's real declarations.

### R tables

`typerion::table(data, select = "many", key = "name")` shows an R data frame.

- `select = "many"` returns a data frame in table order, empty at first.
- `select = "one"` returns a one-row frame or `NULL`.
- Without `select` or `key`, the call shows the table and returns invisible `NULL`.

Selections subset the original frame, preserving factors, dates and R-only columns. Columns holding
unsupported values or matrices stay in R instead of flattening into display cells. A frame without
readable columns still keeps its row count. Keys follow the same rules as Python. Reader picks and
filter matches rerun the cell. Show each table in its own cell.

R cells highlight namespaces, calls and function definitions, and leave the single quote in `#'`
unpaired. The editor completes `typerion::table` parameters and selection values (`NULL`, `"one"`,
`"many"`), with hover and argument hints, without running R. Key-column names are typed by hand.

## Shared pick values

The runtime preserves chart-pick values across TypeScript, Python and R, including open range ends,
category values, point rows and millisecond dates. Python and R filters accept scalars and vectors.
An object that only resembles a pick stays an ordinary value.

SQL binds an axis range to `BETWEEN`, a category list to `IN`, a point's x value to a scalar
parameter, and a points pick to rows. Private comparison indexes leave the original category list
unchanged.

Time picks use whole UTC milliseconds within years 1 to 9999. Unsupported dates fail before native
conversion.

A SQL cell whose inputs include a chart pick accepts only `SELECT` statements, even ones that do not
read the pick. Move data-changing statements to their own cell.

R pick identity uses pinned webR 0.6's internal `webr:::obj_address`. Before changing that pin, run
the native address, integrity and garbage-collection cases in
`packages/runtime/src/sandbox/r/rLane.test.ts`. They guard the identity contract and check that live
picks survive while discarded picks are released.
