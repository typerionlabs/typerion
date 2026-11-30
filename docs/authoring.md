# Authoring behavior

Contributor reference for the behavior of the current implementation. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

## Authoring data cells

Data cells (`csv` fences) open as full-width editable grids, without a second output table or exports
pane in edit mode. Read mode still shows the output table. Large grids scroll through virtual rows
instead of paging, and Find searches every row.

Type to replace a value, double-click or press Enter to edit it, and use arrows, Tab and Shift+arrows
to move or select a range. Copy, cut and paste work with spreadsheets. Enter or Tab past the last
stored row offers a new row. Leaving it blank does not change the CSV. Undo and redo restore the CSV
and column settings together.
Row line endings may normalize on read, write or field edits. Column names stay exact.

Rename a column by editing its header. Use its menu to insert or delete columns, choose an automatic
or explicit type, or mark a key or fixed set. Checkbox columns accept checkbox words such as `yes`
and `no`. Find searches the whole table, including rows outside the visible window. Diagnostics
reveal their original CSV field.

F12 on a column or key read in code selects its grid field. Symbol rename refuses a column change
from code and directs you to its grid header.

Use the cell's menu to import a CSV or TSV file to replace the table or append rows by column name.
Export CSV in the same menu downloads the current table. Grid edits use normal checking, autosave
and download. Unknown attributes, classes, read settings and front matter stay intact.
Imports with short or long rows, or duplicate decoded column names, report the problem without
changing the existing table or its undo history.

Open Settings from the gear at the foot of the sidebar to choose Vim key bindings for every code
editor and data grid. The browser remembers the choice and shares changes across tabs. A browser
that blocks storage keeps the choice in this live tab, even when its app provider is replaced.
In Vim, `j` and `k` cross cell boundaries,
`yy` and `p` share the editors' register in grid input order, and `V` selects rows. Language popups take keys before Vim,
and Vim takes them before the app's standard shortcuts.
Native editors stay read-only until Vim's shared register and earlier accepted grid commands are ready.
A Vim row paste refuses rows wider than the table rather than discard fields. Refusal leaves the
source, column settings, undo history and shared register unchanged.
Visual tooltips repeat the control's name or description. Screen readers receive that information from the control once.
Hover opens name tooltips only on devices that hover. Touch keeps keyboard-focus tooltips, without
opening one when hydrated chrome replaces a tapped control in the same place.
Repeated cell and notebook-row menu buttons keep their accessible names without visual tooltips.
`IconButton` uses `tooltip="none"` for this case. Other icon buttons show their name by default.

Use `DisclosureRow` for a full-width disclosure in a text column. Its state box and focus ring bleed
by `row.inline` on both sides, while its label and glyphs keep the prose's alignment.
Keep at least the page's standard gutter around the column. Sidebar rows, bordered cards and table
rows keep their inset geometry and do not use this component.

## Typed number controls

Runtime number controls share the sliders' exact-value editor. Typing keeps its draft until Enter or
blur, then clamps it to the author's bounds. Invalid or empty text restores the current value.
The runtime applies an author's step to the committed value. Text fields keep Vim command keys literal.
Optional numeric filters continue to use `NumberField`, where clearing a field means an open bound.

## React cells

Import `mount` and `useSignal` from `typerion:react` in a cell with a container view shell, such as
`<div data-view></div>`. Pin `react` and `react-dom` to matching versions in the notebook's lock.
The runtime loads the same pinned modules as authored React imports and JSX, not its own React copy.
`useSignal` updates the component without subscribing the cell body. Repeated `mount` calls reuse the
run's root, and retiring the run unmounts it. Retained `mount` and `useSignal` functions reject use
after retirement.

Pass the build's `moduleUrlByPackage` to `RuntimeHost.run`. The runtime fixture
`packages/runtime/fixtures/react-view.typerion.md` demonstrates slider subscriptions, React-local
counter state, repeated mounting and retirement.

## Live text

`typerion:text` exports `display(...values)`. Pass signals directly: their text updates without
rerunning the cell body. The host receives ordered `cell-text` values for the current run generation.
Numbers use the reader's locale and the shared `@typerionlabs/format/numbers` policy.

