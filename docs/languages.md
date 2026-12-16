# Languages and packages

Contributor reference for how languages work today. For notebook-writing instructions, start with
the [author guide](../packages/library/src/guide/start.md).

A notebook mixes code cells in TypeScript, Python, R, SQL and Lua. Each language runs in the browser
in its own engine and shares values with the others through the runtime. A checker gives each
language types and diagnostics before anything runs. Each language pins its packages in the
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

`format/languages` owns each language's identity, fence tags, name, execution kind, runtime message
name and lock ecosystem. `CellLanguage` and every language list in the reader, writer and editor
derive from it. File identities and runtime names differ: Python is `py` in the notebook model and
`python` in runtime messages.

`LANGUAGE_SYNTAX` in `format/cells` is the capability table for import lines, shared names, starter
imports and cell-reference edits, and `READ_ATTRIBUTES_BY_LANGUAGE` lists fence attributes. A
missing capability is an explicit `undefined`. Editors and compilers read these tables instead of
restating each language's rules.

The lint rule `typerion/no-language-comparison` rejects `.language === '…'` outside language tables
and language-owned folders. Use cell-kind predicates for roles, and an exhaustive switch with a
`never` check for real per-language dispatch.

## Adding a language

Work through the packages in dependency order. Each site says what fails when it is skipped:

- **Build:** `bun run check` fails until the site is filled.
- **Test:** a named suite fails.
- **Silent:** nothing fails. Check these by hand.

1. **Identity, in `packages/format`.**
   - `src/languages.ts`: add the row to `LANGUAGES` and `LANGUAGE_NAMES`. This widens `CellLanguage`
     and turns on every **Build** site below.
   - `src/fileLanguages.ts` (`FILE_LANGUAGES`), `src/attributes.ts` (`READ_ATTRIBUTES_BY_LANGUAGE`),
     the `Cell` row in `src/types/notebook.ts`, and the fence switches in `src/codeCells.ts` and
     `src/writeNotebookFile.ts`. **Build.**
   - **Silent:** the `ScriptCell` union for a plain script cell, the `language` picklist in
     `src/schemas/notebook.ts` (every write then fails with `invalid-notebook`), and the "not a cell
     language" message in `codeCells.ts`.
   - A new lock ecosystem: `LockEcosystem`, then `ECOSYSTEM_LABELS` and `ECOSYSTEM_EXAMPLES` in
     `src/closingBlocks.ts`. **Build.**
2. **Syntax, in `packages/format/src/cells`.**
   - A `{language}Cells.ts` module with the import, export and rename readers and writers.
   - `importLine.ts`: the `LANGUAGE_SYNTAX` row. **Build.** Leaving `listCellImports` `undefined`
     also drops the read-from-below rule. **Silent.**
   - `nativeNotebookImports.ts`: its parameter unions (**Silent**), then its switches (**Build**).
3. **Checking, in `packages/compiler`.**
   - `src/checkingLanguages.ts`: the `CHECKING_LANGUAGES` row. **Build.** A new checker adds its id
     to `checker` and its backend to `QuestionBackend`, which turns on the backend switches.
     **Build.**
   - A native checker gets its own folder, like `src/luaChecker/`, and its Wasm under `src/vendor/`.
     Parse every answer with valibot where it enters TypeScript.
   - Native checkers are threaded by name, outside the lint's reach, through `compileTools.ts`,
     `buildNotebook.ts`, `notebookImportBuild.ts`, `checkerService.ts`, `notebookProgram.ts` and
     `notebookExportCatalog.ts`. **Silent.**
   - `src/runProblems.ts`: the `CHECKER_CODES` row, which decides which findings stop a run or
     refuse a publish. **Build.**
   - `src/nativeFiles.ts`: `NATIVE_FILES`, which ships the checker's Wasm and licences in the check
     CLI. **Silent** unless `nativeFiles.test.ts` lists it too.
   - Exhaustive switches in `renameCollisions.ts`, `shareHints.ts`, `unfollowedReaders.ts` and
     `dependencyUsage.ts`. **Build.** The ecosystem list in `dependencyUsage.ts`, the unions in
     `sqlCells.ts`, `sqlCompletionCatalog.ts` and `notebookProgram.ts`, and `KIND_NAMES` in
     `sqlSymbols.ts`. **Silent.**
