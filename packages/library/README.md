# @typerionlabs/library

The built-in library: the constants catalog, the example notebooks, and the author guide. Notebooks
import from it by address:

```ts
import {GRAVITATIONAL_CONSTANT} from 'typerion:constants/physics';
import {stars} from 'typerion:examples/stars';
```

The local app and both CLIs resolve these addresses with `createLibraryResolver()`. Every library
notebook can be imported by its address. Any other `typerion:` address stays the compiler's named
error. See [compiler contracts](../../docs/compiler.md) for import resolution and
[runtime recording](../../docs/runtime.md#recording) for saved output.

## Constants

The catalog holds 47 constants in `src/data/constants/`, with their sources, TypeScript bindings,
Python stubs and Markdown. An import is a plain number in every language.

- A published constant keeps its address, name, meaning and unit. Its value may follow an official
  revision, with updated provenance.
- Each entry records `status.kind`: `mathematical`, `defined`, `nominal`, `derived` or `measured`. A
  measured entry needs `status.uncertainty`, and a derived one `status.expression`. An exact entry
  can't carry an uncertainty.
- `provenance` records the source edition, entry and decimal text. Offline source checks use the dated
  CODATA and OEIS excerpts in `src/data/constants/sources/`.

## Notebooks

The notebooks live in `src/notebooks/`, and `src/notebookCatalog.ts` sorts them into Examples, Learn
and Constants. Every address keeps its `examples/` workspace, and a moved notebook's old address
redirects. Python and R cells in an imported notebook read core's built-in data, never the importing
notebook's files.

`@typerionlabs/library/addresses` exports `LIBRARY_ADDRESSES`, every notebook and constants address,
without loading any notebook or data.

## The guide

`@typerionlabs/library/guide` holds the author guide, one Markdown file per topic in `src/guide/`.
`readGuideTopic(id)` returns a topic byte for byte. The local app serves each at `/guide/<id>.md`.

- A topic's id is its permanent address.
- A topic is plain Markdown with no templating.
- Every whole notebook a topic shows must pass the checker. `packages/check`'s
  `guideExamples.test.ts` enforces it.

## Writing library notebooks

- An article opens with its subject, not with the fact that it's a notebook. A tutorial opens with the
  task and a first action with a visible result.
- A title names the subject. A summary adds a promise rather than repeating the title.
- Use American spelling. Keep exact values, units, sources, uncertainty and citations. Backtick
  identifiers, and use exact control labels.
- An editorial change keeps behavior, data, outputs, cell names, order and locks.
- After a change, rebuild and re-record the notebook and its importers, then look at the real reader.
  A matching build hash alone doesn't prove a saved picture is current.
