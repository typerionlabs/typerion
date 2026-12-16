# @typerionlabs/run

Run every cell of a notebook file in headless Chromium and see how each one ended: its error, logs,
values and figure. The command checks the file first, as `@typerionlabs/check` does, and runs nothing
if that finds an error. Nothing is sent to Typerion.

The package is private. Its `./record` export records a reader page's first render. Recording
fetches fonts through the browser context's routing, never Playwright's `APIRequestContext`, which
bypasses it.

## Run it

With Node 22 or later, from the repository root after `bun install`:

```sh
bun run --cwd packages/run build
node packages/run/dist/cli.js notebook.typerion.md --json
```

`--timeout=<seconds>` bounds the whole run, 300 by default. The command uses Google Chrome when it's
installed, and otherwise Playwright's Chromium headless shell.

```text
load finished in 12 ms
fit failed: ModuleNotFoundError: No module named 'sklearn'
plot skipped, since fit didn't finish
1 of 3 cells finished in notebook.typerion.md.
```

With `--json`, each cell reports its `status` (`finished`, `failed`, `skipped`, `timed-out` or
`not-run`), `error`, `missingPackage`, `blockedBy`, `logs`, `values` and `display`. `runReport.ts`
defines the full shape.

| Exit code | Meaning                                                                    |
| --------- | -------------------------------------------------------------------------- |
| `0`       | Every cell finished.                                                       |
| `1`       | The check found an error, or a cell failed, was skipped or timed out.      |
| `2`       | The file couldn't be read, the arguments are wrong, or no browser started. |

## Limits

- A notebook can't reach your machine or local network, by address or by a name that resolves to one.
  `refusedHosts` lists each refused host. The block is best-effort: it misses redirects to a local
  address, WebSockets from workers, shared workers, and a DNS answer that changes mid-run.
- Controls keep their defaults, and nothing is clicked.
- A notebook reads only the library's data, and imports only library notebooks.

## Licenses

Apache-2.0. The TypeScript (tsrs, Apache-2.0), Python (ty, MIT) and Lua (EmmyLua, MIT) checkers ship
beside the bundle with their licenses. Pyodide (MPL-2.0), webR (GPL-3.0) and DuckDB-WASM (MIT) load
from their CDNs when a notebook runs, and aren't part of this package.

The bundled `typerion:examples/stars` notebook carries data, not code: stars adapted from the
[HYG Database](https://codeberg.org/astronexus/hyg) by David Nash, under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
