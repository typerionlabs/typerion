# Compiler contracts

Contributor reference for the behavior of the current implementation. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

## Language capabilities

`CHECKING_LANGUAGES` is complete over `CellLanguage`. Each row names its checker, package resolver,
value-export reader and shared declarations. Its feature table explicitly lists definition, references,
rename, hover, completion, completion resolution and signature help. An unavailable feature is
`undefined`, not an omitted key.

TypeScript and Markdown live expressions use TypeScript's service. Python uses ty. R's definition
lookup uses source. Its hover, completion, completion resolution and signature help use the editor's
R session and table adapters, explicitly routed as `r-editor`. R references and rename are
`undefined`. SQL completion uses its catalog, while hover and symbol actions use SQL's source model
and the shared-name checker. The checker client derives its answerable features from these rows.

## Browser worker boundary

`@typerionlabs/compiler/browser` may be imported during server rendering, but checking starts only in
the browser. Keep the worker constructor in `browserWorker.ts`, behind the `import.meta.env.SSR`
guard in the public factory. Vite shares worker output between environments and tracks its owner
module. If the constructor lives in a module SSR includes, its worker and checker WebAssembly can
enter the server output even though the server never starts that worker.

An unrecoverable crash retires the browser worker and settles its other requests as unavailable. The next
edit or explicit check starts a fresh worker, so a trapped WebAssembly checker cannot leave later
checks using poisoned native state. Python workspace cleanup preserves the original query error
when a native trap also prevents releasing a borrowed Rust value. Other worker failures retain the
existing failed-check message rather than reporting an empty diagnostic result as success.

Python checks each authored cell before querying its generated shared-types module. Definition,
hover and completion workspaces also infer the authored cells first. These queries then reuse ty's
native inference cache instead of adding import and query frames to cold inference. This keeps
ordinary chained pandas plots within WebKit's native stack without changing types or diagnostics.

An exhausted Python cell retries once in a fresh worker, with return inference disabled and that
cell's third-party imports replaced by `Any`. A second failure leaves only that cell unchecked,
with the existing cell-check notice at informational severity. Its exports become opaque and its
source queries have no answer. Neighboring cells retain their diagnostics and definition positions.
Other pending checks restart on the replacement. Language requests are cancelled. The next check
starts with normal settings. A retry never reuses the trapped WebAssembly instance.
Tool instances are keyed by recovery settings. Questions retain those settings only while the
affected Python sources match the latest check.

## Lua loading

`luaChecker.ts` and Lua's cross-type declaration converter load only for Lua checks or imports.
The Node compiler and browser worker use the same boundary. The Lua analyzer's WebAssembly
loads only when the compiler checks a Lua cell, including a captured notebook's Lua cell.

Lua completion details include the analyzer's LuaCATS Markdown and parameter descriptions.
Resolution rechecks the current source and discards stale items. Signature help uses native callable
types and overload resolution, including method receivers and the parameter at the caret.

Bare-name completions include earlier cells' checked exports. Accepting one inserts a local
`require("cell.<name>").<export>` binding. Visible locals, parameters, globals and a shadowed
`require` or `_ENV` prevent conflicting imports. Items retain their exporting cell and the current
cell/stub snapshot, including when names repeat across cells.

## npm declarations

Runtime module resolution and declaration downloads have separate outcomes. Once the registry
resolves a module, a failed declaration download leaves its runtime URL available for runs and
publication. The editor reports the failed download as a warning through the existing package
diagnostic. It retries the declarations on the next check. A module the registry cannot resolve
still blocks its importing cell.

## Headless dependency failures

`checkNotebook` includes package failures without repeating a failure already reported at an import.
An unfetchable PyPI or LuaRocks package is a warning, like an npm declaration-fetch failure. A package
the registry says is missing remains an error. This includes declared Lua packages with no importing
cell. Warnings alone do not make the check CLI exit with `1`; failures loading the checker or checking
the notebook use exit code `2`.

The checker package probes SQL calls in their authored expression or relation position. Probe
cache keys include that position, so a scalar or aggregate success cannot mask a table-call error.
The browser checks the authored query instead and does not use these probes.

Failures while loading compilers or checking a notebook keep exit code `2`. With `--json`, they
also emit a notebook-level error with the original reason. Stderr retains the file context.
The build records the packaged DuckDB engine's SHA-256 after path normalization. The CLI verifies
it before native loading, which can otherwise abort outside DuckDB's loading promise or leave
that promise pending.

## Scientific package types

`loadCompileTools({pythonPackageTypes: 'scientific'})` from `@typerionlabs/compiler/node` adds the
vendored pandas and NumPy type pack after package validation. The CLI opts in, as should any server-side build that enforces publishing.
The browser editor's checker always does, so the editor shows the same pandas and NumPy findings a
publish enforces.
Use `copyNativeCompilers({pythonPackageTypes: 'scientific'})` from
`@typerionlabs/compiler/native-files` to ship the pack beside a bundled Node checker.

The pack loads only for relevant Python imports or their pinned SDK dependencies. Its bytes and
runtime package versions are verified before use, compressed or as a server's expanded copy. It
changes checker sources, not runtime wheels, locks or emitted notebook code. Pins, licenses,
extraction rules and the one stub correction live in `packages/compiler/src/vendor/python-types/`.
Refresh it with the Pyodide pin and compare diagnostics on every Python library notebook before
landing an update.

## Python package identities

The pinned SDK catalog uses PEP 503 distribution names in locks and runtime environments:
`Pillow` becomes `pillow`. Import names remain case-sensitive, so its module is still `PIL`.
This keeps SDK dependencies selected through PyPI, such as seaborn's Pillow dependency, valid at
the runtime message boundary.

## Compiler notebook imports

