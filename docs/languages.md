# Languages and packages

Contributor reference for the behavior of the current implementation. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

## Language definitions

`format/languages` owns language identities, fence tags, names, execution kinds, runtime message names
and lock ecosystems. `CellLanguage` comes from this table. The file reader, writer, add-cell menu and
language badges derive their lists from it. Runtime message names remain separate from file identities:
Python is `py` in the notebook model and `python` in runtime messages and recordings.

`LANGUAGE_SYNTAX` in `format/cells` is a complete capability table for import lines, shared names,
starter imports and cell-reference edits. An unsupported capability is explicitly `undefined`.
Fence attributes remain in the complete `READ_ATTRIBUTES_BY_LANGUAGE` table. Editors and compilers
use these contracts rather than spelling each language's import and export rules again.

`typerion/no-language-comparison` rejects literal string equality on `.language`, including optional
and computed access. Language tables and language-owned folders are exempt. Use cell-kind
predicates for text, data, compiled, query and worker roles. Genuine variant dispatch uses an
exhaustive switch with a `never` check.

The runtime's cross-language value check exercises all twenty directed pairs of TypeScript,
Python, R, SQL and Lua, including rows, numbers, booleans, Unicode and missing values. Each consumer
computes in its own language before the result is checked.

## Adding a language

Work through the packages in dependency order. Each site below says what fails when it is skipped:

- **Build:** `bun run check` fails until the site is filled.
- **Test:** a named suite fails.
- **Silent:** nothing fails. The new language just misses the behavior. Check these by hand.

1. **Identity, in `packages/format`.**
   - `src/languages.ts`: add the row to `LANGUAGES` (kind and runtime name) and to `LANGUAGE_NAMES`.
     Adding the key widens `CellLanguage`, which turns on every **Build** site below.
   - `src/fileLanguages.ts`: `FILE_LANGUAGES` fence tags and lock ecosystem. **Build.**
   - `src/attributes.ts`: `READ_ATTRIBUTES_BY_LANGUAGE`. **Build.**
   - `src/types/notebook.ts`: the `Cell` row (**Build**). A plain script cell also joins the
     `ScriptCell` union. **Silent.**
   - `src/schemas/notebook.ts`: the `language` picklist of `cellSchema`. **Silent** at build time,
     then `invalid-notebook` on every write.
   - `src/codeCells.ts` and `src/writeNotebookFile.ts`: the fence read and write switches. **Build.**
     Add the tag to the "not a cell language" message in `codeCells.ts`. **Silent.**
   - A new lock ecosystem: `LockEcosystem` in `src/types/notebook.ts`, then `ECOSYSTEM_LABELS` and
     `ECOSYSTEM_EXAMPLES` in `src/closingBlocks.ts` (**Build**).
2. **Syntax, in `packages/format/src/cells`.**
   - A `{language}Cells.ts` module with the import, export and rename readers and writers.
   - `importLine.ts`: the `LANGUAGE_SYNTAX` row, `undefined` for each capability the language lacks.
     **Build.** `listCellImports` is optional, so leaving it `undefined` also drops the shared
     read-from-below rule. **Silent.**
   - `nativeNotebookImports.ts`: the `'python' | 'r' | 'lua'` parameter unions (**Silent**), then its
     two switches (**Build**).