The canonical Markdown text parser keeps fence-looking lines inside a live JavaScript string or
template in that expression. Fenced and indented code outside live expressions stays literal.

One update accepts at most 1,000 values and 1,000,000 aggregate UTF-16 code units. Exact boundaries
pass. Count refusal happens before signal reads, and an oversized prefix stops before the next
value is formatted. A refusal fails its originating cell even if authored code catches the error.
Retirement stops its subscriptions and makes retained `display` functions reject further use.

Markdown cells show prose with live expressions such as `${cell.code.count}`. Edit opens the source
and its preview. Clicking non-link prose or the text cell's surrounding padding also opens its source.
Done returns to prose. Editing keeps values matched by expression and occurrence until the next run
supplies replacements.
Text cells with live expressions keep their run status. Plain prose and literal code
examples have no executable module, so their headers omit idle and completed run labels. Errors,
active runs and waits remain visible, including after an expression is removed.
On narrow screens, long words wrap, deep quotes stop indenting after three levels, and wide formulas
scroll within their paragraph or list item.

Use `$…$` or `$$…$$` for formulas, `[^note]` with a `[^note]: …` definition for static notes, and
`[@source]` for citations. Edit the notebook's BibTeX in Sources after its cells. Activate a citation
while authoring to focus Sources and select its exact BibTeX entry. The editor announces the source key.
In reading mode, only cited BibTeX entries form the Sources list. A footnote that mentions a publication
needs a `[@source]` citation to include it there. A note directly below its citing text has no return
arrow. Notes listed separately keep returns to distant references, and Sources keeps its citation
returns. Return links and note-reference fragments land below the page bar.
Note ownership and citation numbering follow the notebook's cell order. Live strings remain text,
not Markdown, HTML, TeX or diagram instructions.

### Markdown rendering

`TextProse` takes a raw Markdown `source`. It contains `ProseSurface`, the same rendering component
that `ArticleProse` and `TextNotes` contain. Edit's split preview uses `TextProse`. Resting text cells,
Preview, library articles and published notebooks use `ArticleProse`, through `CellView` or `ReadCell`.
They share the same heading scale, list markers, code, tables and spacing. The notebook title remains
larger than a cell's level-one heading, including on phones. First and last block margins stay inside
the cell's padding.

`renderTextTemplate` prepares trusted markup at the source boundary. `prepareArticleText` prepares
local articles and `prepareNotebookReader` supplies published readers with serializable templates.
Prepared readers fill live values without importing Markdown, KaTeX or highlighting engines.

The parser is `markdown-it`'s default preset with `html: false`, `linkify: true` and
`typographer: true`, with no plugins. It supports headings 1–6, paragraphs, emphasis, strikethrough,
inline and block code, links and reference links, autolinks, nested ordered and unordered lists,
blockquotes, horizontal rules, tables, images, escapes, and hard and soft breaks. A small core rule
renders task-list markers as disabled, labelled checkboxes. The visible box uses `ui`'s checkbox tokens
and `Icon`, prepared as markup with no reader script. Its checked state comes only from the source.
Nested and mixed lists keep plain items' markers. Formulas scroll without clipping task boxes.
Notes, citations, formulas, live values and Mermaid and Graphviz diagrams are Typerion's own extensions.
Cell links use ordinary Markdown links.

Code examples in TypeScript, JavaScript, Python, R, SQL, Markdown, CSV, HTML and CSS use the reader's
existing Shiki highlighter during preparation. Unknown fence languages and indented code stay plain.
Wide tables and code scroll inside their own box. Diagram images reserve their known SVG dimensions
before decoding. Remote Markdown images have no authored dimensions, so their intrinsic size becomes
known when the browser loads them.

#### Deliberate differences from GitHub Markdown

