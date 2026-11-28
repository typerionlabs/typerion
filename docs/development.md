# Development and testing

Local servers, test ports and dependency caches. Start with the [quick start](../README.md#quick-start) for installation and the local app.

## Validation scope

In a session, run the static checks and only the test files you added or edited, plus existing files
that directly exercise the same component. Use one browser unless the change concerns another.
CI owns the full run when a change reaches `main`. A CI failure gets a separate fix.
Run wider in a session only for dependencies, the lockfile, root config or shared tooling, with
`bun run test`.

The dependency graph explains the wider coverage: `runtime` consumes `ui` and `compiler`.
`editor` and both apps consume `runtime`'s built pages, so those consumers belong in CI's full run,
even when a local change needs only a component's tests.

## Full-run reference

These commands describe the whole set for CI or a deliberate full-run operation, not routine
session validation. Run each command to completion before starting the next.

| Command                                      | Coverage                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `bun run check`                              | Workspace type checking, formatting and lint.                                                                                  |
| `bun run comment-fmt:check`                  | Comment formatting.                                                                                                            |
| `bun run test`                               | Every workspace's `test` script, including logic, browser-mode components and repository tooling.                              |
| `bun run e2e`                                | The local app's functional end-to-end suites against the dev server and production builds, in each configured browser project. |
| `bun run --cwd apps/local e2e:runtime-files` | Runtime-file behavior in persistent browser profiles.                                                                          |
| `bun run test:timing`                        | Wall-clock budgets, run serially and excluded from functional suites.                                                          |
| `bun run fallow:audit`                       | Dead code, duplicates and complexity, with zero findings.                                                                      |

The hosted app has its own unit, browser, boundary and end-to-end commands. Run those from its
checkout using its development reference. Core's `bun run test` and `bun run e2e` do not run hosted
app suites. Together, the two repositories' CI runs cover both apps and their configured browsers.

Browser suites need Playwright's installed browsers and the dependency cache described below.
See the [script reference](scripts.md) for individual commands and the sections below for browser
coverage, ports and cache setup.

## Test servers

| Server                  | Setting                      | Default ports   |
| ----------------------- | ---------------------------- | --------------- |
| Runtime API             | `TYPERION_RUNTIME_TEST_PORT` | 63316           |
| Editor page and sandbox | `TYPERION_EDITOR_TEST_PORT`  | 63317 and 63318 |
| Python package API      | `TYPERION_PYTHON_TEST_PORT`  | 63319           |
| E2e app and sandbox     | `TYPERION_E2E_PORT`          | 5390 and 5391   |

Set the value before running the package's named test script. Unset or empty values keep the
defaults. A value must be a decimal whole number from 1024 through 65535. A page paired with a
sandbox leaves the next port free, so its base is at most 65534. Invalid values fail as the
configuration loads and name the variable.

```sh
TYPERION_RUNTIME_TEST_PORT=63616 bun run --cwd packages/runtime test
TYPERION_EDITOR_TEST_PORT=63617 bun run --cwd packages/editor test
TYPERION_PYTHON_TEST_PORT=63619 bun run --cwd packages/python test
```

Runtime builds stage beside `dist/sandbox`, then atomically replace assets before publishing HTML.
Older assets remain until the generated `dist/sandbox` directory is removed for a clean build.
Editor browser tests reuse current sandbox pages and rebuild them when runtime build inputs change or
a sandbox page is missing.

`ui` and editor touch tests, `*.touch.test.ts(x)`, run in a `chromium-touch` instance that is a
touch screen from its first page. On Linux, a page switched to touch partway never gets a fine
pointer back.
The editor's field checks render real controls, including text and numeric column filters, and
require at least 16 px text on coarse pointers to prevent Safari's field-focus zoom.

Editor tests run in Chromium. `NotebookMenu.test.tsx` also runs in WebKit to guard real-click user
activation and browser clipboard writes. `DataTable.test.tsx` also runs in WebKit: first pick and
Clear keep small and paged tables the same height at 320 and 390 px, and the complete table controls
fit 320 px without selection adding horizontal scroll. Chromium grants only `clipboard-write`.
WebKit receives no permission grants. Automation does not prove real Safari's clipboard, popup or
share-sheet permissions.

`DisplayFrame.test.tsx`, `cellRuntimeView.test.tsx` and `ChartData.test.tsx` also run in WebKit for
sandbox-frame gestures, focus and chart footers. `chartZoom.spec.ts` proves Vega-Lite, Plotly and
Matplotlib zoom in Chromium and WebKit. `chartGestures.touch.spec.ts` proves phone scrolling,
held brushing, pinch zoom, hints and reset through the real language lanes.
The reader's recording regression checks that a figure draw failure remains a failed-cell fact with an
error string, without pinning the message's wording or punctuation.
`CellEditor.browser.test.tsx`, `lib/nearScreen.test.ts` and `NotebookArticle.browser.test.tsx` also run
in WebKit for deferred editor focus and near-screen admission.

`ui` tests run in Chromium. `recipes/button.test.tsx` also runs in WebKit, where a truncating button's
label must keep its first letters once it overflows.

E2e startup opens a disposable draft before timed cases, so cold dev-server compilation does not consume
their assertion time. Each case still starts with its own browser storage.
Page actions time out after 30 seconds, independently of longer language-startup test budgets.

E2e source replacements select all with `ControlOrMeta+A` before `keyboard.insertText()`, so CodeMirror
receives the selection change. Playwright's `fill()` can insert beside its existing source instead.
Editor source assertions read CodeMirror's document, so placeholder text never counts as notebook code.

`runScheduling.spec.ts` runs only on desktop Chromium, with real Python and R lanes. It checks
non-reader progress, newer-run replacement, coherent diamond reads and rapid three-language slider moves.

Package recovery tests check the failed package and source, the refusal reason, and a successful retry.
Compiler diagnostics render backticked identifiers as code, while runtime error strings retain the
backticks. Assertions check the relevant diagnostic content without pinning its punctuation.

`chartDetails.spec.ts` covers native Python and R Sankey bands and node names, Matplotlib contour
range controls, and heat-map details that stay open between cells and close when the pointer leaves.
It runs on desktop Chromium, phone Chromium and WebKit. A contour's diagonal mouse drag, or held
touch drag on a phone, updates both axes without applying the sliders' direction rule.
The host relays a mouse's exit when the sandbox document misses its leave event.

`graphics.spec.ts` moves the shared slider and compares rendered pixels for Canvas 2D, SVG, PixiJS
and three.js. Its chart matrix checks pixels and current mark details for Vega-Lite, Observable Plot,
Matplotlib, Altair, Python and R Plotly, ggplot2, base R and lattice on the same three projects.
The ring baseline waits for consecutive identical captures before any input, so late code layout
cannot turn a clipped viewport edge into a redraw failure. Repaint and restoration remain pixel-exact.

Editor tests admit the installed KaTeX fonts even when dependencies are hoisted outside the workspace.
The general filesystem restriction stays enabled.
Sidebar stability cases hold the Michroma URL, including preloads, before checking fallback geometry.

## Dev server

`bun run dev` serves the local app at `http://127.0.0.1:5380`, on this machine only.
`bun run dev:tailscale`, or `bun run dev --tailscale`, also serves it on your tailnet at
`https://<machine>.<tailnet>.ts.net:5380`, so a phone on the tailnet can open it. Tailscale must be
running and signed in. Otherwise the app stays on this machine, and `dev:tailscale` says why.

The servers listen on the loopback only, and a proxy listens on the Tailscale addresses alone, so no
other network reaches them. The tailnet uses Tailscale's HTTPS certificate, because phones turn off
browser APIs such as `crypto.subtle` on plain-HTTP pages. If your tailnet has HTTPS certificates
off, it gets plain HTTP, and `dev:tailscale` says how to turn them on.

On this machine, each notebook runs on its own sandbox origin, `<id>.localhost:5381`. The tailnet has
one name, so all notebooks there share the sandbox origin at port 5381 on it.

## Storybook

`bun run storybook` serves one Storybook at `http://127.0.0.1:6008` that shows the `ui` and editor
stories together. Each workspace's own Storybook runs beside it, `ui` at port 6006 and the editor at
6007, and the composed one shows them as refs. `bun run storybook:tailscale`, or
`bun run storybook --tailscale`, also serves all three on your tailnet, as `dev:tailscale` serves the
app.

**Editor → Hints → Every hint** compares diagnostics, fixes, data issues, runtime messages, and
inspector notes in their real components. Code examples recheck edits and quick fixes. Runtime,
package, and diagram messages use saved examples. Resize the page and choose either theme to review
wrapping and contrast together.

In dev, Storybook lets only its own origin or a loopback page embed and message it, and the composed
Storybook on the tailnet is neither. Storybook has no list of allowed origins, so while
`storybook:tailscale` runs, any page, on this machine or any tailnet device, can embed and message the
`ui` and editor Storybooks, their manager pages included, over loopback too. Their CORS also lets the
composed Storybook's tailnet origin fetch from them. Plain `storybook` keeps Storybook's defaults.

## Test dependency cache

`bun run test-assets` fills one cache shared by every worktree and both repositories. It warms
the pinned Pyodide loader and wheel dependency closure, webR's core and lazy files, and the upstream
requests in `tools/repo/src/testAssetUrls.fixture.ts`. That request list comes from the library's
notebooks, recorded readers and native package fixtures, including DuckDB's engine and JSON extension,
Python wheels, R archives, package-version catalogs and Vega and Plotly bundles. Fonts are served by
the app itself. Dependency specs replay jsDelivr's npm release document and webR's package index from
the same cache rather than querying live registries.

Python, runtime and editor browser suites and Playwright contexts answer dependency URLs from this
cache. A miss logs
`[test-assets] network <url>`, downloads once under an inter-process lock, and atomically stores
the complete response. Each consumer reports its network and cache counts and lists every miss at
teardown. Playwright also lists the run's misses at the end. Unconfigured external HTTP(S) hosts fail
instead of escaping to the network. Reserved fixture domains (`invalid`, `test`, `example`, `localhost`,
`example.com`, `example.org` and `example.net`, including their subdomains) stay with the test's own
routes and fetch behavior, never the dependency cache.
Browser interception matches only HTTP(S), so webR's internal `blob:` transport never crosses the
Playwright routing bridge.

`TYPERION_TEST_ASSETS_MODE=fill` is the default. Set it to `strict` after filling to fail on a missing
or corrupt entry without fetching. Both modes check cached bodies' SHA-256 before serving them.
webR's versioned archive aliases may answer 403 instead of 404. The cache records those exact negative
responses too, so archive fallback stays offline. Server outages are never recorded.
Cache-contract tests fill their own temporary directories from stubbed responses, even when the real
dependency consumers run strictly offline.

When library or fixture imports change, trace the affected browser suites in `fill` mode, including
`libraryNotebooks.spec.ts`. Use `--trace on` in Playwright or `--browser.trace on` in Vitest. Add the
allowed upstream requests and reported misses to the request list, run the fill, then use a `strict`
run to check that nothing still needs the network.

The default directory is `~/Library/Caches/typerion-test-assets` on macOS, or
`${XDG_CACHE_HOME:-$HOME/.cache}/typerion-test-assets` elsewhere. `TYPERION_TEST_ASSETS` overrides it
with an absolute path, including an image directory such as `/opt/typerion-test-assets` on Fly.
Fill that directory when building the image and mount or copy the same directory for the tests.
Nothing from it belongs in Git or a product bundle.

Entries key the full upstream URL and verify the body's SHA-256 on every read. Runtime loaders
also check their original content pins. Different pinned releases coexist. Package requests fill
on demand, so the first run of a new package case can use the network. A warm run needs none.
Each process automatically prunes responses unused for 30 days, skipping active readers and writers.
Clear the default macOS cache with `rm -rf "$HOME/Library/Caches/typerion-test-assets"`, or the
Linux cache with `rm -rf "${XDG_CACHE_HOME:-$HOME/.cache}/typerion-test-assets"`. With an override,
delete that directory instead. The next fill or test run recreates it.

Local e2e browsers and persistent runtime-file profiles use Mockttp over the same cache to preserve
the browser's native HTTP cache. Vitest contexts use route replay. Proxy certificates are trusted only
by the test browser. Upstream downloads still verify TLS.
Replays declare the decoded body length, so cached streaming reads retain every pinned byte.