3. **Checking, in `packages/compiler`.**
   - `src/checkingLanguages.ts`: the `CHECKING_LANGUAGES` row, with every feature and `undefined` for
     each absent capability. **Build.** A new checker adds its id to `checker` and its backend to
     `QuestionBackend`, which turns on the backend switches in `checkingLanguages.ts` and
     `checkerService.ts` (**Build**).
   - A native checker needs its own folder, as `src/luaChecker/` does, and its vendored Wasm under
     `src/vendor/`. Parse every answer with valibot where it enters TypeScript.
   - `src/compileTools.ts`, `src/buildNotebook.ts`, `src/notebookImportBuild.ts`,
     `src/checkerService.ts`, `src/notebookProgram.ts` and `src/notebookExportCatalog.ts` thread each
     native checker by name and compare `CHECKING_LANGUAGES[…].checker === 'lua'`. **Silent:** the
     language-comparison lint does not see these.
   - `src/runProblems.ts`: the `CHECKER_CODES` row, with the checker's code prefix and syntax-error
     code, or `undefined` when it gives no advisory type findings. It decides which findings stop a run
     or refuse a publish. **Build.**
   - `src/nativeFiles.ts`: `NATIVE_FILES`, so the check CLI ships the checker's Wasm and licences.
     **Silent** unless `nativeFiles.test.ts` lists it too.
   - `src/renameCollisions.ts`, `src/shareHints.ts`, `src/unfollowedReaders.ts` and
     `src/dependencyUsage.ts`: exhaustive switches. **Build.** The ecosystem list in
     `dependencyUsage.ts` is **Silent.**
   - The unions in `src/sqlCells.ts`, `src/sqlCompletionCatalog.ts` and `src/notebookProgram.ts`, and
     `KIND_NAMES` in `src/sqlSymbols.ts`. **Silent.**
4. **Running, in `packages/runtime`.**
   - `src/sandbox/{language}/`: the worker, its runner script and the value codec in both directions.
     Each runner binds a control to its export name itself. **Silent:** compare `runCell.py`,
     `runCell.R` and `runCell.lua`.
   - `src/sandbox/runtime.ts`: the `LANE_LANGUAGES` row, including the parser its cells need
     (`loadSyntax`), the check on values it reads (`checkInputs`) and whether its engine may start
     early (`preload`). **Build.**
   - `src/lib/capturedGraph.ts`: the `CAPTURED_LANGUAGES` row. **Build.**
     `src/schemas/capturedGraph.ts`: the runtime-language picklist and `checkIsNativeCell`. **Silent.**
   - `src/schemas/messages.ts`: the cell's schema in `runCellSchema` and its member of `LaneCell`.
     The lane row reads its cell type from `LaneCell`, so a missing member fails there. **Build.**
     Its `PACKAGE_ECOSYSTEMS`, the `preload-engine` picklist and the `engine-download` names are
     **Silent**, as are the names `src/sandbox/engineLoading.ts` repeats and the preload union in
     `src/createRuntimeHost.ts`. In the editor, `preloader` in `src/readerLanguages.ts` repeats it.
   - `vite.config.ts`: add the language's folder to `FIREFOX_SUITES`. **Silent:** its suites skip
     Firefox. `globalSetup.ts`: `computeNativeFixtureRunCell`. **Silent.**
5. **Editing, in `packages/editor`.**
   - `src/editingLanguages.ts`: the `EDITING_LANGUAGES` row: grammar, completion, starter, prompt,
     documentation and highlighting. **Build.** `src/readerLanguages.ts`: `READING_LANGUAGES` and
     `READING_RUNTIME_LANGUAGES`, including whether read mode offers Stop. **Build.** Edit mode
     offers Stop to every worker language. `src/CellGap.tsx`: `ADD_CELL_NAMES`. **Build.**
   - A new grammar joins the unions in `src/editingLanguages.ts`, `src/types/language.ts`,
     `src/cellEditorView.ts` and `src/languageDocs.ts` (**Silent**), which turns on their switches
     (**Build**). `src/languageFeatures.ts` lists the native source modes in two `if` chains.
     **Silent.**
   - Frame completion: the `frameCompletion` union in `packages/compiler/src/checkingLanguages.ts`
     (**Silent**), which turns on the switches in `src/frameCompletion.ts` (**Build**).
   - `src/notebookLanguage.ts` (`readFrameColumns`) and `src/NotebookView.tsx` (its Lua frame-column
     fallback). **Silent.**
   - `src/cellProblems.ts`: `TYPE_CHECKER_CODES` and `SYNTAX_ERROR_CODES`. **Silent:** a new checker's
     findings read as the compiler's own.
   - `src/enginePrestart.ts` and `src/NotebookArticle.tsx`: what a cell reads, and the preload call.
     The switch is **Build.** The preload call is **Silent.**
   - Package management: `SOURCE_LABELS` and `SECTIONS` in `src/DependenciesPanel.tsx`, and the
     ecosystem branches in `src/AddPackageForm.tsx` and `src/VersionChooser.tsx`. **Silent.**