| Construct                                                 | Typerion behavior                                                                                                                                                                                 | Reason                                                                                              |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Raw HTML, including `<details>`, `<br>` and `<img width>` | Escaped text, not elements. Typography also applies to that text.                                                                                                                                 | Authored HTML must not execute or change the surrounding page. Use Markdown images and hard breaks. |
| Quotes, dashes, ellipses and `(c)`                        | Typographic punctuation, including curly quotes.                                                                                                                                                  | The existing `typographer` option gives prose its reading typography. Code stays literal.           |
| Bare URLs and email addresses                             | Linkified by `markdown-it`, not GitHub's exact extended-autolink grammar.                                                                                                                         | The shared `linkify` policy applies consistently on every prose surface.                            |
| Task lists                                                | Disabled native checkboxes, named by the item's inline text. No bullet on task items.                                                                                                             | A reader cannot change notebook source. Links in task text remain links.                            |
| Unsafe URLs                                               | Active schemes and non-raster data images are rejected.                                                                                                                                           | Prose links and images must not become an execution channel.                                        |
| Footnotes                                                 | Notebook-wide numbering, with adjacent notes below their owning text. Values inside static definitions remain literal.                                                                            | Notes share notebook order and stay readable without running a cell.                                |
| Heading anchors                                           | Lowercase Unicode letters, marks and numbers, underscores and hyphens survive, whitespace becomes hyphens, other punctuation and symbols disappear. Repeats use `-1`, `-2` across all text cells. | One notebook is one document in Edit, Preview, articles and published readers.                      |

Use `[see below](#results)` for `## Results`. Inline emphasis and links contribute their text, code
contributes its literal text, and images contribute their alt text. Ids derive from authored text,
never changing live values. Formula headings use their TeX source, with live expressions rather than
their results. Notes' headings participate after their cell's body headings.
Unlike GitHub, empty or symbol-only headings use `heading`. Structural namespaces (`cell-`,
`source-N`, `note-N`, their prefixed forms, note-reference ids, `cites-`, `typerion-`, `page-`,
`main-content`, `notebooks-sidebar`, `settings` and generated React ids) gain `heading-`, so prose cannot steal navigation or
accessibility targets. Unicode categories,
rather than GitHub's generated character table, keep non-Latin letters and combining marks.
Suffix allocation also reserves literal suffixed headings, so `Results`, `Results-1`, `Results`
become `results`, `results-1`, `results-2`.
Native heading links update the address and focus the heading below sticky chrome without animation.
The prepared heading's `tabindex="-1"` lets the browser own click and keyboard navigation.
Initial fragments wait for fonts and use the existing article layout hold while earlier cells settle.
Stored reader builds receive the same anchors from their trusted prepared HTML on the server, without
changing their version or adding a reader parser or script.
The notebook checker does not validate Markdown link destinations, so missing heading targets add
no new checker finding.

