# Repository scripts

Run these commands from the repository root with `bun run <script>`, unless a workspace is named. See [development and testing](development.md) for server ports and cached dependencies.

## Scripts

The local workspace also provides `e2e:built` and `preview`. Run
`bun run test:timing` for wall-clock budgets. Run
`bun run --cwd apps/local e2e:built e2e/firstLoad.spec.ts --project desktop` for the scripts the home
page and a library article preload, by count and gzipped weight. It builds the runtime and app, then serves the app
through Vite preview with its configured sandboxes on the next port. `preview` serves existing builds, so build the
runtime and app first when using it directly. The dev-mode specs skip these built-only cases,
including the large notebook's layout shifts while it scrolls, so the root `e2e` runs `e2e:built`
after them. A skip is not budget coverage.

`layoutStability.spec.ts` checks browser errors directly, since Vite forwards them to the terminal
in development but preview does not. Its shift diagnostics use a text node's containing element
for markup and scoped measurements, with shift times and before/after rectangles in the attachment.
Both `e2e` and `e2e:built` run it, including status rechecks, a returning Preview, and reloads of saved
edits and recovered journals through delayed prose preparation.

`e2e:runtime-files` runs the shared runtime files spec on its own dev server, with
`VITE_RUNTIME_FILES_ORIGIN` set to `runtime.localhost` at the port after the sandboxes'. The local
dev server serves that origin itself whenever the variable names one under `localhost`. It starts at
once and fills each pinned Python and R file from the shared machine cache above.
`test:timing` runs parser, runtime and editor budgets, then the app's `e2e:timing`, with one worker
and no file parallelism. It retains the same budgets. Parser blowups need a time bound because a
regular expression's internal work is opaque. Interactive tests measure latency, not just completion.
The app's three server configurations run in sequence. Persistent runtime-file contexts use
[Mockttp's HTTPS proxy](https://github.com/httptoolkit/mockttp/blob/main/docs/setup.md#mocking-https)
over the same disk cache, so Chromium retains its real HTTP cache. Each browser trusts only that
proxy's generated certificate, in memory. Upstream downloads still verify TLS. Each timing case
checks that revisits download no runtime bytes, then compares three revisits with the shared origin
served, blocked and unset. The ordinary e2e runs skip those tagged budgets.

Speech tests advance announcement timers virtually. Their log observer counts a replacement entry
even when it repeats an expired entry's words.

| Script                | What it does                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `builds:write`        | Writes each library notebook's reader build into `packages/library`, with the network. Rerun it after a library notebook, its lock, the compiler or the reader changes.                                                                                                                                                                                                                                    |
| `cards:write`         | Shoots each library notebook's preview card, in each theme, into `packages/library`, from the served app `TYPERION_CARDS_ORIGIN` names. Rerun it after a notebook's opening figure changes.                                                                                                                                                                                                                |
| `check`               | Runs every workspace's uncached typecheck, then checks formatting and lint with Vite+.                                                                                                                                                                                                                                                                                                                     |
| `comment-fmt:check`   | Checks that comments are wrapped and formatted.                                                                                                                                                                                                                                                                                                                                                            |
| `dev`                 | Builds the styles and the runtime's sandbox pages, then runs the local app and rebuilds the styles as they change.                                                                                                                                                                                                                                                                                         |
| `dev:tailscale`       | Runs `dev` and also serves the cookie-free local app and its sandboxes on the tailnet. Uses the device's HTTPS certificate when available and reports an HTTP fallback otherwise. See [Dev server](development.md#dev-server).                                                                                                                                                                             |
| `e2e`                 | Builds `ui`'s and the editor's styles, then runs the local app's Playwright specs on its own dev server and its built-only specs on a production build.                                                                                                                                                                                                                                                    |
| `emmylua:build`       | Rebuilds the Lua checker's WebAssembly from pinned EmmyLua sources and patches, normalizing every patch target's line endings and checking artifacts for local source paths.                                                                                                                                                                                                                               |
| `fallow:audit`        | Finds dead code, unused exports and dependencies, and dupes.                                                                                                                                                                                                                                                                                                                                               |
| `gate`                | Runs a shadow gate from a clean committed checkout: `bun run gate -- <base-ref>`. `--plan` prints suites and reasons. `--head <revision>` selects a historical diff in plan mode. Static checks and critical guards precede package matrices. Fallow uses the selected base. Dependencies, shared tooling and unknown boundaries select everything. Failures return nonzero. The full pass stays required. |
| `prepare`             | Installs the Git hooks, then generates each workspace's Panda code in dependency order.                                                                                                                                                                                                                                                                                                                    |
| `records:write`       | Records each library notebook's first render, with its figures and whole tables, into `packages/library`, from the served app `TYPERION_RECORDS_ORIGIN` names. Rerun it after a library notebook changes, which its check fails on, or when the frames have changed: `recordedSizing.spec.ts` fails once a recorded height drifts, and the check warns before that.                                        |
| `storybook`           | Serves the `ui` and editor Storybooks, composed into one at `127.0.0.1:6008`.                                                                                                                                                                                                                                                                                                                              |
| `storybook:tailscale` | Runs `storybook`, and also serves every Storybook on this machine's tailnet.                                                                                                                                                                                                                                                                                                                               |
| `test`                | Runs every workspace's `test` script, uncached.                                                                                                                                                                                                                                                                                                                                                            |
| `test-assets`         | Fills and verifies the shared machine runtime cache, prunes entries unused for 30 days, and reports network use.                                                                                                                                                                                                                                                                                           |
| `test:timing`         | Runs tagged parser, runtime, editor and e2e wall-clock budgets serially with one worker.                                                                                                                                                                                                                                                                                                                   |
| `tsrs:build`          | Rebuilds the compiler's vendored tsrs from its pinned release and patch. `--check` compares instead.                                                                                                                                                                                                                                                                                                       |
| `typecheck`           | Runs every workspace's `typecheck` script, uncached.                                                                                                                                                                                                                                                                                                                                                       |

## Editor workspace

Run with `bun run --cwd packages/editor <script>`.

| Script      | What it does                                                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `campaign`  | Runs 5,000 Node ordering sequences by hand, in bounded replay workers. Prints the seed and any shrunk failure with its replay command. Never runs in CI. Accepts `--seed`, `--runs` and `--path`. |
| `codegen`   | Generates the editor's Panda styles and design-system library.                                                                                                                                    |
| `dev`       | Generates styles, then watches the design-system library.                                                                                                                                         |
| `storybook` | Serves editor stories on port 6007.                                                                                                                                                               |
| `test`      | Runs editor Node and browser suites after building the runtime pages.                                                                                                                             |
| `test:node` | Runs only editor Node suites, without building or starting browser pages. Accepts file filters.                                                                                                   |
| `typecheck` | Checks editor TypeScript without emitting files.                                                                                                                                                  |

## Typerion package

Run with `bun run --cwd packages/typerion <script>`.

| Script        | What it does                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build`       | Builds the runtime's pages and the local app, with its runtime files origin beside it, into `dist`, then bundles the `typerion` command beside them.          |
| `prepack`     | Runs `build`, so a packed tarball always holds a current app.                                                                                                 |
| `test`        | Runs the package's Node suites. The packed suite is skipped.                                                                                                  |
| `test:packed` | Runs `build`, packs the tarball, installs it offline into a temporary folder, then starts it under Node and under Bun and runs a TypeScript cell in Chromium. |
| `typecheck`   | Checks the package's TypeScript without emitting files.                                                                                                       |