6. **Pictures, in `packages/run`.** `src/record/pictureEligibility.ts`: the `PICTURE_LANGUAGES` row,
   with the language's own allowlist. **Build.**
7. **Packages.** A resolver of its own, as `packages/lua` and `packages/python` are, named by
   `packageResolver` in `CHECKING_LANGUAGES`.
8. **Guide and examples, in `packages/library`.** A topic in `src/guide/guide.ts` with its
   `src/guide/{language}.md`, and two example notebooks in `src/notebooks/`, listed in
   `src/notebookCatalog.ts`, `src/catalogAddresses.ts` and `src/builds.ts`. **Silent.**
9. **Tooling and copy.**
   - `tools/config/src/languageLint.ts`: add the language's folders to `OWN_LANGUAGE_FOLDER`.
     **Build:** without them, the lint flags the comparisons in its own folders.
   - `apps/local/src/lib/siteDescription.ts`: the languages the site names. **Silent.**
10. **Prove it.** Pass `bun run check`, the value-pair matrix in
    `packages/runtime/src/languageValues.test.ts`, which grows with `CELL_LANGUAGES` (**Test**), the
    library's example runs and the first-load suite.

## SQL references

The compiler treats `$$...$$` and `$tag$...$tag$` as literals, not cell references.
Closing tags are case-sensitive.

The SQL pass marks extension commands, Parquet scans and literal URL reads in the authored source.
The checker, check CLI and runtime use the same URL advice. A URL assembled during execution gets
that advice when the loader refuses it. Unregistered local paths keep DuckDB's existing message.
Registered notebook files such as `data/stars.csv` and `data/stars.json` remain readable.
DuckDB's pre-run binding check and runtime errors identify unavailable extensions from DuckDB's own
catalog message, preserving the author's function spelling. An unknown function with no named extension
keeps DuckDB's message.

Other SQL failures keep DuckDB's message with one error-name prefix. The runner removes JavaScript
stack frames because they locate the generated wrapper, not the authored query. SQL line mapping
remains separate from this message cleanup.

Parquet can be read in Python with pandas and Pyodide's pyarrow, including a file chosen with `ui.file`
or a CORS-enabled URL. SQL can query the exported DataFrame. Python's `pyfetch` and TypeScript's `fetch`
can read CORS-enabled URLs and export rows for SQL. The cell sandbox adds no origin allowlist or
content-type restriction. Browser CORS and mixed-content rules still apply.

## Python shared types

The compiler uses ty to infer the data types of names in a Python cell's `__all__`, before execution.
TypeScript cells check against those types. Python-cell imports, source edits and removed cells update
the inferred declarations.

Named cell-value re-exports keep the defining cell's private `TypedDict` fields, including aliases.
Python functions and classes remain available to Python, not TypeScript data imports.

Python `int` and `float` annotations check as TypeScript `number`, including fields nested in shared
records, though at run time an `int` holding `True` arrives as `true` and one past 2^53 as a `bigint`.
Exact runtime floats and integer literals retain their native numeric types. A `choice` or
`multiselect` assigned once, with no hint, from options spelled out as plain strings, reads as the union
of those options, such as `"Transit" | "Radial Velocity"`. Concrete lists,
tuples and dictionaries retain supported member types only when ty confirms their built-in or
standard-library identity. Unsupported types, authored classes and abstract collection interfaces stay
`unknown`.

ty's Wasm loads inside the checker worker only for notebooks with Python cells. Checking never
executes authored cells or wheel code. Inference includes standard-library types and checked wheel
sources.

When Pint is installed without its own root stub, the checker supplies a narrow `UnitRegistry` stub.
It avoids the recursive facet inference that exhausts WebKit's stack. Registry attributes remain unit
types, scalar arithmetic produces a typed quantity, and conversion keeps a typed magnitude.
Other root exports still refer to Pint's installed sources. This changes checker files only, not the
runtime package, notebook source, package lock or checker stack limit.