4. **Running, in `packages/runtime`.**
   - `src/sandbox/{language}/`: the worker, its runner script and the value codec in both
     directions. Each runner binds controls to export names itself. **Silent:** compare
     `runCell.py`, `runCell.R` and `runCell.lua`.
   - `src/sandbox/runtime.ts` (`LANE_LANGUAGES`, with `loadSyntax`, `checkInputs` and `preload`),
     `src/lib/capturedGraph.ts` (`CAPTURED_LANGUAGES`), and `runCellSchema` and `LaneCell` in
     `src/schemas/messages.ts`. **Build.**
   - **Silent:** the picklist and `checkIsNativeCell` in `src/schemas/capturedGraph.ts`,
     `PACKAGE_ECOSYSTEMS` and the preload and engine-download names in `messages.ts`,
     `src/sandbox/engineLoading.ts`, `src/createRuntimeHost.ts` and the editor's
     `src/readerLanguages.ts`, `FIREFOX_SUITES` in `vite.config.ts`, and
     `computeNativeFixtureRunCell` in `globalSetup.ts`.
5. **Editing, in `packages/editor`.**
   - `EDITING_LANGUAGES` in `src/editingLanguages.ts`, `READING_LANGUAGES` and
     `READING_RUNTIME_LANGUAGES` in `src/readerLanguages.ts`, and `ADD_CELL_NAMES` in
     `src/CellGap.tsx`. **Build.**
   - A new grammar joins the unions in `editingLanguages.ts`, `types/language.ts`,
     `cellEditorView.ts` and `languageDocs.ts` (**Silent**), which turn on their switches
     (**Build**). `languageFeatures.ts` lists native source modes in two `if` chains. **Silent.**
   - Frame completion: the `frameCompletion` union in the compiler's `checkingLanguages.ts`
     (**Silent**) turns on the switches in `src/frameCompletion.ts` (**Build**).
   - **Silent:** `readFrameColumns` in `notebookLanguage.ts`, the Lua frame-column fallback in
     `NotebookView.tsx`, `TYPE_CHECKER_CODES` and `SYNTAX_ERROR_CODES` in `cellProblems.ts`, the
     preload call in `enginePrestart.ts` and `NotebookArticle.tsx`, and the ecosystem branches in
     `DependenciesPanel.tsx`, `AddPackageForm.tsx` and `VersionChooser.tsx`.
6. **Pictures, in `packages/run`.** The `PICTURE_LANGUAGES` row in
   `src/record/pictureEligibility.ts`. **Build.**
7. **Packages.** A resolver package of its own, like `packages/lua`, named by `packageResolver` in
   `CHECKING_LANGUAGES`.
8. **Guide and examples, in `packages/library`.** A guide topic in `src/guide/`, and two example
   notebooks listed in `src/notebookCatalog.ts`, `src/catalogAddresses.ts` and `src/builds.ts`.
   **Silent.**
9. **Tooling.** `OWN_LANGUAGE_FOLDER` in `tools/config/src/languageLint.ts` (**Build**), and the
   languages named in `apps/local/src/lib/siteDescription.ts` (**Silent**).
10. **Prove it.** Pass `bun run check`, the value-pair matrix in
    `packages/runtime/src/languageValues.test.ts` (**Test**), the library's example runs and the
    first-load suite.

## Values across languages

`languageValues.test.ts` checks all twenty directed pairs of the five languages, with each consumer
computing in its own language. The rules worth knowing:

- Integers outside JavaScript's safe range arrive as exact `bigint`. SQL numbers are the exception
  and may round. Cast to `VARCHAR` to keep every digit.
- R `NaN` stays `NaN`, and R `NA` becomes `null`, `None` or `NULL`.
- SQL `BLOB`, Python `bytes` and R raw vectors cross as bytes: `Uint8Array` in TypeScript.
- Dates keep calendar identity. Worker messages carry private metadata for repeated `Date`
  references, because WebKit's structured clone duplicates them.
- R matrices cross as arrays of row arrays. A length-one R vector is a scalar.
- Data frames and SQL results need distinct column names. Repeated names fail the producing cell.
- A pandas index other than the default `RangeIndex` becomes leading columns, named as `reset_index`
  names them (`_table_rows` in `runCell.py`). R row names other than `1..n` become a leading
  `rowname` column. Native Python and R readers still get the original frame.

## Shared types

A cell that imports from another language checks against that language's types.

- **Python:** the compiler runs ty on `__all__` before execution, in the checker worker, without
  running cells or wheel code. `int` and `float` check as `number`. Types ty cannot confirm,
  authored classes and data frames stay `unknown`. A narrow `UnitRegistry` stub replaces Pint's own,
  whose recursive inference exhausts WebKit's stack. The pin is in
  [`packages/compiler/src/vendor/ty/SOURCE`](../packages/compiler/src/vendor/ty/SOURCE).
