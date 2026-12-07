# @typerionlabs/check

Check a `.typerion.md` notebook file on your machine without running its cells.
The command reports TypeScript, Python and Lua type errors, R syntax errors, invalid formulas and
file problems with their cell and source location.

This is a beta release. The command and output may change before a stable release.

## Run it

For an npm release, use Node 22 or later:

```sh
npx --yes @typerionlabs/check@latest notebook.typerion.md --json
```

`npx` downloads the package without adding it to your project. Run the check after editing a notebook.
A clean check prints `[]`. Fix errors before handing the file over, then open it in the editor and
run its cells. A clean check cannot establish that the notebook runs correctly.

Omit `--json` for text output. `--help` prints usage. `--version` prints the package version.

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

Locations start at 1 within the named cell, not within the notebook file. Columns count UTF-16 code
units, so an emoji takes two. A cell-wide problem has no line or column.
When `cell` is `null`, a line refers to the file itself. A notebook-wide problem has no line.

Each JSON object has `cell`, `line`, `column`, `severity`, `message`, `language` and `code`.
Locations and language may be `null`. Severity is `error`, `warning` or `info`.
Language is `ts`, `py`, `lua`, `data`, `sql`, `r`, `md` or `null`.
`code` names the kind of problem. Codes are stable, so match on `code` rather than on the message.

A checker's own problem keeps the checker's name for it:

| Code                                                   | Checker                 |
| ------------------------------------------------------ | ----------------------- |
| `ts` and a number, such as `ts2322`                    | TypeScript              |
| `ty-` and a rule name, such as `ty-invalid-assignment` | ty, which checks Python |
| `lua-` and a name, such as `lua-param-type-mismatch`   | Lua's analyzer          |

Every other code is one of these:

| Problems with                                                            | Codes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The file                                                                 | `nul-byte`, `missing-front-matter`, `front-matter-not-yaml`, `front-matter-not-mapping`, `missing-version`, `newer-version`, `invalid-front-matter-field`, `reserved-front-matter-key`, `unknown-preview-cell`, `invalid-cell-name`, `duplicate-cell-name`, `unknown-cell-language`, `unclosed-fence`, `invalid-read-part`, `csv-unclosed-quote`, `csv-row-length`, `invalid-column-name`, `invalid-column-type`, `invalid-result-column`, `invalid-shared-name`, `companion-without-cell`, `lock-not-toml`, `invalid-lock-entry`, `unnamed-cell-fence`, `repeated-closing-block`, `unread-lock-fence` |
| Cells and imports                                                        | `cell-import-invalid`, `generated-code-bug`, `import-from-below`, `invalid-shared-type`, `live-value-statement`, `missing-html-view`, `reserved-name`, `second-face`, `typescript-cell-code-import`, `typescript-code-import`, `unimportable-name`                                                                                                                                                                                                                                                                                                                                                     |
| Text cells                                                               | `formula-unreadable`, `text-fragment-link`, `text-reference`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Data cells                                                               | `data-header`, `data-key`, `data-misfit`, `data-number-as-text`, `data-shape`, `data-temporal-kind`, `data-unknown-column`                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Imported notebooks                                                       | `dependency-failed`, `notebook-hash-mismatch`, `notebook-import-cycle`, `notebook-import-lock`, `notebook-import-missing`, `notebook-import-private`, `notebook-import-removed`, `notebook-import-unknown`, `notebook-import-unpinned`, `notebook-package-conflict`, `notebook-package-unpinned`, `notebook-snapshot-invalid`, `notebook-source-invalid`                                                                                                                                                                                                                                               |
| npm packages                                                             | `package-missing`, `package-types-truncated`, `package-unreachable`, `package-untyped`, `unsupported-import`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Python                                                                   | `py-notebook-magic`, `py-unshared`, `pypi-network`, `pypi-missing-project`, `pypi-missing-release`, `pypi-unsupported-wheel`, `pypi-integrity`, `pypi-module-mismatch`, `pypi-invalid-wheel`, `pypi-invalid-metadata`, `pypi-unlocked`, `pypi-resolution`, `pypi-source-limit`, `pypi-version-conflict`, `pypi-invalid-pin`                                                                                                                                                                                                                                                                            |
| LuaRocks packages                                                        | `luarocks-network`, `luarocks-package`, `luarocks-provider`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| R                                                                        | `r-syntax-error`, `r-unimported`, `r-unshared`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| SQL                                                                      | `sql-capability`, `sql-table`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| The check itself                                                         | `check-failed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Text output indents continuation lines under the problem they belong to. |

Read stderr too. It names checks that were skipped, even when stdout is `[]`.

## Exit codes

| Code | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| `0`  | No errors. Warnings and informational problems may still be present. |
| `1`  | One or more errors are listed in the output.                         |
| `2`  | The file could not be read or checked, or the arguments are wrong.   |

## Coverage and limits

The command runs no cell and sends nothing to Typerion. It cannot catch a runtime exception or prove
that a chart draws correctly.

SQL checks flag extension commands and Parquet scans before execution.
The bundled DuckDB engine identifies unavailable extension functions using constant-only catalog
probes, never authored expressions or file readers. JSON and CSV reading remain available, including
registered notebook files. Other SQL syntax, binding and runtime errors still need the editor or a run.

- Bundled constants and library notebook imports are checked. Imports outside the bundled library
  print a notice such as `Not checked: imports typerion:examples/missing.` Their imported values
  remain untyped.
- Mermaid and Graphviz diagrams are not checked. A notebook containing them prints
  `Not checked: diagrams.` Check them in the editor.
- Fragment-only links in text cells warn when no heading or anchor matches in the notebook, with a
  suggestion when exactly one target differs by case, punctuation or a repeat suffix.
  These warnings do not appear in the editor.
  Heading ids use authored expressions and TeX, not changing live values, and live link destinations
  stay unchecked.
- Python uses ty's diagnostics. A PyPI package outside Pyodide's catalog needs its exact pin and
  resolved wheel metadata in the notebook lock. This command does not resolve a new PyPI lock.
- Python checks use pandas-stubs `3.0.5.260914` and NumPy `2.4.6` declarations.
  The pack checks for pandas API mistakes and NumPy dtype arguments without executing cells.
  These cover public APIs, not actual DataFrame column names or array shapes.
  Some invalid keyword arguments remain undetected.
  The browser editor uses the same scientific type pack.
- R is checked for syntax, not types. If its parser cannot download, R remains unchecked and stderr
  explains why, such as `R syntax not checked: offline.`
- SQL checks cell references, exported values and table types, not query syntax or DuckDB binding.

## Network and cache

The cache root follows the operating system:

| System  | Cache root                                  |
| ------- | ------------------------------------------- |
| macOS   | `~/Library/Caches/typerion-check`           |
| Windows | `<home>\AppData\Local\typerion-check\Cache` |
| Other   | `~/.cache/typerion-check`                   |

Use `--cache-dir <path>` to override it. Relative paths resolve against the working directory.
A folder that cannot be created or written exits with code `2` and names the path.
The checker does not read environment variables to choose its cache.

Imported npm packages' declarations and resolution headers stay under `npm-types/`, keyed by
request method and URL, including the package version and file. Each response and redirect keeps
its own `Cache-Control` lifetime, reduced by its age. A ranged or unpinned import does not inherit
the resolved version's immutable lifetime. For example, esm.sh's range redirects expire after
600 seconds, while pinned declarations can remain fresh for a year.

Entries are written atomically and checked against a SHA-256 hash before use. Corrupt entries are
refetched. Entries not read for 90 days are removed once at startup. A repeated check needs no
esm.sh requests and works offline while all its entries are fresh. If a declaration cannot be
fetched, its imports remain untyped and the check reports a warning. A package missing from npm
is an error.

For R cells, the checker downloads webR's Node build from jsDelivr once, about 21 MB, into
`webr-<version>/` under the cache root. It verifies the pinned SHA-256 hashes on every load, then
removes other `webr-*` directories there. Cleanup failures are ignored. A hash mismatch exits
with code `2` and names the folder to delete before trying again. webR is downloaded separately,
not bundled in this package.

The scientific type pack ships in this package and is read only when a Python import needs it.
Its source versions, hashes, extraction rules and licenses are in `dist/vendor/python-types/`.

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
cache, as described under Network and cache.