The exact source pin and the reproducible-refresh follow-up are recorded in
[`packages/compiler/src/vendor/ty/SOURCE`](../packages/compiler/src/vendor/ty/SOURCE).

## Lua

Lua cells run Lua 5.4 and return a table of exports.
Read cells with `require("cell.name")`, displays with `require("typerion.view")`, controls with
`require("typerion.input")`, and exceptional value helpers with `require("typerion.value")`.
The wasmoon 1.16.0 runtime and EmmyLua 0.25.1 checker load only for notebooks with Lua cells.
The `luaparse` syntax parser also waits for a Lua cell, including in Edit. Lua AST scans are
asynchronous; pure source writers and Python/R imported-name readers remain synchronous.
Complete import scans before admitting a captured graph or starting a tracked native body.
Recheck run ownership after awaiting failure diagnostics. Editor add and rename compare their
source snapshots after scanning and discard stale or canceled changes.
Native dotted-path conversion lives in `format/native-notebook-specifier`, separate from the
reader's small `format/node-specifier` address validator. Keep native import helpers out of the
reader's first load.
Ordinary rows, numbers, strings and tables need no value helper.
An array of records with the same keys is a table without a helper.
Lua strings share as `string`, and general `number` and `integer` types share as `number`, like Python's
`str`, `float` and `int`. Known unsafe integer literals share as `bigint` in both languages.
At run time, integers outside JavaScript's safe range arrive as exact `bigint`, not rounded numbers.
Python distinguishes `str` from `bytes`, declared as `string` and `Uint8Array`. Lua's `value.bytes`
also declares `Uint8Array`. An invalid-UTF-8 Lua string automatically arrives as bytes despite its
`string` declaration, since Lua has no separate native bytes type.
Dates and column schemas received from another language survive a return without a helper.

| Value                 | Crossing rule                                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Empty table           | `{}` is a record; `setmetatable({}, {__jsontype = "array"})` marks an empty array without a value helper.                                                                                         |
| Missing record fields | Incoming missing values read as plain `nil`; a nil record field leaves as an absent key, whose TypeScript lookup is `undefined` like any absent optional property.                                |
| Missing table cells   | A row lacking a declared column retains a missing cell on export: `null`, `None`, `NA` or `NULL` in the receiving language.                                                                       |
| Missing array slots   | Only array slots use `require("typerion.value").null`; the codec restores missing values without shifting or losing slots.                                                                        |
| Integers              | Native signed 64-bit integers become JavaScript numbers when safe and `bigint` otherwise; wider input integers fail with a decimal-text remedy.                                                   |
| Floats                | Binary64 preserves `-0`, NaN and infinities; unsafe integral JavaScript numbers remain floats rather than being cast to Lua integers.                                                             |
| Array holes           | Internal `nil` slots become null; marked `table.pack` arrays retain trailing slots through `n`.                                                                                                   |
| Text and binary       | Valid UTF-8 strings stay text, including NUL and non-BMP text; other Lua strings become bytes. Use `value.bytes` only to keep valid-UTF-8 bytes binary. Unpaired UTF-16 surrogates fail.          |
| Dates                 | Imported calendar dates and timestamps retain their identity. Only constructing a timestamp needs `value.date(epochMilliseconds)` because Lua has no native date type. Invalid dates become null. |
| Schema-tagged rows    | Ordinary arrays of records need no helper. `value.rows` declares otherwise unavailable column schema, such as an empty table or a column missing from every row.                                  |
| Other collections     | Numeric typed arrays project to arrays, sets to arrays, and maps to text-keyed records; constructor identity is not preserved and colliding projected keys fail.                                  |
| Owned files           | Uploaded files expose `name`, `size`, `type` and a worker-local `path` for `io.open`; returning the value restores the owned File, not a record that resembles one.                               |
| Unsupported values    | Functions stay Lua-only; custom objects, cycles, symbol/non-enumerable record keys, extra array properties and mixed array/record keys fail with the value path and a plain-data remedy.          |