- **R:** a successful run infers the types of `#' @export` values. The editor saves them in the R
  fence's `shares` attribute, and reopening the draft keeps them. Before the first run, readers have
  no R types.
- **Lua:** types come from code and LuaCATS annotations, through EmmyLua. Lua has no bytes type, and
  an invalid-UTF-8 string arrives as bytes despite its `string` declaration. The pin and build
  recipe are in
  [`packages/compiler/src/vendor/emmylua/SOURCE`](../packages/compiler/src/vendor/emmylua/SOURCE).

## SQL

SQL cells and `query()` from `typerion:sql` run on DuckDB, loaded when a notebook first runs a
query. Results are ordinary JavaScript arrays with private column types. Queries bind earlier cells
and controls as data. Stop cancels an active query.

The worker loads pinned, verified engine and extension bytes. Author-chosen URLs and unapproved
extension `LOAD`s cannot reach the network through it. The checker, check CLI and runtime give the
same advice for extension commands and URL reads.

While you edit, DuckDB binds a single `SELECT` against empty stand-ins of each table's declared
columns, which shows an unknown column as you type. Binding never reads a file or URL. DuckDB loads
for this only once a SQL cell is edited or focused, never when a notebook merely opens.

Other SQL errors keep DuckDB's message, without the generated wrapper's JavaScript stack.

Python's `pyfetch` and TypeScript's `fetch` can read CORS-enabled URLs, and Python reads Parquet
through pandas and pyarrow, for SQL to query. The sandbox adds no origin allowlist. Browser CORS
rules still apply.

## Lua

Lua cells return a table of exports and load the rest with `require`: `cell.name` for another cell,
and `typerion.view`, `typerion.input` and `typerion.value` for displays, controls and value helpers.
Ordinary rows, numbers, strings and tables need no helper. The codec's full rules, such as marking
an empty array or a missing array slot, are in `packages/runtime/src/sandbox/lua/value-codec.lua`
and its tests.

Lua syntax scans are asynchronous. Finish them before admitting a captured graph or starting a
native body. Keep native import helpers (`format/native-notebook-specifier`) out of the reader's
first load.

## Packages

### The Dependencies panel

The **Dependencies** panel lists each language's packages: those cells use, then other resolved
packages under a counted disclosure. **Add** pins a new package before any cell imports it. Unused
authored pins offer **Remove**. Included and imported-notebook packages are read-only.

An authored version is a native select. Its list loads only on a short hover or a press
(`VersionSelect` in `ui`), never on panel open. Choosing a version checks it and applies it with no
confirmation. Hovering an npm or PyPI import also offers **Change version…**.

`BuildResult.dependencies` tells the panel who imports each package, and
`BuildResult.unimportedPins` lists pins no cell uses. Unused pins stay in the lock until the author
removes them.

### Python packages

`@typerionlabs/python` owns the pinned Pyodide loader, the resolver and the wheel contract that the
compiler and runtime share. Authors pin exact distribution versions:

````md
```toml {.lock}
[pypi]
python-slugify = "8.0.4"
```
````

Imports never guess distribution names: `import slugify` works only when a pinned, hash-checked
wheel provides it. PyPI wheels must be pure Python (`none-any`). Compiled packages come from
Pyodide's own catalog.

For a new or changed pin, the browser checker runs micropip once to resolve the whole closure.
`[resolved.pypi]` saves every version and SHA-256, and each root carries a `closure_sha256` of the
closure's metadata. An unchanged complete lock needs no interpreter, and the check CLI only verifies
locks. The checksum catches partial or hand-edited locks. It does not authenticate them, and the
runtime stays the authority.

The runtime verifies wheel bytes, installs only the admitted closure without resolving, and refuses
unlocked requirements. Changing the wheel set resets Python's installed packages. Source admission
limits live in `packages/python/src/wheels.ts` and are not a memory cap.

`packages/python/src/distribution.test.ts` checks the pinned Pyodide CDN files only with
`TYPERION_CHECK_CDN=1`.

### Lua packages

`@typerionlabs/lua` resolves pure-Lua source rocks from LuaRocks' official mirror, through jsDelivr
with raw GitHub as fallback. Every installed file is hashed. Native code, Teal, build scripts and
platform-specific installers fail when pinned. Each notebook owns its module environment, and the
runtime verifies versions before loading any package code.

## Engine loading

`RuntimeHost.preloadEngine('python' | 'lua')` prepares an interpreter and its standard library
without installing packages or running cells. Library articles and Preview call it once a cell that
needs the engine is within three screen heights, and only on a fast connection that isn't saving
data. R never preloads. Draft editors run the whole notebook on opening.
