# Languages and packages

Contributor reference for how languages work today. For notebook-writing instructions, start with
the [author guide](../packages/library/src/guide/start.md).

A notebook mixes code cells in TypeScript, Python, R, SQL and Lua. Each language runs in the
browser, in its own engine, and shares values with the others through the runtime. A checker gives
each language types and diagnostics before anything runs, and each language pins its packages in the
notebook's `.lock` fence.

| Language   | Engine                    | Checker and shared types                | Packages                  |
| ---------- | ------------------------- | --------------------------------------- | ------------------------- |
| TypeScript | The browser               | TypeScript                              | npm                       |
| Python     | Pyodide                   | ty, before execution                    | PyPI wheels and Pyodide's |
| R          | webR 0.6.0                | Inferred from a successful run          | webR's CRAN build         |
| SQL        | DuckDB                    | DuckDB binding against declared columns | None                      |
| Lua        | Lua 5.4 on wasmoon 1.16.0 | EmmyLua 0.25.1                          | LuaRocks                  |

Engines load only for notebooks that use them.

## Language definitions

`format/languages` owns language identities, fence tags, names, execution kinds, runtime message
names and lock ecosystems. `CellLanguage` comes from this table, and the file reader, writer,
add-cell menu and language badges derive their lists from it. Runtime message names are separate
from file identities: Python is `py` in the notebook model and `python` in runtime messages and
recordings.

`LANGUAGE_SYNTAX` in `format/cells` is a complete capability table for import lines, shared names,
starter imports and cell-reference edits. An unsupported capability is explicitly `undefined`. Fence
attributes live in the complete `READ_ATTRIBUTES_BY_LANGUAGE` table. Editors and compilers read
these contracts instead of spelling out each language's import and export rules again.

The lint rule `typerion/no-language-comparison` rejects literal string equality on `.language`,
including optional and computed access. Language tables and language-owned folders are exempt. Use
cell-kind predicates for the text, data, compiled, query and worker roles. Real variant dispatch
uses an exhaustive switch with a `never` check.

## Adding a language

Work through the packages in dependency order. Each site says what fails when it is skipped:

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
   - `src/codeCells.ts` and `src/writeNotebookFile.ts`: the fence read and write switches.
     **Build.** Add the tag to the "not a cell language" message in `codeCells.ts`. **Silent.**
   - A new lock ecosystem: `LockEcosystem` in `src/types/notebook.ts`, then `ECOSYSTEM_LABELS` and
     `ECOSYSTEM_EXAMPLES` in `src/closingBlocks.ts` (**Build**).
2. **Syntax, in `packages/format/src/cells`.**
   - A `{language}Cells.ts` module with the import, export and rename readers and writers.
   - `importLine.ts`: the `LANGUAGE_SYNTAX` row, `undefined` for each capability the language lacks.
     **Build.** `listCellImports` is optional, and leaving it `undefined` also drops the shared
     read-from-below rule. **Silent.**
   - `nativeNotebookImports.ts`: the `'python' | 'r' | 'lua'` parameter unions (**Silent**), then
     its two switches (**Build**).
3. **Checking, in `packages/compiler`.**
   - `src/checkingLanguages.ts`: the `CHECKING_LANGUAGES` row, with every feature and `undefined`
     for each absent capability. **Build.** A new checker adds its id to `checker` and its backend
     to `QuestionBackend`, which turns on the backend switches in `checkingLanguages.ts` and
     `checkerService.ts` (**Build**).
   - A native checker gets its own folder, as `src/luaChecker/` does, and its vendored Wasm under
     `src/vendor/`. Parse every answer with valibot where it enters TypeScript.
   - `src/compileTools.ts`, `src/buildNotebook.ts`, `src/notebookImportBuild.ts`,
     `src/checkerService.ts`, `src/notebookProgram.ts` and `src/notebookExportCatalog.ts` thread
     each native checker by name and compare `CHECKING_LANGUAGES[…].checker === 'lua'`. **Silent:**
     the language-comparison lint does not see these.
   - `src/runProblems.ts`: the `CHECKER_CODES` row, with the checker's code prefix and syntax-error
     code, or `undefined` when it gives no advisory type findings. It decides which findings stop a
     run or refuse a publish. **Build.**
   - `src/nativeFiles.ts`: `NATIVE_FILES`, which the check CLI uses to ship the checker's Wasm and
     licences. **Silent** unless `nativeFiles.test.ts` lists it too.
   - `src/renameCollisions.ts`, `src/shareHints.ts`, `src/unfollowedReaders.ts` and
     `src/dependencyUsage.ts`: exhaustive switches. **Build.** The ecosystem list in
     `dependencyUsage.ts` is **Silent.**
   - The unions in `src/sqlCells.ts`, `src/sqlCompletionCatalog.ts` and `src/notebookProgram.ts`,
     and `KIND_NAMES` in `src/sqlSymbols.ts`. **Silent.**
