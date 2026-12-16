# @typerionlabs/check

Check a Typerion notebook file (`.typerion.md`) on your machine without running its cells. The command
reports TypeScript, Python and Lua type errors, R syntax errors, invalid formulas and file problems,
each with its cell and line.

This is a beta release. The command and its output may change before a stable release.

## Run it

With Node 22 or later:

```sh
npx --yes @typerionlabs/check@latest notebook.typerion.md --json
```

A clean check prints `[]`. Leave out `--json` for text output. `--help` prints usage, and `--version`
prints the package version.

A clean check doesn't prove the notebook runs. Open it in the editor and run its cells too.

## Read the output

For a notebook with this cell:

````markdown
```ts {#count}
export const count: number = 'four';
```
````

The JSON output is:

```json
[
  {
    "cell": "count",
    "line": 1,
    "column": 14,
    "severity": "error",
    "message": "Type 'string' is not assignable to type 'number'.",
    "language": "ts",
    "code": "ts2322"
  }
]
```

The same problem without `--json` reads:

```text
count:1:14 error Type 'string' is not assignable to type 'number'.
1 problem in notebook.typerion.md.
```

Each problem has these fields:

| Field      | Value                                                                            |
| ---------- | -------------------------------------------------------------------------------- |
| `cell`     | The cell's name, or `null` for a problem with the file or the whole notebook.    |
| `line`     | From 1 within the cell, or within the file when `cell` is `null`. May be `null`. |
| `column`   | From 1, in UTF-16 code units: an emoji takes two. May be `null`.                 |
| `severity` | `error`, `warning` or `info`.                                                    |
| `message`  | What's wrong, in words.                                                          |
| `language` | `ts`, `py`, `lua`, `data`, `sql`, `r`, `md` or `null`.                           |
| `code`     | The kind of problem. Codes are stable: match on `code`, not on the message.      |

A problem with a whole cell has no line or column, and one with the whole notebook has no line.

A checker's own problem keeps the checker's name for it:

| Code                                                   | Checker                 |
| ------------------------------------------------------ | ----------------------- |
| `ts` and a number, such as `ts2322`                    | TypeScript              |
| `ty-` and a rule name, such as `ty-invalid-assignment` | ty, which checks Python |
| `lua-` and a name, such as `lua-param-type-mismatch`   | Lua's analyzer          |

Every other code is one of these:

| Problems with      | Codes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The file           | `nul-byte`, `missing-front-matter`, `front-matter-not-yaml`, `front-matter-not-mapping`, `missing-version`, `newer-version`, `invalid-front-matter-field`, `reserved-front-matter-key`, `unknown-preview-cell`, `invalid-cell-name`, `duplicate-cell-name`, `unknown-cell-language`, `unclosed-fence`, `invalid-read-part`, `csv-unclosed-quote`, `csv-row-length`, `invalid-column-name`, `invalid-column-type`, `invalid-result-column`, `invalid-shared-name`, `companion-without-cell`, `lock-not-toml`, `invalid-lock-entry`, `unnamed-cell-fence`, `repeated-closing-block`, `unread-lock-fence` |
| Cells and imports  | `cell-import-invalid`, `generated-code-bug`, `import-from-below`, `invalid-shared-type`, `live-value-statement`, `missing-html-view`, `reserved-name`, `second-face`, `typescript-cell-code-import`, `typescript-code-import`, `unimportable-name`                                                                                                                                                                                                                                                                                                                                                     |
| Text cells         | `formula-unreadable`, `text-fragment-link`, `text-reference`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Data cells         | `data-header`, `data-key`, `data-misfit`, `data-number-as-text`, `data-shape`, `data-temporal-kind`, `data-unknown-column`                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Imported notebooks | `dependency-failed`, `notebook-hash-mismatch`, `notebook-import-cycle`, `notebook-import-lock`, `notebook-import-missing`, `notebook-import-private`, `notebook-import-removed`, `notebook-import-unknown`, `notebook-import-unpinned`, `notebook-package-conflict`, `notebook-package-unpinned`, `notebook-snapshot-invalid`, `notebook-source-invalid`                                                                                                                                                                                                                                               |
| npm packages       | `package-missing`, `package-types-truncated`, `package-unreachable`, `package-untyped`, `unsupported-import`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Python             | `py-notebook-magic`, `py-unshared`, `pypi-network`, `pypi-missing-project`, `pypi-missing-release`, `pypi-unsupported-wheel`, `pypi-integrity`, `pypi-module-mismatch`, `pypi-invalid-wheel`, `pypi-invalid-metadata`, `pypi-unlocked`, `pypi-resolution`, `pypi-source-limit`, `pypi-version-conflict`, `pypi-invalid-pin`                                                                                                                                                                                                                                                                            |
| LuaRocks packages  | `luarocks-network`, `luarocks-package`, `luarocks-provider`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| R                  | `r-syntax-error`, `r-unimported`, `r-unshared`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| SQL                | `sql-capability`, `sql-table`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The check itself   | `check-failed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Text output indents continuation lines under the problem they belong to.

Read stderr too. It names any check that was skipped, even when stdout is `[]`.

## Exit codes

| Code | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| `0`  | No errors. Warnings and informational problems may still be present. |
| `1`  | One or more errors are listed in the output.                         |
| `2`  | The file could not be read or checked, or the arguments are wrong.   |

## What it checks

The command runs no cell and sends nothing to Typerion. It can't catch a runtime exception or tell
whether a chart draws correctly.

- **TypeScript** cells are type-checked, including imported npm packages' declarations.
- **Python** cells are checked with ty. Declarations for pandas (pandas-stubs `3.0.5.260914`) and NumPy
  `2.4.6` catch API mistakes and wrong dtype arguments, the same as in the editor. They don't know a
  DataFrame's columns or an array's shape, and some invalid keyword arguments get through. A PyPI
  package outside Pyodide's catalog needs its exact pin and resolved wheel metadata in the notebook's
  lock. The command doesn't resolve a new lock.
- **Lua** cells are type-checked with EmmyLua's analyzer.
- **R** cells are checked for syntax, not types. If the parser can't download, R stays unchecked and
  stderr says why, such as `R syntax not checked: offline.`
- **SQL** cells are checked for cell references, exported values and table types, not query syntax or
  DuckDB binding. Extension commands, Parquet scans and extension functions the bundled DuckDB engine
  lacks are flagged. The engine probes the catalog with constants only, never with the notebook's
  expressions or file readers. JSON and CSV reading stay available, including the notebook's own files.
- **Imports** of bundled constants and library notebooks are checked. Other notebook imports print a
  notice such as `Not checked: imports typerion:examples/missing.` and their values stay untyped.
- **Links** in text cells to a `#fragment` warn when no heading or anchor in the notebook matches, with a
  suggestion when one target differs only by case, punctuation or a repeat suffix. The editor doesn't
  show these warnings. Heading ids come from authored expressions and TeX, not live values, and live
  link destinations aren't checked.
- **Diagrams** in Mermaid and Graphviz aren't checked. A notebook with one prints `Not checked: diagrams.`

## Network and cache

The cache folder depends on the operating system:

| System  | Cache folder                                |
| ------- | ------------------------------------------- |
| macOS   | `~/Library/Caches/typerion-check`           |
| Windows | `<home>\AppData\Local\typerion-check\Cache` |
| Other   | `~/.cache/typerion-check`                   |

`--cache-dir <path>` sets another, relative to the working directory. If the folder can't be created or
written, the command exits with code `2` and names it. No environment variable changes the cache.

**npm declarations** come from esm.sh and are cached under `npm-types/`, keyed by request method and URL.
Each response and redirect keeps its own `Cache-Control` lifetime, less its age. A range or unpinned
import doesn't inherit the resolved version's lifetime: esm.sh's range redirects expire after 600
seconds, while pinned declarations can stay fresh for a year. Entries are written atomically and
checked against a SHA-256 hash before use, and a corrupt entry is fetched again. Each run first removes
entries unread for 90 days. A repeat check works offline while its entries are fresh. If a declaration
can't be fetched, its imports stay untyped and the check warns. A package missing from npm is an error.

