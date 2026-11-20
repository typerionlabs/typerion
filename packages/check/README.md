# @typerionlabs/check

Checks a Typerion notebook file (`.typerion.md`) on your own machine. It reads the file, type-checks
its TypeScript and Python cells with the same checkers Typerion's editor uses, parses its R cells with
R's own parser, checks its text cells' formulas with the KaTeX a page draws them with, then prints
each problem with its cell and line. Run it after every edit, and fix what it reports before you
publish.

It runs no cell. It sends nothing to Typerion.

## Run it

No install is needed:

```sh
npx --yes @typerionlabs/check@latest notebook.typerion.md
npx --yes @typerionlabs/check@latest notebook.typerion.md --json
```

It needs Node 22 or later. `--help` prints the usage.

## Exit codes

| Code | Meaning                                                           |
| ---- | ----------------------------------------------------------------- |
| `0`  | No errors. Warnings, if any, are listed in the output.            |
| `1`  | One or more errors, listed in the output.                         |
| `2`  | The file couldn't be read or checked, or the arguments are wrong. |

## Output

One line per problem, in cell order, then a summary:

```text
count:1:14 error Type 'string' is not assignable to type 'number'.
total:4:14 error Type 'number' is not assignable to type 'string'.
2 problems in notebook.typerion.md.
```

Each line is `<place> <severity> <message>`. The place is one of three forms:

- **`<cell>:<line>:<column>`:** a problem inside a cell. `<cell>` is the cell's name, the `#id` on its
  fence, such as `count` in ` ```ts {#count} `. `<line>` and `<column>` count from 1, from the first
  line of that cell's source, not of the file. `<column>` counts UTF-16 code units, as the editor
  does, so an emoji counts as two. A problem with the cell as a whole has no line.
- **`<file>:<line>`:** a line of the file itself. Either the file can't be read past it, such as two
  cells with one name, and nothing else is checked until it's fixed, or a block there is in a cell's
  language with no name, such as ` ```python ` alone, so it reads as text and nothing checks or runs
  it. Name it, as in ` ```python {#name} `, to make it a cell.
- **`<file>`:** a problem with the notebook as a whole, with no line.

The severity is `error`, `warning` or `info`. The message is the editor's own wording for the same
problem. A message of several lines, such as TypeScript's chain of reasons, keeps its continuation
lines, each indented, so a line that starts with a space belongs to the problem above it. A clean
notebook prints `No problems in <file>.`

## `--json`

`--json` prints a JSON array instead, with one object per problem and `[]` for a clean notebook:

```json
[
  {
    "cell": "count",
    "line": 1,
    "column": 14,
    "severity": "error",
    "message": "Type 'string' is not assignable to type 'number'.",
    "language": "ts"
  }
]
```

| Field      | Type                                                     | Meaning                                                                                            |
| ---------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `cell`     | `string \| null`                                         | The cell's name. `null` for the file or the notebook as a whole.                                   |
| `line`     | `number \| null`                                         | 1-based, within the cell, or within the file when `cell` is `null`. `null` for a notebook problem. |
| `column`   | `number \| null`                                         | 1-based, within the line, in UTF-16 code units. `null` when there's no column.                     |
| `severity` | `"error" \| "warning" \| "info"`                         | Only an error fails the check.                                                                     |
| `message`  | `string`                                                 | The editor's wording.                                                                              |
| `language` | `"ts" \| "py" \| "data" \| "sql" \| "r" \| "md" \| null` | The cell's language. `null` when there's no cell.                                                  |

The exit code is the same as without `--json`.

## Standard constants

Imports from `typerion:math/constants`, `typerion:physics/constants` and
`typerion:astronomy/constants` are type-checked against their bundled numeric values, without a fetch.
Other notebooks remain unchecked as described below.

## Python cells

Each Python cell's type errors come from ty, Astral's Python type checker, in ty's words with its rule
in parentheses, such as
``shout:1:14 error Object of type `Literal["four"]` is not assignable to `int` (invalid-assignment)``.

A package with no types here, such as `numpy` without a locked wheel, is untyped rather than an
error, and so is a name a Python cell imports from a cell in another language. A cell's own
top-level `await` is fine, since a cell runs as an async body.

## R cells

Each R cell's syntax errors come from R's own parser, in R's own words, such as
`fit:1:12 error unexpected end of input`. R has no types to check.

For a notebook with R cells, it downloads webR's Node build once, about 21 MB, from jsDelivr's npm
mirror, and keeps it under `~/.cache/typerion-check/`. It checks each file against a SHA-256 the package
pins, every time it loads. A file that doesn't match stops the check with exit code `2` and names the
folder to delete. Offline before that first download, it checks everything else and prints
`R syntax not checked: offline.` on stderr.

## What it doesn't check

Each of these prints a notice on stderr, while stdout can still read `[]`. Read stderr too.

- **Imports of other notebooks,** such as `typerion:examples/stars`:
  `Not checked: imports typerion:examples/stars.` What such an import brings is untyped.
- **Diagrams,** Mermaid and Graphviz blocks in text cells: `Not checked: diagrams.`, once. A diagram that
  won't draw passes here, while the editor marks it and holds a publish until it's fixed.

## The network

It fetches the type declarations of the npm packages a notebook imports from esm.sh, as the editor does.
Offline, each import of a package whose types it couldn't fetch is a warning, not an error, and what the
package brings is untyped: `Couldn't fetch the types of '<package>', so its imports aren't type-checked.
Run again online to check them.` A package npm doesn't have is still an error. Everything else works
offline.

## License

MIT, for this package's own code. It bundles tsrs, a Rust port of TypeScript's checker, under
Apache-2.0, with its licence and `NOTICE` in `dist/vendor/tsrs/`. It also bundles ty's SDK and Wasm under
MIT, with its licence and exact source pin in `dist/vendor/ty/`. The npm packages in the JavaScript
bundle are credited with their licence texts in `dist/THIRD_PARTY_NOTICES.md`, with the HYG star data
the bundled `typerion:examples/stars` notebook carries, under CC BY-SA 4.0.

webR, which parses R cells, is GPL-3. It isn't bundled: it downloads separately into your cache, as
described under R cells.