4. **Running, in `packages/runtime`.**
   - `src/sandbox/{language}/`: the worker, its runner script and the value codec in both
     directions. Each runner binds a control to its export name itself. **Silent:** compare
     `runCell.py`, `runCell.R` and `runCell.lua`.
   - `src/sandbox/runtime.ts`: the `LANE_LANGUAGES` row, including the parser its cells need
     (`loadSyntax`), the check on values it reads (`checkInputs`) and whether its engine may start
     early (`preload`). **Build.**
   - `src/lib/capturedGraph.ts`: the `CAPTURED_LANGUAGES` row. **Build.**
     `src/schemas/capturedGraph.ts`: the runtime-language picklist and `checkIsNativeCell`.
     **Silent.**
   - `src/schemas/messages.ts`: the cell's schema in `runCellSchema` and its member of `LaneCell`.
     The lane row reads its cell type from `LaneCell`, and a missing member fails there. **Build.**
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
   - `src/cellProblems.ts`: `TYPE_CHECKER_CODES` and `SYNTAX_ERROR_CODES`. **Silent:** a new
     checker's findings read as the compiler's own.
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

## Values across languages

The runtime's cross-language value check covers all twenty directed pairs of TypeScript, Python, R,
SQL and Lua, including rows, numbers, booleans, Unicode and missing values. Each consumer computes
in its own language before the result is checked.

### Numbers and missing values

- Integers outside JavaScript's safe range arrive in TypeScript as exact `bigint`, not rounded
  numbers.
- SQL numbers become JavaScript numbers and may round wide integers. Cast to `VARCHAR` to keep every
  digit.
- R numeric `NaN` stays `NaN` in TypeScript, Python and SQL, including in vectors and table columns.
- R `NA` stays missing: `null` in TypeScript, `None` in Python and `NULL` in SQL.

### Bytes

SQL `BLOB`, Python `bytes` and R raw vectors share bytes, not escaped text: `Uint8Array` in
TypeScript, `bytes` in Python and a raw vector in R. SQL lists and structs keep nested binary
values. Result columns declare `bytes`, and TypeScript consumers can use byte operations after
checking for missing values. Binary table columns become R list-columns, which keep empty bytes
apart from missing values.

### Dates

Worker messages keep calendar identity and repeated `Date` references, including nested SQL dates.
Private metadata records where each one occurs, because WebKit's native clone duplicates `Date`
references. Equal timestamps alone never turn an instant into a calendar day.

### R matrices and names

R matrices cross as arrays of row arrays, including one-row and one-column matrices. Higher-rank
arrays nest in dimension order, within the depth limit. Dimension names are dropped. A length-one
atomic vector stays a scalar. SQL refuses nested-list parameters and does not flatten a matrix.

R keeps authored export names such as `__proto__`, whether the value can be shared or is R-only.

### Table column names

Exported pandas and R data frames and SQL results need distinct column names. Repeated names fail
the producing cell instead of dropping or renaming a column. SQL compares ASCII letters without
regard to case, as DuckDB does. Polars refuses repeated names when it builds a frame.

When a pandas frame is shown with `table()`, previewed or sent to another language, each named or
non-default index level becomes a leading column. Only an unnamed default `RangeIndex` is dropped.
Names follow `reset_index`:

- A named level keeps its name.
- An unnamed single index uses `index`, or `level_0` if `index` is already a column.
- Unnamed `MultiIndex` levels use `level_0`, `level_1` and so on.
- `MultiIndex` column names join their non-empty levels with `_`: `('x', 'mean')` becomes `x_mean`.