**webR**, which parses R cells, downloads once from jsDelivr into `webr-<version>/`, about 21 MB. It
isn't bundled in this package. The command checks its pinned SHA-256 hashes on every load and removes
any other `webr-*` folder. On a hash mismatch it exits with code `2` and names the folder to delete.

**Python declarations** for pandas and NumPy ship in this package. Their sources, hashes, extraction
rules and licenses are in `dist/vendor/python-types/`.

## Report a problem

[Open an issue](https://github.com/typerionlabs/typerion/issues) with the command, package version,
Node version, stdout, stderr and a small `.typerion.md` example that reproduces the problem.
Remove private data before sharing the file.

## License

Apache-2.0 for this package's own code. See `LICENSE` and `NOTICE` in the package.
Bundled components retain their licenses:

| Component                                       | License                                                | License and attribution shipped in the package                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| tsrs checker and SDK                            | Apache-2.0                                             | `dist/vendor/tsrs/LICENSE` and `dist/vendor/tsrs/NOTICE`                                                                       |
| ty SDK and Wasm                                 | MIT                                                    | `dist/vendor/ty/LICENSE`, including incorporated-source notices. `COMMIT` and `SOURCE` in the same folder identify the source. |
| pandas-stubs and NumPy type/source declarations | BSD-3-Clause and permissive component licenses         | `dist/vendor/python-types/LICENSES` and `dist/vendor/python-types/SOURCE`                                                      |
| DuckDB Wasm engine                              | MIT and permissive component licenses                  | Full engine and component notices in `dist/THIRD_PARTY_NOTICES.md`                                                             |
| EmmyLua analyzer and Wasm                       | MIT and permissive component licenses                  | `dist/vendor/emmylua/LICENSE` and `dist/vendor/emmylua/LICENSES`. `SOURCE` in the same folder identifies the source.           |
| JavaScript dependencies listed below            | MIT, Apache-2.0, 0BSD, BSD-2-Clause, BSD-3-Clause, ISC | Full license texts in `dist/THIRD_PARTY_NOTICES.md`                                                                            |
| HYG 4.0 star data in `typerion:examples/stars`  | CC BY-SA 4.0                                           | Attribution and license link in `dist/THIRD_PARTY_NOTICES.md`                                                                  |

There are no external production package dependencies. The JavaScript bundle includes these npm
packages, checked against their manifests and shipped license texts:

| License      | Bundled npm packages                                                                                                                                                                                                                                                                                                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MIT          | `@duckdb/duckdb-wasm@1.32.0`, `@lezer/common@1.5.5`, `@lezer/highlight@1.2.5`, `@lezer/javascript@1.5.6`, `@lezer/lr@1.4.12`, `@lezer/python@1.1.19`, `acorn@8.19.0`, `es-module-lexer@3.0.4`, `fflate@0.8.3`, `katex@0.19.1`, `ky@2.2.0`, `linkify-it@6.1.0`, `luaparse@0.3.1`, `markdown-it@15.0.3`, `mdurl@2.1.0`, `punycode.js@2.3.1`, `uc.micro@3.0.0`, `valibot@1.5.0` |
| BSD-2-Clause | `entities@8.1.0`                                                                                                                                                                                                                                                                                                                                                             |
| BSD-3-Clause | `smol-toml@1.9.1`                                                                                                                                                                                                                                                                                                                                                            |
| ISC          | `yaml@2.9.1`                                                                                                                                                                                                                                                                                                                                                                 |
| Apache-2.0   | `apache-arrow@17.0.0`, `flatbuffers@24.12.23`                                                                                                                                                                                                                                                                                                                                |
| 0BSD         | `tslib@2.9.1`                                                                                                                                                                                                                                                                                                                                                                |

No GPL code is bundled. webR, which parses R cells, is GPL-3. It downloads separately into your
cache, as [Network and cache](#network-and-cache) describes.