A compiler `DependencyResolver` receives the authored `typerion:workspace/notebook` specifier and
its saved hash, when pinned. Return `{kind: 'notebook', snapshot}` for a published notebook.
The snapshot contains the exact file `source`, its `sha256`, and its attachment `manifest`.
The compiler recomputes the source-and-manifest digest and checks both the supplied and requested
hashes before reading the source. See the [snapshot contract](../packages/format/SPEC.md#published-notebook-snapshots).

`checkIsNodeSpecifier` from `@typerionlabs/format/node-specifier` validates the public notebook and
constants namespace. This pure entry loads without the source parsers and rejects SDK and private
module identifiers.

`@typerionlabs/format/cran-packages` holds the CRAN name and version rule the check and the run
share, also exported from `./schemas`. This entry imports nothing, so a build config that Node
loads natively can read it.

The last code cell is the notebook's public entry. Its real sibling and notebook dependencies form
one checked graph with private, hash-qualified module identities. A successful build includes this
captured graph in `built.dependencies`, separate from the root's `javascriptByCell`.
Each captured notebook's optional `moduleByBuiltIn` maps SDK names to context-bound module aliases.
Hosts bind these aliases to the executing cell's SDK context, rather than caching them as cell bodies.

Save `BuildResult.importPins` in `notebook.lock.imports`. Ordinary checks keep those immutable pins.
Call `checker.check(notebook, {imports: 'update'})`, or pass the same import option as the fourth
`buildNotebook` argument, to request newer direct publications explicitly. Published dependencies
must already pin their own notebook imports and npm versions. They never borrow the root's npm pins
or resolve a new Python package closure.

If a provider returns a snapshot already on the active import path, the compiler refuses it with
`notebook-import-cycle` and names the cycle by its authored addresses, excluding the path into it.
Importing a different, older snapshot of an ancestor remains valid.

One captured graph cannot use conflicting PyPI or CRAN versions: Python and R each share one
interpreter. The compiler refuses the graph and names both notebooks and versions. npm module
specifiers retain each imported notebook's own version.

Python exports use the checked types found with TypeScript import stubs. The compiler propagates
those types through later language crossings, and editor queries reuse the latest checked types.
Exports without a representable checked type remain `unknown`.
Python stubs widen string value enums above 64 members to `str`: larger mixed-value dictionaries can
exhaust WebKit workers' native checker stack. Smaller enums remain literal types. Finite `Record` key
unions remain exact, so a misspelled key still fails checking.

### Import order

A cell reads only the cells above it, in every language, so the dependency graph has no cycles. A read
of the cell itself or of one below it is an error. In a TypeScript, Python, R or Lua cell its code is
`import-from-below`, which stops the run before any cell starts. A cycle always holds one such read, in
its upper cell.

What each language says:

- TypeScript: `` `cell:b` is below this cell. A cell imports only the cells above it. `` and
  `A cell can't import itself.`
- Python, R and Lua: ``Cell `b` is below this one. A cell imports only the cells above it.`` and
  `A cell can't import itself.`
- Text: ``Cell `b` is below this one. A cell imports only the cells above it.`` and
  ``No cell above this one is named `t`.``
- SQL: ``Cell `b` is below this one. A query reads the cells above it.`` and
  ``No cell above this one is named `a`.``

A cell of an imported notebook gets the same code with `A cell imports only the cells above it.`

### Cell ownership

A shared value belongs to the cell that made it. Importing cells cannot change its supported data.
TypeScript freezes shared plain objects and arrays.
Python importing cells receive private, writable copies of supported native data.
R's ordinary vectors, lists and data frames use copy-on-modify.
Stateful objects are outside this guarantee. The guide's `cells-and-values` topic lists supported types,
exceptions and limits.

TypeScript imports from cells and notebooks expose deeply read-only data while producer-local
construction stays mutable. Check-only import faces refer lazily to the real exports' types and are
cached by source text, only for modules another cell imports. Checking emits no extra declarations
and uses the same TypeScript session as navigation. Navigation and native-language stubs read the
authored modules rather than the read-only faces.

Ownership advice is limited to readonly violations whose receiver resolves to a protected import face.
An incompatible element type or a local readonly declaration keeps TypeScript's diagnostic without
the imported-value advice.

TS18046 diagnostics identify an imported cell through the language service's definition result.
The editor adds the runtime's existing missing-cell explanation only while that cell has no successful
result. The diagnostic tooltip and problem list use the same text. A successful upstream run removes
the context even if the imported type remains `unknown`. Local unknowns and other diagnostic codes
keep their original explanation.

## Published definition positions

A successful `buildNotebook` result includes `built.definitionPositionsByCell`: a map from raw cell
names to maps from raw export names to authored `{from, to}` spans. Offsets use UTF-16, with an
exclusive end. Keep this manifest with the exact source snapshot and publication version that
produced it. Transport maps as entry arrays so names such as `__proto__` remain lossless.

TypeScript uses real export tokens, with native definition queries when lexical discovery cannot
read JSX or locate a declaration. Python uses ty's unique local identifier selections, including
direct assignments, functions and classes. Native targets in another cell or an external file,
alias clauses without a local identifier selection, and ambiguous reassignment targets have no
position. R uses its existing exported-assignment selection. Synthetic data, SQL and text exports
have no authored declaration position. A missing export position reveals the known whole cell,
never a guessed offset.

`built.valueExportsByCell` separately catalogs declared runtime value names. A dependency bundle
has the same catalogs in `valueExportsByModule`, addressed through its captured module identities.
Each catalog has `names` and `completeness: 'complete' | 'partial'`. Unresolved or ambiguous star
exports make it partial, so consumers must not infer that an unlisted name is absent. Type-only
declarations and definition positions are not runtime value catalogs. Names do not promise that
their values have run or can cross languages.
