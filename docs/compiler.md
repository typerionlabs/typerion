# Compiler contracts

Contributor reference for how the compiler behaves today. To write notebooks, start with the
[author guide](../packages/library/src/guide/start.md).

The compiler, `@typerionlabs/compiler`, checks each cell in its own language and builds the notebook
into the JavaScript modules the runtime runs. It also answers the editor's language questions, such
as definitions, hover and completion.

- `CHECKING_LANGUAGES` (`src/checkingLanguages.ts`) has one row per cell language: its checker,
  package resolver, value-export reader and editor features.
- `@typerionlabs/compiler/browser` checks in a browser worker for the editor.
- `@typerionlabs/compiler/node` exports `loadCompileTools`, for the check CLI and server builds.
- `buildNotebook` checks a notebook with its imports and returns a `BuildResult`.
- `checkNotebook` is the headless check behind `@typerionlabs/check`.

## Language features

Every `CHECKING_LANGUAGES` row lists every editor feature. A feature a language lacks is
`undefined`, never an omitted key, and the checker client answers only what the rows offer.
TypeScript and Markdown live expressions use TypeScript's language service. Python uses ty. R routes
hover and completion through the editor's R session (`r-editor`). SQL completes from its catalog.

## Cell imports

A cell reads only the cells above it, in every language. Reading itself or a cell below is an
`import-from-below` error, which stops the run before any cell starts. The dependency graph
therefore has no cycles.

A shared value belongs to the cell that made it. TypeScript freezes shared plain objects and arrays,
Python importers get private copies, and R copies on modify. The guide's `cells-and-values` topic
lists the supported types and limits.

In TypeScript, imported values are deeply read-only while the producing cell can still build them.
The checker gives each imported module a check-only read-only face that points lazily at the real
export types. Navigation and native-language stubs read the authored modules, not the faces.

Python exports take the types found through TypeScript import stubs, and the compiler carries those
types through later language crossings. An export with no representable type is `unknown`. Python
stubs widen a string enum above 64 members to `str`, because larger ones can exhaust a WebKit
worker's native stack.

## Notebook imports

A cell imports a published notebook as `typerion:workspace/notebook`. The compiler passes that
specifier, with its pinned hash, to a `DependencyResolver`, which returns
`{kind: 'notebook', snapshot}`. The compiler verifies the snapshot's digest against both the
supplied and the requested hash before reading it. See the
[snapshot contract](../packages/format/SPEC.md#published-notebook-snapshots).

A notebook's last code cell is its public entry. Its sibling and notebook dependencies form one
checked graph with private, hash-qualified module identities. A build returns that graph in
`built.dependencies`, apart from the root's `javascriptByCell`. Hosts bind each captured notebook's
`moduleByBuiltIn` aliases to the executing cell's SDK context, and never cache them as cell bodies.

Save `BuildResult.importPins` in `notebook.lock.imports`. Checks keep those pins unless called with
`{imports: 'update'}`, on `checker.check` or as `buildNotebook`'s fourth argument. A published
dependency must pin its own imports and npm versions, and never borrows the root's.

The compiler refuses two kinds of graph:

- A snapshot already on the active import path, as `notebook-import-cycle`. An older snapshot of an
  ancestor is fine.
- Two versions of one PyPI or CRAN package, because Python and R each share one interpreter. npm
  imports keep each notebook's own versions.

`@typerionlabs/format/node-specifier` and `@typerionlabs/format/cran-packages` hold the specifier
and CRAN name rules. Neither loads the source parsers, and a build config that Node loads natively
can import `cran-packages`.

## Build output

A successful build carries two catalogs beside the code:

- `built.definitionPositionsByCell` maps cell and export names to authored UTF-16 `{from, to}`
  spans. Keep it with the exact source that produced it, and transport its maps as entry arrays. An
  export without a position reveals its whole cell, never a guessed offset.
- `built.valueExportsByCell`, and `valueExportsByModule` for dependencies, list the runtime value
  names each cell declares. A catalog is `complete` or `partial`. In a partial one, such as after an
  unresolved star export, an unlisted name may still exist. A listed name does not promise its value
  has run or can cross languages.

## Packages

Resolving an npm module and downloading its declarations are separate outcomes. A failed
declaration download is a warning that retries on the next check, and the module stays usable for
runs and publishing. A module the registry cannot resolve blocks its cell.

The pinned Python SDK catalog uses PEP 503 distribution names (`pillow`). Import names stay
case-sensitive (`PIL`).

`loadCompileTools({pythonPackageTypes: 'scientific'})` adds the vendored pandas and NumPy type pack.
The check CLI and the browser checker always use it, and any server build that enforces publishing
should too. `copyNativeCompilers` from `@typerionlabs/compiler/native-files` ships it beside a
bundled checker. The pack changes checker sources only, never runtime wheels or emitted code. Its
pins, licenses and refresh steps live in `packages/compiler/src/vendor/python-types/`.

## Where checking runs

`@typerionlabs/compiler/browser` can load during server rendering, but checking starts only in the
browser. Keep the worker constructor in `browserWorker.ts`, behind the `import.meta.env.SSR` guard.
Vite tracks worker output by its owner module. A constructor in a module SSR includes would pull the
worker and its WebAssembly into the server output. Lua's checker and analyzer load only for Lua
cells.

A worker crash settles its pending requests as unavailable, and the next check starts a fresh
worker. A trapped WebAssembly instance is never reused. When a Python cell exhausts the checker, it
retries once in a fresh worker with lighter settings. A second failure leaves only that cell
unchecked, with an informational notice and opaque exports. Neighboring cells keep their
diagnostics.

## Check CLI

`checkNotebook` reports each package failure once. A package that can't be fetched is a warning. One
the registry says is missing is an error. The CLI exits with `1` when any problem is an error, `0`
otherwise, and `2` when it cannot load the checker or check the notebook. With `--json`, exit `2`
also prints a notebook-level error.

The check package probes SQL calls in their authored position, and the browser checks the authored
query instead. The CLI verifies the packaged DuckDB engine's SHA-256 before loading it natively.