Empty frames keep these label columns. `_table_rows` in `runCell.py` applies the rule for every
display and language. A pandas `Series` still crosses as its values, without an index column.

R row names other than the default `1..n` become a leading `rowname` column, as
`tibble::rownames_to_column` does, both in `table()` and in shared data. A collision with another
label or data column fails like repeated column names.

Native Python and R readers keep their original frames and labels.

## Shared types

A TypeScript cell that imports from another language checks against that language's inferred types.

### Python

The compiler runs ty to infer the types of names in a Python cell's `__all__`, before execution.
Python imports, source edits and removed cells update the inferred declarations. ty's Wasm loads
inside the checker worker only for notebooks with Python cells. Checking never runs authored cells
or wheel code. Inference includes standard-library types and checked wheel sources.

- `int` and `float` check as TypeScript `number`, including fields nested in shared records. At run
  time, an `int` holding `True` arrives as `true`, and one past 2^53 as a `bigint`. Exact runtime
  floats and integer literals keep their native numeric types.
- A `choice` or `multiselect` assigned once, with no hint, from options written as plain strings
  reads as the union of those options, such as `"Transit" | "Radial Velocity"`.
- Concrete lists, tuples and dictionaries keep supported member types only when ty confirms their
  built-in or standard-library identity. Unsupported types, authored classes and abstract collection
  interfaces stay `unknown`.
- Named re-exports of cell values keep the defining cell's private `TypedDict` fields, including
  aliases.
- Python functions and classes stay available to Python, not to TypeScript data imports.
- Python data frames stay `unknown` to TypeScript's source-only checker.

When Pint is installed without its own root stub, the checker supplies a narrow `UnitRegistry` stub.
It avoids the recursive facet inference that exhausts WebKit's stack. Registry attributes stay unit
types, scalar arithmetic gives a typed quantity, and conversion keeps a typed magnitude. Other root
exports still point at Pint's installed sources. The stub changes checker files only, not the
runtime package, notebook source, lock or checker stack limit.

The source pin and refresh recipe are in
[`packages/compiler/src/vendor/ty/SOURCE`](../packages/compiler/src/vendor/ty/SOURCE).

### R

