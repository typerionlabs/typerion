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

A clean check prints `[]`. Leave out `--json` for text output. A clean check doesn't prove the
notebook runs.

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

Without `--json`:

```text
count:1:14 error Type 'string' is not assignable to type 'number'.
1 problem in notebook.typerion.md.
```

Each problem has `cell`, `line`, `column`, `severity` (`error`, `warning` or `info`), `message`,
`language` and `code`. Lines and columns count from 1 within the cell, and columns count UTF-16 code units. `cell` is `null` for a problem
with the file or the whole notebook. Match on `code`, which is stable, not on the message.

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

Read stderr too. It names any check that was skipped, even when stdout is `[]`.

## Exit codes

| Code | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| `0`  | No errors. Warnings and informational problems may still be present. |
| `1`  | One or more errors are listed in the output.                         |
| `2`  | The file could not be read or checked, or the arguments are wrong.   |

## What it checks

The command runs no cell and sends nothing to Typerion.

- **TypeScript, Python and Lua** cells are type-checked, Python with ty and declarations for pandas
  and NumPy. A PyPI package outside Pyodide's catalog must already be locked in the notebook.
- **R** cells are checked for syntax only. Offline, R stays unchecked and stderr says why.
- **SQL** cells are checked for cell references and table types, and for extensions the bundled DuckDB
  lacks, not for query syntax.
- **Library imports** are checked. Other notebook imports, and Mermaid and Graphviz diagrams, print a
  `Not checked:` notice on stderr.

## Network and cache

The command downloads imported npm packages' declarations from esm.sh, and webR (about 21 MB) once to
parse R cells. It caches both, checked against SHA-256 hashes, and works offline once they're cached.

| System  | Cache folder                                |
| ------- | ------------------------------------------- |
| macOS   | `~/Library/Caches/typerion-check`           |
| Windows | `<home>\AppData\Local\typerion-check\Cache` |
| Other   | `~/.cache/typerion-check`                   |

`--cache-dir <path>` sets another folder.

## Report a problem

[Open an issue](https://github.com/typerionlabs/typerion/issues) with the command, package and Node
versions, stdout, stderr and a small `.typerion.md` file that shows the problem.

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
