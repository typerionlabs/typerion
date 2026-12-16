# @typerionlabs/run

Run every cell of a Typerion notebook file (`.typerion.md`) in headless Chromium on your own machine,
and see how each one ended: its error, its logs, its values and what it shows. The command checks the
file first, as `@typerionlabs/check` does, and runs nothing if that finds an error.

Nothing is sent to Typerion. The sandbox pages are served on your machine's loopback, and Python
(Pyodide), R (webR), SQL (DuckDB) and npm packages load from their public CDNs.

## Run it

This package is private to the repository and isn't on npm. With Node 22 or later, from the repository
root after `bun install`:

```sh
bun run --cwd packages/run build
node packages/run/dist/cli.js notebook.typerion.md
node packages/run/dist/cli.js notebook.typerion.md --json
node packages/run/dist/cli.js notebook.typerion.md --timeout=600
```

`--timeout` bounds the whole run in seconds, 300 by default. `--help` prints usage. A notebook's first
Python or R run downloads its runtime, and later runs keep it in a browser cache.

## The browser

The command uses Google Chrome when it's installed, and otherwise Playwright's Chromium headless
shell, which must match the pinned Playwright version. With neither, it exits with code `2` and says how
to get one.

## Exit codes

| Code | Meaning                                                                                |
| ---- | -------------------------------------------------------------------------------------- |
| `0`  | Every cell finished.                                                                   |
| `1`  | The notebook has an error, so nothing ran, or a cell failed, was skipped or timed out. |
| `2`  | The file couldn't be read, the arguments are wrong, or no browser could start.         |

## Output

One line per cell, then a summary:

```text
load finished in 12 ms
fit failed: ModuleNotFoundError: No module named 'sklearn'
plot skipped, since fit didn't finish
1 of 3 cells finished in notebook.typerion.md.
```

Warnings come first, in the same form as `@typerionlabs/check`. A notebook with an error prints its
problems the same way, then `Nothing ran.`

## `--json`

```json
{
  "notebook": "notebook.typerion.md",
  "ok": false,
  "durationMs": 4120,
  "problems": [],
  "cells": [
    {
      "name": "fit",
      "language": "py",
      "status": "failed",
      "durationMs": 3100,
      "error": "ModuleNotFoundError: No module named 'sklearn'",
      "missingPackage": {"ecosystem": "python", "name": "sklearn"},
      "blockedBy": null,
      "logs": [{"level": "warn", "text": "…"}],
      "logsOmitted": 0,
      "values": [],
      "display": null
    }
  ],
  "uncaught": [],
  "refusedHosts": []
}
```

| Field                    | Meaning                                                                                                                                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ok`                     | Every cell finished, with no error and nothing thrown outside a cell.                                                                                                                                                  |
| `problems`               | The check's problems, in `@typerionlabs/check`'s form. With an error among them, `cells` is empty.                                                                                                                     |
| `cells[].status`         | `finished`, `failed`, `skipped`, `timed-out` (still running when time ran out) or `not-run`.                                                                                                                           |
| `cells[].error`          | A failed cell's error, in its language's words.                                                                                                                                                                        |
| `cells[].missingPackage` | The package a failed cell couldn't load or install, `{ecosystem, name}`: `npm`, `python` (the module as the code imports it, which may differ from the name to install) or `cran`. `null` when the failure names none. |
| `cells[].blockedBy`      | For a skipped cell, the cell above it that didn't finish.                                                                                                                                                              |
| `cells[].logs`           | What the cell logged, `{level, text}`, newest last. `logsOmitted` counts older entries left out.                                                                                                                       |
| `cells[].values`         | Each export's preview, `{name, preview}`, as the editor's inspector first shows it.                                                                                                                                    |
| `cells[].display`        | The kind of figure the cell shows: `vega-lite`, `svg` or `table`.                                                                                                                                                      |
| `uncaught`               | Errors thrown outside any cell.                                                                                                                                                                                        |
| `refusedHosts`           | Hosts whose requests the run refused, `{host, reason}`: `local-address` for this machine or its network, `unresolved` for a name that didn't resolve.                                                                  |

## What a run can reach

A notebook's code reaches the web as it does in Typerion. It can't reach your machine or your local
network, over `fetch` or a WebSocket, by address, by a `localhost` name, or by a public name that
resolves to such an address. Each run starts with no cookies.

A name your system can't resolve within 5 seconds is refused for the rest of the run. On a network that
reaches the web only through a proxy, a notebook's requests fail. The cell sees a network error, and
`refusedHosts` lists each refused host and why.

The block is best-effort. It doesn't yet cover:

- a public address that redirects to a local one
- a WebSocket opened from a worker
- a name whose answer changes between the run's lookup and the browser's
- any request a shared worker makes

## What it doesn't do

- **Interaction:** controls keep their default values, and nothing is clicked or dragged.
- **Your data files:** a notebook reads the library's own data, but no file of yours.
- **Other authors' notebooks:** it imports only the library's notebooks.

## Reader recording

The `./record` export records a reader page's first render. It reads a chart's shipped fonts
from inside its display frame. Those requests keep the supplied browser context's routing policy,
including a recorder's restricted network. Don't fetch recording assets with Playwright's
`APIRequestContext`, which bypasses that routing.

The first capture with text snapshots both shipped faces. Fresh proof documents on that isolated
painter page reuse those bytes, including the fonts embedded in the saved picture. The page-local
routes are removed when capture ends. Every appearance and width still gets a fresh drawing document
and the same first, live and settled geometry checks.

Preview cards use the displayed recorded image while a view's live frame is dormant.

## Licenses

Apache-2.0. The TypeScript (tsrs, Apache-2.0), Python (ty, MIT) and Lua (EmmyLua, MIT) checkers ship
beside the bundle with their licenses. Pyodide (MPL-2.0), webR (GPL-3.0) and DuckDB-WASM (MIT) load
from their CDNs when a notebook runs, and aren't part of this package.

The bundled `typerion:examples/stars` notebook carries data, not code: stars adapted from the
[HYG Database](https://codeberg.org/astronexus/hyg) by David Nash, under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