A successful R run infers the types of the cell's `#' @export` values. TypeScript and Python readers
check against them, including data-frame columns, empty and all-null columns, and factor levels. R's
declarations also describe added label columns and nested matrix shapes, in the check CLI and the
editor.

The editor saves these declarations in the R fence's `shares` attribute, and reopening the draft
keeps the same types. Before the first run, readers have no R types. A result from an older source
or runtime never replaces the current draft's declarations.

### Lua

Shared types come from ordinary code and LuaCATS annotations, with `unknown` for types TypeScript
cannot represent. Lua needs no `shares` attribute.

Lua strings share as `string`, and `number` and `integer` share as `number`, like Python's `str`,
`float` and `int`. Known unsafe integer literals share as `bigint` in both languages. Python
declares `bytes` as `Uint8Array`, and so does Lua's `value.bytes`. Lua has no separate bytes type,
and an invalid-UTF-8 Lua string arrives as bytes despite its `string` declaration.

## SQL

SQL cells and `query()` from `typerion:sql` run on DuckDB, loaded when a query first runs. A run
that holds a SQL cell starts loading DuckDB at once, at a lower network priority, and the download
overlaps the cells above. Results are ordinary JavaScript arrays with private column types. Table
display pages those arrays in memory.

The worker uses pinned, verified engine and JSON-extension bytes. Author-chosen file URLs and
unapproved extension `LOAD`s cannot make network requests through its loader.

### Queries

Queries bind earlier cells and controls as data. A script's first `SELECT` reads the state after the
script's other setup statements. Use table aliases if DuckDB reports ambiguous references.

Stop cancels an active query from a SQL or TypeScript cell. Other cells keep their queue order.

The compiler treats `$$...$$` and `$tag$...$tag$` as literals, not cell references. Closing tags are
case-sensitive.

### Editing

Completion offers earlier data-cell columns, stored SQL columns and Python scalar parameters the
compiler knows, plus SQL keywords and common functions with documentation. Other code exports appear
as names of unknown kind, never guessed to be tables or parameters. Completion never runs cells or
parses export previews.

A column suggestion shows the original header. It goes in bare where SQL reads it as written. A name
with other characters, or a reserved word such as `order`, goes in as a quoted identifier, with
embedded double quotes doubled. Accepting a suggestion replaces any quotes already around the typed
name.

Before a query runs, DuckDB binds it against empty tables of each table's declared columns, and an
unknown column shows on its name as you type. Only a single `SELECT` whose tables are all data
cells, or SQL cells with stored columns, binds against these stand-ins. Other relations wait for
their run, apart from the source-only checks below. Binding never reads a file or URL. DuckDB loads
for this check only once you edit a SQL cell, or focus one on a fast connection that isn't saving
data. It never loads when a notebook only opens, or in Preview.

### Errors

The SQL pass marks extension commands, Parquet scans and literal URL reads in the authored source.
The checker, check CLI and runtime give the same URL advice. A URL built during execution gets that
advice when the loader refuses it. Unregistered local paths keep DuckDB's message. Registered
notebook files such as `data/stars.csv` and `data/stars.json` stay readable.

DuckDB's pre-run binding check and runtime errors name an unavailable extension from DuckDB's own
catalog message, keeping the author's function spelling. An unknown function with no named extension
keeps DuckDB's message.

Other SQL failures keep DuckDB's message with one error-name prefix. The runner removes JavaScript
stack frames, which point at the generated wrapper, not the authored query. SQL line mapping is
separate from this cleanup.

### Files and URLs

Python reads Parquet with pandas and Pyodide's pyarrow, from a file chosen with `ui.file` or a
CORS-enabled URL. SQL can query the exported DataFrame. Python's `pyfetch` and TypeScript's `fetch`
read CORS-enabled URLs and can export rows for SQL. The cell sandbox adds no origin allowlist or
content-type restriction. Browser CORS and mixed-content rules still apply.

## Lua

Lua cells run Lua 5.4 and return a table of exports. They load modules with `require`:

- `require("cell.name")` reads another cell.
- `require("typerion.view")` draws displays.
- `require("typerion.input")` makes controls.
- `require("typerion.value")` holds helpers for exceptional values.

The wasmoon runtime and EmmyLua checker load only for notebooks with Lua cells. The `luaparse`
syntax parser also waits for a Lua cell, including in Edit.

### Editing

Diagnostics, hover, completion, definitions, references and rename use the native analyzer across
cells. Rename covers statically resolved quoted and computed keys. Unsafe dynamic keys and
collisions refuse the whole edit. Completion details arrive with the list, and signature help is
marked absent in the capability table.

The pinned source, licenses and checker build recipe are in
[`packages/compiler/src/vendor/emmylua/SOURCE`](../packages/compiler/src/vendor/emmylua/SOURCE).

### Values

Ordinary rows, numbers, strings and tables need no helper. An array of records with the same keys is
a table. Dates and column schemas received from another language survive a return without a helper.

| Value                 | Crossing rule                                                                                                                                                                                   |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Empty table           | `{}` is a record. `setmetatable({}, {__jsontype = "array"})` marks an empty array.                                                                                                              |
| Missing record fields | Incoming missing values read as `nil`. A `nil` record field leaves as an absent key, which TypeScript reads as `undefined`.                                                                     |
| Missing table cells   | A row lacking a declared column exports a missing cell: `null`, `None`, `NA` or `NULL` in the receiving language.                                                                               |
| Missing array slots   | Use `require("typerion.value").null`, in array slots only. The codec restores missing values without shifting or losing slots.                                                                  |
| Integers              | Signed 64-bit integers become JavaScript numbers when safe, and `bigint` otherwise. Wider incoming integers fail and suggest decimal text.                                                      |
| Floats                | Binary64 keeps `-0`, NaN and infinities. Unsafe integral JavaScript numbers stay floats and are not cast to Lua integers.                                                                       |
| Array holes           | Internal `nil` slots become null. Arrays marked by `table.pack` keep trailing slots through `n`.                                                                                                |
| Text and binary       | Valid UTF-8 strings stay text, including NUL and non-BMP characters. Other Lua strings become bytes. Use `value.bytes` only to keep valid UTF-8 as bytes. Unpaired UTF-16 surrogates fail.      |
| Dates                 | Imported dates and timestamps keep their identity. Lua has no date type, and constructing a timestamp needs `value.date(epochMilliseconds)`. Invalid dates become null.                         |
| Schema-tagged rows    | `value.rows` declares a column schema the rows cannot show, such as an empty table or a column missing from every row.                                                                          |
| Other collections     | Numeric typed arrays and sets become arrays, and maps become text-keyed records. Constructor identity is lost, and colliding keys fail.                                                         |
| Owned files           | Uploaded files expose `name`, `size`, `type` and a worker-local `path` for `io.open`. Returning the value restores the owned `File`, not a lookalike record.                                    |
| Unsupported values    | Functions stay Lua-only. Custom objects, cycles, symbol or non-enumerable record keys, extra array properties and mixed array and record keys fail with the value path and a plain-data remedy. |

### Implementation notes

- Lua syntax scans are asynchronous. Pure source writers and the Python and R imported-name readers
  stay synchronous.
- Finish import scans before admitting a captured graph or starting a tracked native body.
- Recheck run ownership after awaiting failure diagnostics.
- Editor add and rename compare their source snapshots after scanning, and drop stale or canceled
  changes.
- Native dotted-path conversion lives in `format/native-notebook-specifier`, apart from the reader's
  small `format/node-specifier` address validator. Keep native import helpers out of the reader's
  first load.

## Packages

### Pins and the Dependencies panel

Package versions live in the notebook file's `.lock` fence. The **Dependencies** panel shows each
language open, with its registry beside the heading and **Add** on the right.

- Packages that cells use stay visible. Other resolved packages expand under one counted disclosure
  per language.
- Known rows stay in place while a changed version resolves.
- The panel shares the editor's side-panel space with host panels, and closes with Escape.
- Unused authored pins offer **Remove**, and the opener counts unused pins and failed packages.
- Included, resolved and imported-notebook packages are read-only. The runtime fixes CRAN and
  included Python versions.

**Add** under TypeScript, Python, R or Lua finds a package and offers **Pin &lt;name&gt;** before
any cell imports it. Find and Cancel never edit the lock. Existing pins change only through the
version chooser. Python names use their normalized distribution identity, and bundled packages
cannot become PyPI pins. R offers the one version in webR's catalog, read in a worker without
starting R.

### Version chooser

An authored npm, PyPI or LuaRocks version is a native select. Its version list loads only after a
200 ms hover or a press, never on panel open or keyboard focus.

- Hover loading is silent.
- Pressing before the list is ready swaps the chevron for a spinner without moving the value. A
  polite announcement says when the next press can open the list.
- TanStack Query caches the sorted stable versions per registry and package, with infinite stale
  time and its default five-minute inactive retention.
- Choosing a version checks and applies it with no separate confirmation. The old pin and rows stay
  visible until the check finishes. An edit made during the check stops it from applying.
- Listing errors replace the row's description and offer **Retry** without adding a row.

Hovering an npm or PyPI import shows its pin and **Change version…**. On a phone, double-tap the
import name. On a keyboard, place the cursor there and press `Mod-k Mod-i`. The action focuses that
package's version select without fetching its list.

### Build results

`BuildResult.dependencies` optionally describes package importers, included Python packages and
imported notebooks.

- `pythonUsers` names parents from verified wheel requirements and the SDK dependency graph, limited
  to packages selected in the checked environment. R parents come from runtime install metadata.
- Long parent lists show three names and a remaining count, with every name in the accessible
  description and native tooltip.
- Direct npm and Python imports include `at`, with their checked cell source and span. Stale
  locations never describe edited text.

`BuildResult.unimportedPins` lists unused pins by ecosystem and normalized package name. A missing
ecosystem means its check could not establish ownership. Unused pins stay in the lock until the
author removes them.

### Python packages

`@typerionlabs/python` owns the pinned loader, native resolver and wheel contract that the compiler
and runtime share. Pin distribution names and exact versions in the `.lock` fence:

````md
```toml {.lock}
[pypi]
python-slugify = "8.0.4"
```
````

Imports never guess distribution names. `from slugify import slugify` is admitted only when the
hash-checked wheel provides `slugify`. An unmatched import names the missing provider. PyPI
artifacts must be platform-independent `none-any` wheels. Compiled packages from Pyodide keep
Pyodide's own immutable catalog and hashes.

**Resolving.** For a new or changed pin, the browser checker starts pinned Pyodide and micropip in
its worker. Micropip resolves the whole dependency closure once. The saved `[resolved.pypi]` table
holds every direct and transitive version and SHA-256. Each direct distribution has `root = true`
and the same `closure_sha256` checksum of the whole closure's metadata. Transitive entries omit the
checksum. A changed root set gets a fresh closure, and removed dependencies are dropped. Checking an
existing complete lock needs no interpreter. The check CLI verifies those locks but never resolves
or bundles Pyodide.

The closure checksum detects partial or hand-edited metadata without starting Pyodide. It does not
authenticate the lock or prove its dependencies valid. The runtime stays the authority on dependency
validity.

**Installing.** The runtime verifies wheel bytes before installing, installs only the admitted
closure without dependency resolution, and refuses unlocked or conflicting requirements. Changing
the wheel set retires Python's installed packages and retained objects before the replacement
notebook runs.

**Limits.** Compiler source admission allows at most 8,000,000 expanded bytes per file, 32,000,000
per wheel, 5,000 archive entries per wheel and 64,000,000 expanded source bytes per acquisition.
Entries are checked before inflation. These are not browser or process memory caps.

Failed interpreter-file downloads, including interrupted response bodies, carry `PythonPackageError`
code `network`. Callers can retry them without treating them as unavailable packages.

`packages/python/src/distribution.test.ts` runs offline by default. Set `TYPERION_CHECK_CDN=1` to
turn on its `the pinned CDN, live` group, which runs in the overnight sweep. That group checks the
five Pyodide core files and catalog against their pins. It covers **Pyodide only**, not R, charts or
npm assets. A skipped live group is not CDN coverage.

### Lua packages

Choose **Add** under Lua in **Dependencies**, then load a module with ordinary
`require("lunajson")`. The checker admits only modules a pinned rock supplies, and checks them from
the verified Lua sources without running package code.

`@typerionlabs/lua` resolves pure-Lua source rocks from LuaRocks' official
`rocks-moonscript-org/moonrocks-mirror`, through jsDelivr, falling back to raw GitHub when a
download fails. Changed roots resolve a complete compatible Lua 5.4 dependency set. An unchanged
complete lock verifies the saved archives, installed files and module providers without reading the
manifest. Every installed Lua file has a SHA-256, as well as the source-rock archive hash. Imported
published notebooks verify their saved closure and never resolve replacement versions.

The browser supports static rockspec metadata and the builtin Lua install, including `?/init.lua`
modules. Pinning fails, naming the requirement, for native code, Teal, executable metadata, external
or build dependencies, platform-specific installers, patches, non-Lua installed files and
unsupported archive entries. A pure-Lua package with a custom build recipe can still be unavailable.

Each notebook owns its pinned module environment. `require` caches within that environment, while
retained Lua closures keep their original modules across repins. Removing a provider hides its old
module from new cells. The runtime verifies dependency versions before loading any package code.

## Engine loading

`RuntimeHost.preloadEngine('python' | 'lua')` prepares the current admitted manifest's interpreter
and standard library. It does not install author packages, run cells or release held roots. A Lua
request is ignored unless the manifest has a Lua cell, directly or in a captured notebook. Requests
queue behind host readiness and retire with their manifest or host.

Python can adopt packages into an interpreter that has never posted a body and has none queued. A
used interpreter still resets when the admitted wheel environment changes.

Library articles and Preview preload Python and Lua after page load and idle, once a cell that needs
the engine is within three screen heights. The margin follows viewport resizing. Only a reported
`4g` connection without data saving allows this speculative download. Slow or unknown connections
wait until reached output needs the engine. R never preloads.

A reader with no record runs every cell live, in reading order, instead of showing a recorded first
render. Draft editors run the whole notebook on opening, whatever the connection speed.
