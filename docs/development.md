# Development and testing

Local servers, test ports and dependency caches. Start with the [quick start](../README.md#quick-start) for installation and the local app.

## Parallel work and evidence

Use a separate Git worktree for each concurrent change and install dependencies there. Do not switch
its branch while a build or test is queued or running. Leave other sessions' work alone. Git stashes
are shared by worktrees; keep unfinished work on its branch instead. Do not remove a dirty worktree
or bypass hooks.

Use the test-port settings below when servers would conflict. Coordinate heavy jobs on a shared
machine and stop the servers and browser processes you start. Keep generated build output matched
to its source commit. If sandbox output looks stale after moving commits, rebuild through the owning
package's script before using it as evidence.

Before reversing behavior, read the change that introduced it and find its guards. Inspect callers
and user-visible consumers, including accessible names and end-to-end locators for copy changes and
exact-key assertions for new fields. For retained content, check owner boundaries and late results
as well as the initial state.

Distinguish a product fault, an expectation made stale by an intentional change and an execution
environment failure. Fix product faults at their cause. A pass on rerun does not establish that a
suite-only failure is fixed. Preserve the tested commit and original failure evidence.

Report each suite's exit status and test counts, including unhandled errors and rejections. A
successful launcher or log filter does not prove its child suite passed. Preserve pipeline failures.
Save a failed browser run's log and configured output directory before another run replaces it.
Treat signed-in traces as sensitive: they can contain credentials entered in forms.

## Validation scope

In a session, run the static checks and only the test files you added or edited, plus existing files
that directly exercise the same component. Use one browser unless the change concerns another.
CI owns the full run when a change reaches `main`. A CI failure gets a separate fix.
Run wider in a session only for dependencies, the lockfile, root config or shared tooling, with
`bun run test`.

Responsive end-to-end flows use the visible page controls: a phone reaches Edit a copy through
More actions as a menu item, while desktop uses the button. Keep reload-paint assertions active
on both layouts.

The narrowing spec measures docked columns, not retained peek panels. A closed sidebar keeps its
dimensions in a hidden, fixed overlay so it can peek without moving notebook content. Count only
visible, in-flow navigation as a column, including on a touch device resized to the widest viewport.

Before measuring a restored notebook's reload paints, wait for both the saved draft and a completed
initial type check. Saving alone does not settle the checker worker's imports. WebKit can report
navigation-cancelled worker downloads as access-control errors. Keep the console guard strict.

Firefox's routed dependency cache replays a redirected response's final body, as WebKit's does.
Following a synthetic redirect bypasses Firefox's route and can send a suite's client-address
header to the real CDN. Chromium's dependency proxy retains native redirects and caching.

Firefox's library-notebook checks probe WebGL in the page. Without it, cells whose source creates a
WebGL renderer must have an attached view and fail with exactly three.js's context-creation error,
ignoring only stack frames. Every other cell keeps its usual assertions. The no-WebGL path prints the
affected cell names. Verify both paths with normal Firefox and with its `webgl.disabled` preference.

Pending-shell box comparisons start once optional fonts settle, so they compare the pending and live
shells in the same font. Layout-shift observation still starts at navigation. Keep prose preparation
held until the pending font-ready baseline has painted.

Reload guards wait for the live check line, not matching words anywhere on the page. The inert saved
paint retains the last check's text but strips live roles and IDs. Hold the draft chunk to exercise
that interval, then keep sampling the real status and returning cells through the new check.

The built profile also holds gallery HTML between card rows. The dev profile samples natural
delivery, keeping Vite's hot-reload connection on its own origin.

Screenshots during hydration keep `caret: 'initial'`. Playwright's caret hiding writes inline styles
to every input, which can create a hydration mismatch that the page itself never produced.

Checker recovery specs keep the worker unavailable until the recovery action. A freshly seeded
notebook can start checking before React's development effect replay replaces its first worker.
Aborting one request can hit that discarded worker instead of the checker whose status is shown.

In sheet keyboard tests, check initial focus before entry finishes. Wait for `Sheet.onEntered`
before checking a tooltip reached with Tab. A flush bounding box can precede the final entry
scroll event, which dismisses the tooltip.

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

## Continuous integration

Sessions run static checks and the tests that exercise their change, then land on `main`.
CI never deploys.

`.github/workflows/continuous-integration.yaml` runs when dispatched by hand on Ubicloud runners.
The `verified` branch moves only by fast-forward to a commit whose full run passed. Diagnose a
failed test and prove its correction before a full run on the final commit. Do not repeat a full
run merely to turn it green. A runner or network failure is a different failure class.
The **Scripts reference** workflow checks changes to the scripts table on push.
One run finishes while at most one newer run waits. Another queued run replaces the waiting run,
not the active run.

Test jobs wait for static checks and dependency preparation. Static checks cover format, lint,
types, comment formatting, fallow and the Actions lockfile. The test matrix has six runtime shards,
four editor shards, UI, Python, the remaining package suites, 21 local e2e shards across the
configured desktop, phone, Firefox and WebKit projects, and built first-load checks.
Playwright splits shards by test count, not time, so the files in `apps/local/e2e/slowSpecs.txt`
take eight shards of their own and every other test takes the other 13. A file belongs in that
list when its tests take far longer each than the suite's average, and its tests must not depend
on one another, since a shard may take any one of them.
A shard stopped by its time limit or failure cap fails, and its summary names how many tests did
not run.
Functional suites exclude `@timing`, including the navigation indicator's delay and minimum lifetime.
Run those measurements through `e2e:timing` on a steady machine.
Shards continue independently after another shard fails. Each test command stops at 20 failures
(`--bail=20` in Vitest, `--max-failures=20` in Playwright). Vitest uses at most two workers.
Each local e2e shard uses one worker, so two interpreter-heavy files never compete on one runner.
Playwright stops a shard after 30 minutes, leaving five minutes for setup and failure reporting
within the 35-minute job limit. Unit and browser jobs also have a 35-minute limit. These are
failure bounds, not performance budgets. The first cold Linux run exceeded the original bounds.
A static failure requests ordinary run cancellation with `gh run cancel`. Only the static job has
`actions: write`. Test failures never cancel sibling shards.

The following commands document a deliberate full run. They are not the validation loop for an
individual change:

```sh
bun run check
bun run comment-fmt:check
bun run fallow:audit
bun run test
bun run e2e
```

The final **ci** job and its reporting step use `always()`. They fail when any required job fails,
is canceled or is skipped. A static-triggered cancellation can label the run **Cancelled**:
inspect the failing static step and the failed **ci** check, not that run label alone.
Force-cancel bypasses `always()` and is not used. Open the run's summary for failed Playwright
specs by project, then inspect the failed step:

```sh
gh workflow run continuous-integration.yaml --ref main
gh run list --workflow continuous-integration.yaml
gh run view <run-id> --log-failed
gh run rerun <run-id> --failed
```

Do not make this job a required pre-merge check: it runs only when dispatched.
`gh run rerun --failed` is for a job whose runner or network failed, never for a failed test.

Failure artifacts retain Playwright traces and HTML reports, plus Vitest browser failure screenshots,
for three days. Linux jobs cache Bun packages, version-keyed Playwright browsers,
`~/.cache/typerion-test-assets` and browser system-package archives. The preparation step fills
and verifies the asset cache, including IPython's pinned dependency closure. Shards use `fill`
mode so new allowlisted requests can fill missing entries without weakening content-pin checks.

Preparation contacts apt mirrors only on a system-package cache miss. It runs Playwright's own
dependency command in apt's download-only mode, with the same `--no-install-recommends` package set
as an install. It installs neither system packages nor browsers. The cache key includes the
Playwright version, runner OS and architecture, image OS and version, and a sorted installed-package
fingerprint. Image identity changes invalidate the cache even when package versions stay the same.
An image without missing packages still saves a manifest, so later jobs can distinguish an empty
archive set from a missing cache.

The [apt-get options](https://manpages.ubuntu.com/manpages/noble/en/man8/apt-get.8.html)
make every index-refresh error fatal and keep preparation download-only.
[Acquire options](https://manpages.ubuntu.com/manpages/noble/en/man5/apt.conf.5.html)
retry each failed fetch three times and force IPv4 because the failed runner connections used IPv6.
An unsuccessful refresh fails preparation before installation can use a stale index.
On an exact cache hit, test jobs verify every archive's checksum, copy the archives into apt's store
and install the local files with `--no-download --no-install-recommends --no-remove`.
Apt resolves dependencies among those files and installed packages. A missing dependency or corrupt
archive fails instead of reaching a mirror. On a cache miss, a test job emits a warning naming the
missing key, then installs from the mirrors with preparation's fatal index refresh, three fetch
retries and IPv4 policy. This fallback keeps a cache-visibility failure from blocking every shard.
Playwright's `install-deps --dry-run` verifies the installed set on either path.
Browser binaries install separately, without `--with-deps`. Both system-package preparation and
binary installation include Chromium, Firefox and WebKit. Changing that browser set invalidates
the system-package cache, even when the Playwright version stays the same.

Chromium uses a certificate-pinned local proxy to preserve browser caching. Firefox and WebKit use
context routing instead: Chromium's per-launch certificate pin does not apply to them, and Linux
WebKit rejects some cross-origin proxy requests even with `ignoreHTTPSErrors`.
Linux WebKit's emulated user agent matches its native Linux platform, keeping app shortcuts and
Playwright's `ControlOrMeta` modifier consistent.
The drawer appearance spec disables Chromium's LCD text rendering so a layer handoff compares
the same grayscale antialiasing without raising its pixel-difference threshold.

The static job prints `bun run gate -- <base-ref> --plan` in the summary, using the previous
successful `main` push run's commit. It reports a missing baseline on the first run. This is
shadow selection only: no job is skipped. A shadow failure is reported without blocking the full
matrix.

After changing a workflow or composite action, update and verify its dependencies:

```sh
gh extension install github/gh-actions-lock
gh actions-lock
gh actions-lock --verify --fail-on-warning
```

Commit the generated `.github/workflows/actions.lock` with the workflow. Never edit it by hand.
Readable action tags resolve to its locked commits. Same-repository composites use `$/…` so the
lockfile also covers their remote dependencies. Dependabot checks `github-actions` weekly, targets
`main` and groups minor and patch updates. Major updates stay separate. It updates existing lock
entries with action version changes. New workflows still need onboarding with `gh actions-lock`.
Avoid external reusable workflows unless their calls use full commit SHAs.

## Browser setup

Install Git, Bun and Node.js before workspace dependencies. The root `package.json` pins Bun;
the standalone CLI packages require Node.js 22 or later. Run `bun install` from the repository root.
Browser suites need the Chromium, Firefox and WebKit binaries pinned by the checkout. On
Linux they also need Playwright's system libraries, which may require administrator privileges.
There is no local browser-install script; see the browser preparation in
[the CI dependency action](../.github/actions/test-dependencies/action.yaml) for the pinned setup.

Fill the shared dependency cache with `bun run test-assets` before a strict offline run. Cold
installs and new package cases can need network access. Core development needs no application
secrets or staging account.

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

Coordinate-based touch input needs a painted target. After mounting an overlay, wait through two
animation frames before tapping its controls. DOM visibility and focus can settle before Chromium's
native touch hit testing sees the overlay.

The editor's field checks render real controls, including text and numeric column filters, and
require at least 16 px text on coarse pointers to prevent Safari's field-focus zoom.

Editor tests run in Chromium. `NotebookMenu.test.tsx` also runs in WebKit to guard real-click user
activation and browser clipboard writes. `DataTable.test.tsx` also runs in WebKit: first pick and
Clear keep small and paged tables the same height at 320 and 390 px, and the complete table controls
fit 320 px without selection adding horizontal scroll. Chromium grants only `clipboard-write`.
WebKit receives no permission grants. Automation does not prove real Safari's clipboard, popup or
share-sheet permissions.

Browser-mode shortcut tests resolve `Mod` with `readKeyboardPlatform` from
`@typerionlabs/ui/keyboard-platform`, matching the app's registrations. Playwright's default WebKit
user agent names Macintosh even on Linux, so TanStack's default detector can send Command while
the app expects Control. The Dependencies sheet-to-drawer test covers those mismatched fields.

`DisplayFrame.test.tsx`, `cellRuntimeView.test.tsx` and `ChartData.test.tsx` also run in WebKit for
sandbox-frame gestures, focus and chart footers. `chartZoom.spec.ts` proves Vega-Lite, Plotly and
Matplotlib zoom in Chromium and WebKit. `chartGestures.touch.spec.ts` proves phone scrolling,
held brushing, pinch zoom, hints and reset through the real language lanes.
The reader's recording regression checks that a figure draw failure remains a failed-cell fact with an
error string, without pinning the message's wording or punctuation.
Reader-island and recording fixtures produce records in Chromium, matching the publishing recorder,
then exercise the saved page in each target engine. Firefox and WebKit checks consume those records
rather than running the recorder in those engines.
Formula paint checks respect a face's `font-display: block` period. Its fallback boxes have geometry,
but its glyphs are not painted.
`CellEditor.browser.test.tsx`, `lib/nearScreen.test.ts` and `NotebookArticle.browser.test.tsx` also run
in WebKit for deferred editor focus and near-screen admission.
`matplotlibChart.test.ts` skips WebKit on Linux because Matplotlib's native libraries intermittently
hang while loading there. Chart zoom stays covered in WebKit by `chartZoom.spec.ts`.

`ui` tests run in Chromium. `recipes/button.test.tsx` also runs in WebKit, where a truncating button's
label must keep its first letters once it overflows.

Tests that inspect resting feedback must move the pointer away first. Removing a hovered control
does not move the browser's pointer, so its replacement can inherit hover. In forced colors,
buttons draw a dotted hover contour and a solid keyboard-focus ring.

Speech tests settle the polite announcer's native startup before replacing its clock or observing new
messages. Earlier cases' queued announcements must finish before the next observation starts.

Idle-preparation tests use non-interactive probes and explicitly release idle callbacks, held loads
and fake timers. Intent tests move the pointer away before mounting a trigger, then hover it
deliberately. An inherited hover is an intent call, not an idle-queue call. Unmount and settle
outstanding load caps before restoring the scheduler, including after a failed assertion.

In timer-driven hover checks, wait for the control's actual hover state before advancing time.
Register real-timer cleanup with `onTestFinished` before the first assertion.

E2e startup opens a disposable draft before timed cases, so cold dev-server compilation does not consume
their assertion time. Each case still starts with its own browser storage.
Page actions time out after 30 seconds, independently of longer language-startup test budgets.

The shared `TEST_ASSET_FIXTURES` watches failed requests across the test context's pages and sandbox
frames. If a test fails or times out after `net::ERR_NETWORK_CHANGED`, its report gains an
`environment fault` annotation and this extra error line, preserving the original failure:

> the host's network changed during this test: environment fault, rerun is legitimate

The fixture never retries, skips or changes a test's status. Passing tests and other request errors
are not labeled. Both apps already import this core export. Hosted picks up the diagnostic when
its core submodule advances.

Loopback immunity is unproven: no host network settings were changed to test it.
Chromium's [socket-pool IP-change handler](https://github.com/chromium/chromium/blob/main/net/socket/transport_client_socket_pool.cc)
flushes with `ERR_NETWORK_CHANGED` without a hostname exemption. Its narrower IPv6 temporary-address
exception is [enabled by default](https://github.com/chromium/chromium/blob/main/net/base/features.cc).
No supported launch option was established as protection. Playwright's `internetdisconnected` abort
produces a different error, so the fixture-level regression simulates `net::ERR_NETWORK_CHANGED`
directly rather than treating a disconnection as proof of a host change.

`runaway.spec.ts` waits for the watchdog's lost-cell notice before closing the frozen visit and
reopening its notebook. It covers normal CPU speed and sixfold Chromium CPU
throttling. Keep clock updates out of the frozen visit: Playwright evaluates them in every frame,
including the runtime frame whose event loop cannot answer.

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
Each notebook keeps its own sandbox host, `<id>.localhost:5381`.

`bun run dev:tailscale`, or `bun run dev --tailscale`, also serves the app at
`https://mac.tail1234.ts.net:5380` and its sandboxes at `https://mac.tail1234.ts.net:5381`.
The proxies bind only to the Tailscale addresses and use the device's Tailscale HTTPS certificate.
If certificates are unavailable, the command reports its HTTP fallback, which lacks secure browser APIs.
It does not change Tailscale or network settings.

The local app has no accounts, issues no cookies, and stores notebooks in origin-scoped browser
storage. The tailnet launcher sets `VITE_SANDBOX_SEPARATION=cookie-free-port`, which the local host
passes as `sandboxSeparation`. This explicitly permits its sandbox on the same host at another port.
Before creating each shared-host runtime, the guard checks `document.cookie` and refuses if any cookie
is present, naming the host whose cookies to remove. It still refuses the app's own origin, the same
port under another scheme, and parent or child hosts. Localhost sandbox hosts stay unchanged.

Without that setting, sandbox isolation remains `host`. Hosted apps keep that default because their
sign-in cookies are host-scoped, not port-scoped. Cookie-free port isolation is not suitable for them,
including apps that issue HttpOnly cookies, which `document.cookie` cannot inspect.

## Storybook

`bun run storybook` serves one Storybook at `http://127.0.0.1:6008` that shows the `ui` and editor
stories together. Each workspace's own Storybook runs beside it, `ui` at port 6006 and the editor at
6007, and the composed one shows them as refs. `bun run storybook:tailscale`, or
`bun run storybook --tailscale`, also serves all three on your tailnet through proxies bound only
to the Tailscale addresses. It uses Tailscale's HTTPS certificate when available and reports when
it falls back to HTTP. Storybook does not run notebook cells.

The sidebar keeps UI before Editor and sorts entries alphabetically within each group. Stories within
an entry keep their declaration order. The composed and workspace previews set Storybook's
`parameters.options.storySort` with `method: 'alphabetical'` and `includeNames: false`. Each workspace
sorts its own index before the composed Storybook reads it.

Story tests discover every story and run axe in all five reader modes. A separate control check runs
once in light mode at desktop width, then restores the viewport. Set `parameters.controls.include` on
the meta to the args that change its examples, or `controls.disable` for fixed examples. A variant can
narrow the list or set `argTypes.<name>.table.disable`. Hide handlers, refs, class names and JSX children.
Give string children a text control, and declare an explicit `argTypes` control when its initial arg is absent.

Editor story checks keep axe's page-landmark rule enabled. Give isolated components their page
context with a `<main>` wrapper. Stories that render a complete page use that page's own landmarks.

The Card stories use a transparent 1200 × 630 SVG for their blank preview. An image without a source
draws the browser's missing-image border, which looks clipped inside the card's rounded corners.

The control check uses Storybook's control inference and conditional visibility, flips each shown arg
once, and restores it. It compares the story root and its portals, including native input values and
computed styles. Generated IDs and animated opacity and transforms do not count as changes.
A failure names the story and control: pass the arg through `render`, or hide the control.

For a useful control whose effect needs input or time, put a one-line reason under
`parameters.controls.untested`, keyed by the control's name, beside the affected story. The check prints
these exceptions. Prove their effect through the interaction before adding one, and keep the list short.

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

For the library notebook catalog, fill once and prove the same files with upstream downloads blocked:

```sh
TYPERION_TEST_ASSETS_MODE=fill bun run --cwd apps/local e2e libraryNotebooks.spec.ts --project desktop --workers 1 --retries 0
TYPERION_TEST_ASSETS_MODE=strict bun run --cwd apps/local e2e libraryNotebooks.spec.ts --project desktop --workers 1 --retries 0
```

Use the same `TYPERION_TEST_ASSETS` directory for both runs if overriding the default. Strict mode
refuses a missing or corrupt file before making any upstream request. A failed fill is a dependency
preparation failure, not a notebook pass obtained by rerunning.
The Live earthquakes notebook is separate: `replayLibraryFeeds` answers its USGS URL from the
committed `packages/library/src/replays/usgs-all-day.json`, so this spec checks the notebook's
computation, not the live feed's availability.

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

Local e2e Chromium browsers and persistent runtime-file profiles use Mockttp over the same cache to
preserve the browser's native HTTP cache. Other e2e engines and Vitest contexts use route replay.
Proxy certificates are trusted only by the test browser. Upstream downloads still verify TLS.
Replays declare the decoded body length, so cached streaming reads retain every pinned byte.