The fixed document is `packages/editor/src/textElements.fixture.ts`. Its renderer assertions live in
`markdownConformance.test.ts`, with layout and accessibility checks in `TextProse.test.tsx`.
`commonmark.test.ts` also runs all examples from the vendored
[CommonMark 0.31.2 JSON](https://spec.commonmark.org/0.31.2/spec.json), with named allowlists for
`html: false`, `typographer` and `linkify`. It compares DOM structure after removing presentation-only
highlighting and code accessibility wrappers. The fixture is test-only and fetches nothing at runtime.
CommonMark examples are copyright John MacFarlane, 2014–16, under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The JSON has only been reformatted.

Authored HTML is escaped, not allowed through a tag whitelist. Live values remain escaped text.
Static and live URLs reject control characters and `javascript:`, `vbscript:`, `file:` and `data:`,
except raster `data:image/gif`, `png`, `jpeg` and `webp` URLs. Markdown links use `Link`'s prose
recipe with native same-tab navigation. Generated diagrams use DOMPurify's SVG, SVG-filter, HTML and
MathML profiles, permit `foreignObject` and `style`, and forbid `script`, links, images and URL
attributes. Their sized SVG stays isolated in an image document. This policy does not permit raw SVG
or HTML in Markdown.

Storybook's `Editor/TextProse` → **Every element** renders one Markdown string with the supported
elements, notes and formulas. Its content and the reader wrappers exercise the same styles.

Reference syntax inside a Markdown link label stays literal, so the authored link keeps its whole label
and destination.

Root-level `mermaid` and `dot` fences draw diagrams. Diagram source is limited to 50,000 UTF-16 code
units. DOT runs off the main thread, refuses SVG above 2,000,000 units, and terminates after a
5-second deadline that includes queued time. These bounds are not a RAM cap.

Live DOT values belong in quoted `label`, `xlabel`, `headlabel` or `taillabel` text, never syntax,
HTML labels or other attributes. Live Mermaid values belong in plain quoted rectangular flowchart
node labels declared on their own lines. Text requiring Mermaid escaping refuses clearly, with DOT
as the alternative. In diagrams with live values, set direction in the `flowchart` or `graph` header,
not a `direction` statement. Static diagrams retain their native syntax.

App builds ship one `THIRD_PARTY_NOTICES.txt` for the whole application, including the dependency
inventory and additional font and embedded-engine terms. Development serves the rendering
supplement. Production adds the dependency inventory. Notices are not stored in notebooks.

## Reader files

Each `file()` call draws a file chooser. In TypeScript, import `file` from `typerion:input`:

```ts
export const notes = file({accept: ['.txt'], label: 'Notes'});
export const contents = notes.isEmpty ? 'Choose notes.' : await notes.get().text();
```

`get()` returns the original browser `File`, or a readonly array with `multiple: true`. It throws
when no file is chosen, so check `isEmpty` first. Sharing an empty file signal with Python or R
does not throw while those cells import other exports.

Python uses `import typerion.input as ui` and `ui.file(accept=['.csv'], label='Data')`.
An empty single choice is `None`. A chosen file is `os.PathLike`, with `name`, `size` and `type`.
Ordinary calls such as `pandas.read_csv(chosen)` read its staged bytes. `multiple=True` returns
an ordered list.

R uses `typerion::file(accept = c(".csv"), label = "Data")`. An empty single choice is `NULL`.
A chosen file is a path usable by ordinary R readers, with `$path`, `$name`, `$size` and `$type`.
`multiple = TRUE` returns an ordered path vector with the corresponding metadata vectors.

Zero-byte files remain real choices. Different files with the same name keep distinct native paths.
Python and R receive bounded sequential chunks, not one whole-file JavaScript `arrayBuffer()`.
Their staged files are read-only and are released when their choice, declaration, importing cell or
worker retires. Native paths belong to that lifetime, not to saved notebooks.

One input accepts at most **100,000,000 bytes (100 MB) in total** and **1,000 files**. A single
100 MB file is allowed. Exceeding either bound refuses the whole selection before reading or staging.
It keeps the previous choice. A file too large on its own is named, with its size and the limit, such
as "rain.csv is 250 MB. A file opened here can be at most 100 MB." Limits apply separately to each
input, not across the notebook.
Chunk size and selection limits are not interpreter or notebook RAM limits.

A chooser created before a body error remains available. A failed or skipped cell with a reachable
empty chooser shows which cell needs a file and reruns when the choice changes. Its original error
remains recorded. Retry runtime restores the latest in-memory choices that the current field can
still accept. Saving and reopening a notebook does not save the reader's file bytes.

This native input port covers files only. Python and R do not acquire the other TypeScript controls.

The capture boundary uses one native snapshot for the run, preserving aliases between exports and
cells. If that clone refuses, the runtime probes each export separately, omits only those that
cannot cross, then captures the rest together. Accessors can run more than once on that refusal path.
Only the final snapshot supplies the imported values.

## Table values

CSV data cells and Python/R workers preserve column types through nested values, including empty and
all-null tables. JavaScript receives ordinary arrays, not table wrappers.

Computed table numbers without an author format show non-integers with up to six significant digits
and integers whole, without grouping. Use powers of ten below 10⁻⁶ and for non-integers at or above
10⁹. Show `NaN` and `±Infinity` by name and missing table values blank.

Numeric table cells are right-aligned with tabular figures. Titles keep the full value. Editing,
authored text, sorting, search and picks keep the original. This applies to TypeScript, Python, R and
SQL tables and charts' **Show data**. An explicit format supplied as text stays verbatim.

Authored data cells and value-inspector previews keep every stored digit, including nested entries
and imported constants. Inspector text has no precision provenance, so rounding it could hide a
reference value's published digits.

The display rule lives in `@typerionlabs/format/numbers`. Records keep their original full-precision
text and use the same formatter when drawn, so presentation-only changes need no record regeneration.

CSV column names such as `__proto__` keep their values without changing a row's prototype.
Spreadsheet clipboard parsing keeps line breaks inside quoted fields and column names intact.

Output tables give blank or whitespace-only headers distinct numbered labels in their sort and filter
controls. The labels avoid collisions with authored names. Column names, query keys and saved data stay
unchanged, and nonblank headers keep their authored labels.

Open a column's options to filter, freeze or hide it. Frozen columns move to the start and stay visible
while the table scrolls. Show all restores hidden columns, including their frozen placement. The last
visible column cannot be hidden.

Selecting the first row or using Clear keeps an output table's height. At phone widths, value columns
share their start padding with the selection column, while each header control keeps its touch area.

Unwritten SQL cells keep their declared column types on empty rows without loading the SQL engine.

If collecting metadata would read an accessor, the whole transferred value travels without private
column hints. Hint discovery does not evaluate authored getters or iterators.

## Python tables

Import `table` from `typerion.view` to show a list of dictionaries, or a pandas or Polars data frame:

```python
from typerion.view import table

picked = table([{"name": "Mars"}, {"name": "Venus"}], select="many", key="name")
```

`select="many"` returns the original selected dictionaries in a list, or a same-kind native frame,
empty before a pick. `select="one"` returns one dictionary or a one-row frame, or `None`.
Selected rows follow table order, not click order. `key` names a unique, nonmissing column value.
Without a key, each row is known by all its displayed values. Missing or duplicate keys refuse.

With neither `select` nor `key`, the call shows the table and returns `None`. Show each table or chart
in its own cell. Reader changes rerun the native body, including selections matching a search or
column filters. Python completion, hover and signature help use the real built-in API declarations.

## R tables

Use `typerion::table(data, select = "many", key = "name")` to show an R data frame.
With `select = "many"`, the result is a native data frame in table order, initially empty.
With `select = "one"`, it is a one-row frame or `NULL`. Without `select` or `key`, the call shows
the table and returns invisible `NULL`.

Selections subset the original frame, preserving factors, dates and R-only columns.
Columns containing unsupported values or matrices stay in R rather than flattening into display
cells. Frames without readable columns still retain their row count. Keys use the same unique,
nonmissing displayed values as Python tables. Reader picks and filter matches rerun the cell.
Show each table in its own cell.

R cells highlight namespaces, calls and function definitions, and leave the single quote in `#'`
unpaired. The editor completes `typerion::table` parameters and selection values (`NULL`, `"one"`,
`"many"`), with helper hover and argument hints, without running R. Enter key-column names explicitly.

## Shared pick values

The runtime preserves registered chart-pick values across TypeScript, Python and R, including open
range ends, category values, point rows and millisecond dates. Python and R filters accept scalars and
vectors. Objects that merely resemble picks remain ordinary authored values.

SQL binds axis ranges to `BETWEEN`, category lists to `IN`, a point's x value to a scalar parameter,
and a points pick to rows. Private comparison indexes leave the original category list unchanged.

Time picks use whole UTC milliseconds within years 1–9999. Unsupported dates fail before native conversion.
SQL cells whose inputs include a chart pick accept only `SELECT` statements. Move any data-changing
statement to its own cell. This includes statements that do not read the pick when the same script
depends on one.

R pick identity uses pinned webR 0.6's internal `webr:::obj_address` helper. Before changing that pin,
run the native address, integrity and garbage-collection cases in
`packages/runtime/src/sandbox/r/rLane.test.ts`. They guard the dependency's identity contract and
ensure live picks survive while discarded picks are released.