Shared types come from ordinary code and LuaCATS annotations, with `unknown` for unrepresentable types,
not a `shares` attribute.
Diagnostics, hover, completion, definitions, references and rename use the native analyzer across cells.
Statically resolved quoted and computed keys participate in rename; unsafe dynamic keys and collisions
refuse the whole edit.
Completion details are already present, and signature help is explicitly absent from the capability table.
The pinned source, licenses and reproducible checker recipe are recorded in
[`packages/compiler/src/vendor/emmylua/SOURCE`](../packages/compiler/src/vendor/emmylua/SOURCE).

## R shared types

An R cell's successful run infers the types of its `#' @export` values. TypeScript and Python readers
check against those types, including data-frame columns, empty and all-null columns, and factor levels.
The editor saves these declarations in the R fence's `shares` attribute, so reopening the draft keeps
the same types. Before the first run, readers have no inferred R types. A result from an older source
or runtime never replaces the current draft's declarations.

## Package pins

Package versions live in the notebook file's `.lock` fence. **Dependencies** keeps each language open,
with its registry beside the heading and **Add** on the right. Packages used by cells stay visible.
Other resolved packages expand under one counted disclosure per language. The panel keeps known rows
in place while a changed version resolves. It shares the editor's side-panel space with host panels,
and closes with Escape.

Unused authored pins offer **Remove**. The opener counts unused pins and failed packages.
Included, resolved and imported-notebook packages are read-only. CRAN and included Python versions
are fixed by the runtime.

An authored npm, PyPI or LuaRocks version is a native select. Its version list loads only after a 200 ms mouse
hover or a press, never on panel open or keyboard focus. Hover loading is silent. Pressing before the
list is ready swaps the chevron for a spinner without moving the value. A polite announcement says
when the next press can open the list. TanStack Query caches the sorted stable-version strings per
registry and package, with infinite stale time and its default five-minute inactive retention.

Choosing a version checks and applies it without a separate confirmation. The old pin and rows stay
visible until that check finishes. An edit made during the check prevents it from applying.
Listing errors replace the row's description and offer **Retry** without adding a row.

Hover an npm or PyPI import to see its authored pin and **Change version…**.
On a phone, double-tap the import name. Keyboard users can place the cursor there and press
`Mod-k Mod-i`. The action focuses that package's version select without fetching its list.

Use **Add** under TypeScript, Python, R or Lua to find a package and choose **Pin &lt;name&gt;** before any
cell imports it. Find and Cancel never edit the lock. Existing pins must use the version chooser.
Python names use their normalized distribution identity, and bundled packages cannot be added as PyPI
pins. R offers the one version in webR's catalog, read in a worker without starting R.

`BuildResult.dependencies` optionally describes package importers, included Python packages and imported
notebooks. `pythonUsers` names parents from verified wheel requirements and the SDK dependency graph,
restricted to packages selected in the checked environment. R parents come from runtime install metadata.
Long parent lists show three names and a remaining count, with every name in the accessible description
and native tooltip. Direct npm and Python imports include `at`, with their checked cell source and span,
so stale locations never describe edited text. `BuildResult.unimportedPins` carries unused pins by
ecosystem and normalized package name.
A missing ecosystem means its check could not establish ownership. Unused pins stay in the lock until
the author removes them.

## Python packages

Pin distribution names and exact versions explicitly in a notebook's `.lock` fence:

````md
```toml {.lock}
[pypi]
python-slugify = "8.0.4"
```
````

Imports never guess distribution names. `from slugify import slugify` is admitted only when the
hash-checked wheel actually provides `slugify`. An unmatched import names the missing provider.
PyPI artifacts must be platform-independent `none-any` wheels. Compiled packages supplied by
Pyodide keep its own immutable catalog and hashes.

Failed interpreter-file downloads carry `PythonPackageError` code `network`, including interrupted
response bodies, so callers can retry them without treating them as unavailable packages.

`packages/python/src/distribution.test.ts` runs offline by default. Set `TYPERION_CHECK_CDN=1`
to enable `the pinned CDN, live` during the overnight sweep. That group verifies the five Pyodide
core files and catalog against their pins. It covers **Pyodide only**, not R, charts or npm assets.
A skipped live group is not CDN coverage.

For a new or changed pin, the browser checker lazily starts pinned Pyodide and micropip in its worker.
Micropip resolves the entire dependency closure once. The saved `[resolved.pypi]` table contains every
direct and transitive version and SHA-256. Each direct distribution has `root = true` and the same
`closure_sha256` checksum of the whole closure's metadata. Transitive entries omit the checksum.
A changed root set gets a fresh closure. Removed dependencies are replaced, not retained. Checking
an existing complete lock needs no interpreter. The check CLI verifies those locks but never resolves
or bundles Pyodide.

The closure checksum detects partial or manually edited metadata without starting Pyodide. It does not
authenticate the lock or prove that its dependencies are semantically valid. The runtime remains
authoritative for dependency validity.

The runtime verifies wheel bytes before installation, installs only the admitted closure without
dependency resolution, and refuses unlocked or conflicting requirements. Changing the wheel set
retires Python's installed-package state and retained objects before the replacement notebook runs.

Compiler source admission is limited to 8,000,000 expanded bytes per file, 32,000,000 per wheel,
5,000 archive entries per wheel and 64,000,000 expanded source bytes per acquisition. Entries are
checked before inflation. These source limits are not a browser or process memory cap.

`@typerionlabs/python` owns the shared pinned loader, native resolver and wheel contract for the
compiler and runtime.

## Lua packages

Choose **Add** under Lua in **Dependencies**, then import a provided module with ordinary
`require("lunajson")`. The checker admits only modules supplied by a pinned rock. Checking uses
the verified Lua sources without executing package code.

`@typerionlabs/lua` resolves pure-Lua source rocks from LuaRocks' official
`rocks-moonscript-org/moonrocks-mirror`, through jsDelivr and then raw GitHub on download failure.
Changed roots resolve a complete compatible Lua 5.4 dependency set. An unchanged complete lock
verifies the saved archives, installed files and module providers without reading the manifest.
Every installed Lua file has a SHA-256, in addition to the source-rock archive hash.
Imported published notebooks verify their saved closure and never resolve replacement versions.

The browser supports static rockspec metadata and builtin Lua installation, including `?/init.lua`
modules. Native code, Teal, executable metadata, external/build dependencies, platform-specific
installers, patches, non-Lua installed files and unsupported archive entries fail when pinned,
naming the unsupported requirement. A pure-Lua package with a custom build recipe can therefore
still be unavailable.

Each notebook owns its pinned module environment. `require` caches within that environment,
while retained Lua closures keep their original modules across repins. Removing a provider does
not expose its old module to a new cell. The runtime verifies the dependency versions before
loading any package code.

## Engine preloading

`RuntimeHost.preloadEngine('python' | 'lua')` prepares the current admitted manifest's interpreter and
standard library without installing author packages, running cells or releasing held roots. A Lua
request is ignored unless the manifest contains a Lua cell, directly or in a captured notebook.
Requests queue behind host readiness and retire with their manifest or host.

Python package adoption can reuse an interpreter that has never posted a body and has no queued body.
Used interpreters still reset when the admitted wheel environment changes.

Library articles and Preview preload Python and Lua after page load and idle, once a cell that needs
the engine is within three screen heights. The margin follows viewport resizing. Only a reported `4g`
connection without data saving permits this speculative download. Slow or unknown connections wait
until reached output needs the engine, and R never preloads. A reader with no record runs every cell
live, in reading order, rather than showing a recorded first render. Draft editors run the whole notebook on opening,
regardless of connection speed.

## R exports

R preserves authored export names such as `__proto__`, whether the value can be shared between
languages or is available only in R.

R numeric `NaN` remains `NaN` in TypeScript, Python and SQL, including vectors and table columns.
R `NA` remains missing (`null` in TypeScript, `None` in Python and `NULL` in SQL).

Worker messages retain calendar identity and repeated Date references, including nested SQL dates.
Their private metadata records occurrence positions because WebKit's native clone duplicates Date
references. Equal timestamps alone never turn an instant into a calendar day.

R matrices cross as arrays of row arrays, including one-row and one-column matrices. Higher-rank
arrays nest in dimension order within the existing depth limit. Dimension names are omitted.
A length-one atomic vector remains a scalar. SQL keeps its existing refusal of nested-list
parameters rather than flattening a matrix.

## Table column names

Exported pandas and R data frames and SQL results need distinct column names. Repeated names fail the
producing cell instead of dropping or renaming a column. SQL compares ASCII letters without regard to
case, matching DuckDB. Polars already refuses repeated names when constructing a frame.

When a pandas frame is shown with `table()`, previewed or crosses to another language, each named
or non-default index level becomes a leading column. Only an unnamed default `RangeIndex` is omitted.
Names follow `reset_index`. A named level keeps its name. An unnamed single index uses `index`, or
`level_0` if `index` is already a column. Unnamed MultiIndex levels use `level_0`, `level_1`, and so
on. MultiIndex column names join their non-empty levels with `_`, so `('x', 'mean')` becomes
`x_mean`. Empty frames retain these label columns. `_table_rows` in `runCell.py` applies this for
every display and language.
R row names other than the default `1..n` become a leading `rowname` column, matching
`tibble::rownames_to_column`, in `table()` and in shared data. A collision with another label or
data column gets the same refusal as repeated column names.

Native Python and R readers keep their original frames and labels. A pandas Series still crosses as its values, without an index column. R's saved
shared declarations describe the added label columns and nested matrix shape in both the check CLI
and editor. Python frames remain `unknown` to TypeScript's source-only checker.

## SQL queries

SQL cells and `query()` from `typerion:sql` use DuckDB, loaded when a query first runs. A run that holds a SQL
cell starts loading it at once, at a lower network priority, so its download overlaps the cells above. Results are ordinary
JavaScript arrays with private column types. Table display pages those arrays in memory.

SQL `BLOB`, Python bytes and R raw vectors share bytes, not escaped text: `Uint8Array` in TypeScript,
`bytes` in Python and a raw vector in R. SQL lists and structs retain nested binary values too.
Result columns declare `bytes`, so TypeScript consumers can use byte operations after checking for
missing values. Binary table columns become R list-columns, retaining empty bytes separately from
missing values.

Queries bind earlier cells and controls as data. A script's first `SELECT` reads the state after its
remaining setup statements. Use table aliases if DuckDB reports ambiguous references.

Stop cancels an active query from a SQL or TypeScript cell. Other cells keep their queue order.
SQL numbers become JavaScript numbers and may round wide integers. Cast to `VARCHAR` to retain digits.

The Worker uses pinned, verified engine and JSON-extension bytes. Author-selected file URLs and
unapproved extension `LOAD`s cannot make network requests through its loader.

SQL completion uses earlier data-cell columns, stored SQL columns and compiler-known Python scalar
parameters. It also offers SQL keywords and common functions with documentation. Other code exports
are labeled as names with an unknown kind, not guessed to be tables or parameters. These requests
do not execute cells or parse export previews.

Column suggestions show the original header and insert it bare where SQL reads it as written. A name
with other characters, or a reserved word such as `order`, goes in as a SQL-quoted identifier, doubling
embedded double quotes. Accepting a suggestion replaces quotes already around the typed name, and keeps
them.

Before a query runs, DuckDB checks it against empty tables of the columns each table declares, so an
unknown column shows on its name as you type. Only a single `SELECT` whose every table is a data cell,
or a SQL cell with stored columns, is bound against stand-ins. Other relations wait for their run,
apart from the source-only capability diagnostics above. Binding never reads a file or URL.
DuckDB loads for a check only once you edit a SQL cell, or focus one on a fast connection that isn't
saving data, never when a notebook only opens or in Preview.
