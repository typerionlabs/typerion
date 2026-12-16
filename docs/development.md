# Development and testing

Contributor reference for running core locally and testing a change. Start with the [README](../README.md#develop) for a first install and the dev server.

Core has three kinds of checks. Static checks cover format, lint, types, comment formatting and dead code. Vitest runs logic tests in Node and component tests in real browsers. Playwright runs end-to-end (e2e) flows against the local app. You run the static checks and the tests your change touches. CI runs everything else.

Browser tests never reach the network for pinned dependencies. They read Pyodide, webR, packages and bundles from one [shared cache](#test-dependency-cache) on your machine. A warm run works offline.

| Topic                                                 | What it covers                                             |
| ----------------------------------------------------- | ---------------------------------------------------------- |
| [Setup](#setup)                                       | Tools, browsers and the dependency cache to install first. |
| [Dev server](#dev-server) and [Storybook](#storybook) | Running the app and the component catalogs.                |
| [Validation scope](#validation-scope)                 | What to run before a change lands.                         |
| [Test servers](#test-servers)                         | Ports, and running suites side by side.                    |
| [Test dependency cache](#test-dependency-cache)       | Filling, checking and clearing the shared cache.           |
| [Continuous integration](#continuous-integration)     | The full run, its shards and how to read a failure.        |
| [Writing browser tests](#writing-browser-tests)       | Which engines run which suites, and traps to avoid.        |

## Setup

Install Git, Bun and Node.js first. The root `package.json` pins Bun. The standalone CLI packages need Node.js 22 or later. Run `bun install` from the repository root. Core development needs no secrets or accounts.

Browser suites need the Chromium, Firefox and WebKit binaries pinned by the checkout. On Linux they also need Playwright's system libraries, which may require administrator privileges. There is no local browser-install script. The browser preparation in [the CI dependency action](../.github/actions/test-dependencies/action.yaml) shows the pinned setup.

Fill the dependency cache with `bun run test-assets` before a strict offline run. Cold installs and new package cases can need the network.

## Dev server

`bun run dev` serves the local app at `http://127.0.0.1:5380`, on this machine only. Each notebook gets its own sandbox host, `<id>.localhost:5381`.

`bun run dev:tailscale`, or `bun run dev --tailscale`, also serves the app at `https://mac.tail1234.ts.net:5380` and its sandboxes at `https://mac.tail1234.ts.net:5381`. The proxies bind only to the Tailscale addresses and use the device's Tailscale HTTPS certificate. Without a certificate, the command reports its HTTP fallback, which lacks secure browser APIs. It never changes Tailscale or network settings.

### Sandbox separation on the tailnet

On the tailnet, the app and its sandboxes share one host on different ports. That is safe for the local app, which has no accounts, issues no cookies and stores notebooks in origin-scoped browser storage:

- The tailnet launcher sets `VITE_SANDBOX_SEPARATION=cookie-free-port`, which the local host passes as `sandboxSeparation`. This permits a sandbox on the same host at another port.
- Before creating each shared-host runtime, a guard checks `document.cookie` and refuses if any cookie is present, naming the host whose cookies to remove.
- The guard still refuses the app's own origin, the same port under another scheme, and parent or child hosts. Localhost sandbox hosts are unchanged.

Without that setting, sandbox separation is `host`. Hosted apps keep that default because their sign-in cookies are scoped to a host, not a port. Cookie-free port separation can't protect them, especially apps that issue `HttpOnly` cookies, which `document.cookie` can't see.

## Storybook

`bun run storybook` serves one composed Storybook at `http://127.0.0.1:6008` with the `ui` and editor stories together. Each workspace's own Storybook runs beside it, `ui` on port 6006 and the editor on 6007, and the composed one shows them as refs. Storybook doesn't run notebook cells.

`bun run storybook:tailscale`, or `bun run storybook --tailscale`, also serves all three on your tailnet, through proxies bound only to the Tailscale addresses. It uses Tailscale's HTTPS certificate when available and reports when it falls back to HTTP.

While `storybook:tailscale` runs, any page on this machine or any tailnet device can embed and message the `ui` and editor Storybooks, manager pages included, over loopback too. Storybook's dev server lets only its own origin or a loopback page embed it, the composed tailnet Storybook is neither, and Storybook has no list of allowed origins. Their CORS also lets the composed Storybook's tailnet origin fetch from them. Plain `storybook` keeps Storybook's defaults.

### Story order

The sidebar keeps UI before Editor and sorts entries alphabetically within each group. Stories within an entry keep their declaration order. The composed and workspace previews set `parameters.options.storySort` with `method: 'alphabetical'` and `includeNames: false`. Each workspace sorts its own index before the composed Storybook reads it.

### Story checks

Story tests discover every story and run axe in all five reader modes. Editor story checks keep axe's page-landmark rule. Wrap an isolated component in `<main>` for its page context. A story that renders a complete page uses that page's own landmarks.

A separate control check runs once in light mode at desktop width, then restores the viewport. It uses Storybook's control inference and conditional visibility, flips each shown arg once and restores it. It compares the story root and its portals, including native input values and computed styles. Generated IDs and animated opacity and transforms don't count as changes. A failure names the story and control: pass the arg through `render`, or hide the control.

To choose which controls show:

- Set `parameters.controls.include` on the meta to the args that change its examples, or `controls.disable` for fixed examples.
- A variant can narrow the list or set `argTypes.<name>.table.disable`.
- Hide handlers, refs, class names and JSX children. Give string children a text control.
- Declare an explicit `argTypes` control when its initial arg is absent.
- For a useful control whose effect needs input or time, put a one-line reason under `parameters.controls.untested`, keyed by the control's name, beside the story. The check prints these exceptions. Prove the effect through an interaction before adding one, and keep the list short.

**Editor → Hints → Every hint** shows diagnostics, fixes, data issues, runtime messages and inspector notes in their real components. Code examples recheck edits and quick fixes. Runtime, package and diagram messages use saved examples. Resize the page and switch themes to review wrapping and contrast together.

The Card stories use a transparent 1200 × 630 SVG for a blank preview. An image without a source draws the browser's missing-image border, which looks clipped inside the card's rounded corners.

## Validation scope

Before a change lands, run the static checks and only the test files you added or edited, plus existing files that directly exercise the same component. Use one browser unless the change concerns another. Run wider, with `bun run test`, only when you change dependencies, the lockfile, root config or shared tooling.

CI owns the full run, which maintainers start by hand. A CI failure gets a separate fix. The full run is wider because of the dependency graph: `runtime` consumes `ui` and `compiler`, and `editor` and the local app consume `runtime`'s built pages. Those consumers belong in the full run, even when a change needs only one component's tests.

Use a separate Git worktree for each concurrent change, and install dependencies there. Set the [test ports](#test-servers) when servers would conflict. Save a failed browser run's log and output directory before another run replaces them. Treat signed-in traces as sensitive: they can contain credentials typed into forms.

### Full-run reference

These commands make up the whole set, for CI or a deliberate full run. Run each to completion before starting the next.

| Command                                      | Coverage                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `bun run check`                              | Workspace type checking, formatting and lint.                                                                                  |
| `bun run comment-fmt:check`                  | Comment formatting.                                                                                                            |
| `bun run test`                               | Every workspace's `test` script, including logic, browser-mode components and repository tooling.                              |
| `bun run e2e`                                | The local app's functional end-to-end suites against the dev server and production builds, in each configured browser project. |
| `bun run --cwd apps/local e2e:runtime-files` | Runtime-file behavior in persistent browser profiles.                                                                          |
| `bun run test:timing`                        | Wall-clock budgets, run serially and excluded from functional suites.                                                          |
| `bun run fallow:audit`                       | Dead code, duplicates and complexity, with zero findings.                                                                      |

Browser suites need Playwright's browsers and the dependency cache. The [script reference](scripts.md) lists every individual command.

## Test servers

| Server                  | Setting                      | Default ports   |
| ----------------------- | ---------------------------- | --------------- |
| Runtime API             | `TYPERION_RUNTIME_TEST_PORT` | 63316           |
| Editor page and sandbox | `TYPERION_EDITOR_TEST_PORT`  | 63317 and 63318 |
| Python package API      | `TYPERION_PYTHON_TEST_PORT`  | 63319           |
| E2e app and sandbox     | `TYPERION_E2E_PORT`          | 5390 and 5391   |

Set the value before running the package's named test script. An unset or empty value keeps the default. A value must be a whole number from 1024 through 65535. A page paired with a sandbox also takes the next port. Its base is at most 65534. An invalid value fails as the configuration loads and names the variable.

```sh
TYPERION_RUNTIME_TEST_PORT=63616 bun run --cwd packages/runtime test
TYPERION_EDITOR_TEST_PORT=63617 bun run --cwd packages/editor test
TYPERION_PYTHON_TEST_PORT=63619 bun run --cwd packages/python test
```

Dev e2e runs keep their Vite dependency caches and test artifacts apart by port. Built e2e runs also keep each app build under `apps/local/dist/e2e-built/<port>`. Two port pairs can run side by side.

Runtime builds stage beside `dist/sandbox`, then replace its assets atomically before publishing HTML. Older assets stay until you remove the generated `dist/sandbox` for a clean build. Editor browser tests reuse the current sandbox pages, and rebuild them when runtime build inputs change or a page is missing.

## Test dependency cache

`bun run test-assets` fills one cache shared by every worktree and repository. It warms the pinned Pyodide loader and its wheel dependency closure, webR's core and lazy files, and the upstream requests in `tools/repo/src/testAssetUrls.fixture.ts`. That list comes from the library's notebooks, recorded readers and native package fixtures. It includes DuckDB's engine and JSON extension, Python wheels, R archives, package-version catalogs, and Vega and Plotly bundles. The app serves its own fonts. Dependency specs replay jsDelivr's npm release document and webR's package index from the cache, rather than querying live registries.

### How suites use it

Python, runtime and editor browser suites and Playwright contexts answer dependency URLs from the cache.

- A miss logs `[test-assets] network <url>`, downloads once under an inter-process lock, and stores the complete response atomically.
- Each consumer reports its network and cache counts and lists every miss at teardown. Playwright also lists the run's misses at the end.
- Unconfigured external HTTP(S) hosts fail instead of escaping to the network.
- Reserved fixture domains (`invalid`, `test`, `example`, `localhost`, `example.com`, `example.org` and `example.net`, with their subdomains) stay with the test's own routes and fetch behavior, never the cache.
- Browser interception matches only HTTP(S). webR's internal `blob:` transport never crosses Playwright's routing bridge.

Local e2e Chromium and persistent runtime-file profiles reach the cache through a Mockttp proxy and keep the browser's native HTTP cache. The proxy is certificate-pinned and trusted only by the test browser. Upstream downloads still verify TLS. Firefox, WebKit and Vitest contexts use route replay instead. Chromium's per-launch certificate pin doesn't apply to them, and Linux WebKit rejects some cross-origin proxy requests even with `ignoreHTTPSErrors`. Route replay serves a redirected response's final body directly. Following a synthetic redirect would bypass Firefox's route and could send a suite's client-address header to the real CDN. Replays declare the decoded body length.

### Modes and integrity

`TYPERION_TEST_ASSETS_MODE=fill` is the default. Set it to `strict` after filling, to fail on a missing or corrupt entry before any upstream request. Both modes check each cached body's SHA-256 before serving it. Runtime loaders also check their original content pins.

Entries key the full upstream URL, and different pinned releases coexist. Package requests fill on demand. The first run of a new package case can use the network. A warm run needs none. webR's versioned archive aliases may answer 403 instead of 404. The cache records those exact negative responses too. Archive fallback works offline. It never records a server outage. Cache-contract tests fill their own temporary directories from stubbed responses, even when the real consumers run strictly offline.

### Adding requests

When library or fixture imports change, trace the affected browser suites in `fill` mode, including `libraryNotebooks.spec.ts`. Use `--trace on` in Playwright or `--browser.trace on` in Vitest. Add the allowed upstream requests and reported misses to the request list, run the fill, then use a `strict` run to check that nothing still needs the network.

For the library notebook catalog, fill once, then prove the same files with upstream downloads blocked:

```sh
TYPERION_TEST_ASSETS_MODE=fill bun run --cwd apps/local e2e libraryNotebooks.spec.ts --project desktop --workers 1 --retries 0
TYPERION_TEST_ASSETS_MODE=strict bun run --cwd apps/local e2e libraryNotebooks.spec.ts --project desktop --workers 1 --retries 0
```

Use the same `TYPERION_TEST_ASSETS` directory for both runs if you override the default. A failed fill is a dependency preparation failure, not a notebook pass to win by rerunning. The Live earthquakes notebook is separate: `replayLibraryFeeds` answers its USGS URL from the committed `packages/library/src/replays/usgs-all-day.json`. The spec checks the notebook's computation, not the live feed.

### Location and cleanup

The default directory is `~/Library/Caches/typerion-test-assets` on macOS, or `${XDG_CACHE_HOME:-$HOME/.cache}/typerion-test-assets` elsewhere. `TYPERION_TEST_ASSETS` overrides it with an absolute path, such as `/opt/typerion-test-assets` in a container image. Fill that directory when building the image, then mount or copy it for the tests. Nothing from it belongs in Git or a product bundle.

Each process prunes responses unused for 30 days, skipping active readers and writers. To clear the cache, delete its directory: `rm -rf "$HOME/Library/Caches/typerion-test-assets"` on macOS, `rm -rf "${XDG_CACHE_HOME:-$HOME/.cache}/typerion-test-assets"` on Linux, or your override. The next fill or test run recreates it.

## Continuous integration

`.github/workflows/continuous-integration.yaml` runs the full set when a maintainer starts it by hand. CI never deploys. Every job runs on a GitHub-hosted `ubuntu-24.04` runner. One run finishes while at most one newer run waits. A newer queued run replaces the waiting run, never the active one. The **Scripts reference** workflow checks changes to the scripts table on push.

### Jobs and shards

The static job runs format, lint, types, comment formatting, fallow and the Actions lockfile check, then prepares dependencies. Test jobs wait for it. They run:

- Six runtime shards, four editor shards, and one shard each for UI, Python and the remaining package suites.
- 21 local e2e shards across the desktop, phone, Firefox and WebKit projects.
- Built first-load checks.

Playwright splits shards by test count, not time. The files in `apps/local/e2e/slowSpecs.txt` take eight shards of their own, and every other test shares the other 13. A file belongs in that list when each of its tests takes far longer than the suite's average. Its tests must not depend on one another, since a shard may take any one of them.

Functional suites exclude `@timing` tests, such as the navigation indicator's delay and minimum lifetime. Run those through `e2e:timing` on a steady machine.

### Limits

These are failure bounds, not performance budgets:

- Shards continue independently after another shard fails.
- Each test command stops at 20 failures (`--bail=20` in Vitest, `--max-failures=20` in Playwright).
- Vitest uses at most two workers. Each local e2e shard uses one worker. Interpreter-heavy files slow each other down on a shared runner.
- Playwright stops a shard after 30 minutes, leaving five minutes for setup and failure reporting within the 35-minute job limit. Unit and browser jobs also have a 35-minute limit.
- A shard stopped by its time limit or failure cap fails, and its summary says how many tests didn't run.

### Reading a failure

The final **ci** job fails when any required job fails, is canceled or is skipped. A static failure cancels the rest of the run, which can label the whole run **Cancelled**. Inspect the failing static step and the failed **ci** check, not the run label. Open the run's summary for failed Playwright specs by project, then inspect the failed step:

```sh
gh run list --workflow continuous-integration.yaml
gh run view <run-id> --log-failed
```

Failure artifacts keep Playwright traces and HTML reports, and Vitest browser failure screenshots, for three days. Jobs cache Bun packages, Playwright browsers keyed by version, `~/.cache/typerion-test-assets` and browser system-package archives.

### Changing workflows

After changing a workflow or composite action, update and verify its dependencies:

```sh
gh extension install github/gh-actions-lock
gh actions-lock
gh actions-lock --verify --fail-on-warning
```

Commit the generated `.github/workflows/actions.lock` with the workflow, and never edit it by hand. Readable action tags resolve to its locked commits. Same-repository composites use `$/…` paths, and the lockfile covers their remote dependencies. Avoid external reusable workflows unless their calls use full commit SHAs.

Dependabot checks `github-actions` weekly, targets `main` and groups minor and patch updates. Major updates stay separate. It updates existing lock entries with action version changes. A new workflow still needs onboarding with `gh actions-lock`.

## Writing browser tests

Follow these rules in Vitest browser mode and Playwright alike. Each prevents a failure that a passing local run can hide.

### Engines per suite

`ui` and editor tests run in Chromium. These files also run in WebKit:

| File                                                                                        | Why it runs in WebKit                                                                                        |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `ui`'s `recipes/button.test.tsx`                                                            | A truncating button's label keeps its first letters once it overflows.                                       |
| `NotebookMenu.test.tsx`                                                                     | Real-click user activation and browser clipboard writes.                                                     |
| `DataTable.test.tsx`                                                                        | Table height through first pick and Clear at 320 and 390 px, and controls that fit 320 px without scrolling. |
| `DisplayFrame.test.tsx`, `cellRuntimeView.test.tsx`, `ChartData.test.tsx`                   | Sandbox-frame gestures, focus and chart footers.                                                             |
| `CellEditor.browser.test.tsx`, `lib/nearScreen.test.ts`, `NotebookArticle.browser.test.tsx` | Deferred editor focus and near-screen admission.                                                             |

Chromium grants only `clipboard-write`, and WebKit gets no permission grants. Automation doesn't prove real Safari's clipboard, popup or share-sheet permissions.

`matplotlibChart.test.ts` skips WebKit on Linux, because Matplotlib's native libraries intermittently hang while loading there. `chartZoom.spec.ts` keeps chart zoom covered in WebKit, for Vega-Lite, Plotly and Matplotlib.

Reader-island and recording fixtures produce records in Chromium, matching the publishing recorder, then exercise the saved page in each target engine. Firefox and WebKit checks consume those records rather than running the recorder.

In Linux WebKit, the emulated user agent matches the native Linux platform, and app shortcuts and Playwright's `ControlOrMeta` agree. Browser-mode shortcut tests resolve `Mod` with `readKeyboardPlatform` from `@typerionlabs/ui/keyboard-platform`, as the app does. Playwright's default WebKit user agent names Macintosh even on Linux. TanStack's default detector would then send Command while the app expects Control. The Dependencies sheet-to-drawer test covers those mismatched fields.

### Touch

`ui` and editor touch tests, `*.touch.test.ts(x)`, run in a `chromium-touch` instance that is a touch screen from its first page. On Linux, a page switched to touch partway never gets a fine pointer back.

Coordinate-based touch input needs a painted target. After mounting an overlay, wait two animation frames before tapping its controls. DOM visibility and focus can settle before Chromium's native touch hit testing sees the overlay.

The editor's field checks render real controls, including text and numeric column filters, and require at least 16 px text on coarse pointers, which prevents Safari's zoom on field focus.

### Hover, timers and focus

- **Resting feedback.** Move the pointer away before inspecting a resting state. Removing a hovered control doesn't move the browser's pointer. Its replacement can inherit hover. In forced colors, buttons draw a dotted hover contour and a solid keyboard-focus ring.
- **Timer-driven hover.** Wait for the control's actual hover state before advancing time. Register real-timer cleanup with `onTestFinished` before the first assertion.
- **Idle preparation.** Use non-interactive probes and release idle callbacks, held loads and fake timers explicitly. For intent tests, move the pointer away before mounting a trigger, then hover it on purpose. An inherited hover is an intent call, not an idle-queue call. Unmount and settle outstanding load caps before restoring the scheduler, including after a failed assertion.
- **Speech.** Let the polite announcer's native startup settle before replacing its clock or observing messages. Earlier cases' queued announcements must finish before the next observation starts.
- **Sheets.** Check initial focus before entry finishes. Wait for `Sheet.onEntered` before checking a tooltip reached with Tab. A flush bounding box can come before the final entry scroll event, which dismisses the tooltip.
- **Fonts.** Formula paint checks respect a face's `font-display: block` period: its fallback boxes have geometry, but no painted glyphs. Editor tests admit the installed KaTeX fonts even when dependencies are hoisted outside the workspace, with the general filesystem restriction still on. Sidebar stability cases hold the Michroma URL, including preloads, before checking fallback geometry.

### End-to-end specs

General rules:

- E2e startup opens a disposable draft before timed cases to absorb cold dev-server compilation. Each case still starts with its own browser storage.
- Page actions time out after 30 seconds, apart from longer language-startup test budgets.
- To replace source, select all with `ControlOrMeta+A` before `keyboard.insertText()`. CodeMirror needs that selection change, and Playwright's `fill()` can insert beside the existing source. Source assertions read CodeMirror's document, not placeholder text.
- Responsive flows use the visible page controls. A phone reaches Edit a copy as a menu item in More actions, and desktop uses the button. Keep reload-paint assertions active on both layouts.
- Screenshots during hydration keep `caret: 'initial'`. Playwright's caret hiding writes inline styles to every input, which can cause a hydration mismatch the page never produced.
- Assert the relevant content of a diagnostic without pinning its punctuation. Compiler diagnostics render backticked identifiers as code, while runtime error strings keep the backticks. The reader's recording test checks that a figure draw failure stays a failed-cell fact with an error string, without pinning its wording.
- The drawer appearance spec turns off Chromium's LCD text rendering. A layer handoff then compares in the same grayscale antialiasing, at the strict pixel threshold.

Reload and pending paints:

- Before measuring a restored notebook's reload paints, wait for both the saved draft and a completed first type check. Saving alone doesn't settle the checker worker's imports. WebKit can report navigation-cancelled worker downloads as access-control errors. Keep the console guard strict.
- Reload guards wait for the live check line, not matching words anywhere on the page. The inert saved paint keeps the last check's text but strips live roles and IDs. Hold the draft chunk to exercise that interval, then keep sampling the real status and returning cells through the new check.
- Pending-shell box comparisons start once optional fonts settle, with both shells in the same font. Layout-shift observation still starts at navigation. Keep prose preparation held until the pending font-ready baseline has painted.
- The built profile also holds gallery HTML between card rows. The dev profile samples natural delivery, with Vite's hot-reload connection on its own origin.
- The narrowing spec measures docked columns, not retained peek panels. A closed sidebar keeps its size in a hidden, fixed overlay and peeks without moving notebook content. Count only visible, in-flow navigation as a column, including on a touch device resized to the widest viewport.

Specific specs:

- **Checker recovery** specs keep the worker unavailable until the recovery action. A freshly seeded notebook can start checking before React's development effect replay replaces its first worker. Aborting one request could then hit that discarded worker instead of the checker whose status shows.
- **Package recovery** tests check the failed package and source, the refusal reason, and a successful retry.
- **`runaway.spec.ts`** waits for the watchdog's lost-cell notice before closing the frozen visit and reopening its notebook. It covers normal CPU speed and sixfold Chromium CPU throttling. Keep clock updates out of the frozen visit: Playwright evaluates them in every frame, including the runtime frame whose event loop can't answer.
- **`runScheduling.spec.ts`** runs only on desktop Chromium, with real Python and R lanes. It checks non-reader progress, newer-run replacement, coherent diamond reads and rapid three-language slider moves.
- **`chartGestures.touch.spec.ts`** covers phone scrolling, held brushing, pinch zoom, hints and reset through the real language lanes.
- **`chartDetails.spec.ts`** covers native Python and R Sankey bands and node names, Matplotlib contour range controls, and heat-map details that stay open between cells and close when the pointer leaves. It runs on desktop Chromium, phone Chromium and WebKit. A contour's diagonal mouse drag, or a held touch drag on a phone, updates both axes without the sliders' direction rule. The host relays a mouse's exit when the sandbox document misses its leave event.
- **`graphics.spec.ts`** moves the shared slider and compares rendered pixels for Canvas 2D, SVG, PixiJS and three.js. Its chart matrix checks pixels and current mark details for Vega-Lite, Observable Plot, Matplotlib, Altair, Python and R Plotly, ggplot2, base R and lattice on the same three projects. The ring baseline waits for consecutive identical captures before any input. Late code layout could otherwise turn a clipped viewport edge into a redraw failure. Repaint and restoration stay pixel-exact.
- **Library notebooks in Firefox** probe WebGL in the page. Without it, cells whose source creates a WebGL renderer must have an attached view and fail with exactly three.js's context-creation error, ignoring only stack frames. Every other cell keeps its usual assertions, and the no-WebGL path prints the affected cell names. Verify both paths, with normal Firefox and with its `webgl.disabled` preference.

### Network faults

The shared `TEST_ASSET_FIXTURES` watches failed requests across the test context's pages and sandbox frames. If a test fails or times out after `net::ERR_NETWORK_CHANGED`, its report gains an `environment fault` annotation and this extra error line, keeping the original failure:

> the host's network changed during this test: environment fault, rerun is legitimate

The fixture never retries, skips or changes a test's status. Passing tests and other request errors get no label.

Whether loopback traffic is immune is unproven, since no host network settings were changed to test it. Chromium's [socket-pool IP-change handler](https://github.com/chromium/chromium/blob/main/net/socket/transport_client_socket_pool.cc) flushes with `ERR_NETWORK_CHANGED` without a hostname exemption. Its narrower IPv6 temporary-address exception is [enabled by default](https://github.com/chromium/chromium/blob/main/net/base/features.cc). No supported launch option is known to protect against it. Playwright's `internetdisconnected` abort produces a different error. The fixture's own test simulates `net::ERR_NETWORK_CHANGED` directly.
