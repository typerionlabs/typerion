# Typerion

Typerion is a notebook app that runs TypeScript, Python, R, SQL and Lua in the browser.
A notebook is a `.typerion.md` file with code, text and data cells whose values can feed other cells,
interactive controls and charts.

This repository contains the notebook format, checkers, runtime, design system, editor and local app.
The hosted service lives in a separate repository and builds on these packages.

## Quick start

Use [Bun](https://bun.sh/) 1.4.0, the version pinned in `package.json`.
Run these commands from the repository root after cloning:

```sh
bun install
bun run dev
```

Open <http://127.0.0.1:5380>. Choose **New notebook** to start writing,
or open a `.typerion.md` file as a new browser-local draft.
The home page also links to example notebooks.

Drafts are saved in this browser's IndexedDB storage. Use **Download** to keep a separate
`.typerion.md` copy, including unsaved edits. Private windows lose their drafts when closed.

The app serves notebook code on sandbox origins separate from the app.
Python, R and Lua load their browser interpreters when needed.
Package and interpreter downloads need a network connection until cached.

Stop the dev servers with Ctrl+C.
For access from another device through Tailscale, see [development](docs/development.md#dev-server).

### Check the checkout

```sh
bun run check
bun run comment-fmt:check
bun run --cwd tools/repo test
bun run fallow:audit
```

`check` runs type checking, formatting checks and lint across the workspace.
The test command above runs repository-tooling tests, including the scripts documentation check.
It is a quick checkout check, not the notebook runtime's test suite.

Run a package's tests with its own script, for example:

```sh
bun run --cwd packages/format test
```

The complete workspace test command is `bun run test`, reserved for CI and shared-tooling changes.
Browser tests need Playwright's browsers. See [test setup](docs/development.md#test-servers)
for ports and [dependency caching](docs/development.md#test-dependency-cache) for downloads.

## Check a notebook file

Build the standalone checker from this checkout. It needs Node 22 or later:

```sh
bun run --cwd packages/check build
node packages/check/dist/cli.js notebook.typerion.md --json
```

It runs no cell. A clean check prints `[]`. Errors exit with code `1`, while warnings alone exit
with `0`. Read stderr too, since it names checks that were skipped.
See the [checker README](packages/check/README.md) for output, limits and network use.

## Write a notebook

Start with the [author guide](packages/library/src/guide/start.md).
It explains the file format, sharing values between cells, controls, charts and package pins.
These are the same core topics that a host can serve to an agent.

For a complete example, open the local app's library and choose **Edit a copy**.
The [library catalog](packages/library/README.md#standard-library-catalog) describes the bundled
examples, including imports, data cells, SQL, charts and reader-selected files.

The [format specification](packages/format/SPEC.md) defines the saved file.
Use it when reading or writing notebooks outside the app.

## Repository map

Workspace packages are developed together. Import across workspaces only through their declared
package exports.

| Path                                             | Responsibility                                                                   |
| ------------------------------------------------ | -------------------------------------------------------------------------------- |
| [`packages/format`](packages/format/)            | Notebook file format, parsing, schemas and shared value formatting.              |
| [`packages/python`](packages/python/)            | Pinned Python loader, package resolution and wheel contract.                     |
| [`packages/lua`](packages/lua/)                  | LuaRocks resolution, source-rock verification and module contract.               |
| [`packages/compiler`](packages/compiler/)        | Notebook checking, compilation and dependency resolution.                        |
| [`packages/runtime`](packages/runtime/)          | Browser execution, language workers, signals and sandboxed output.               |
| [`packages/library`](packages/library/README.md) | Built-in notebooks, constants and the author guide.                              |
| [`packages/ui`](packages/ui/README.md)           | Design-system components, tokens, fonts and recipes.                             |
| [`packages/editor`](packages/editor/)            | Notebook editing, reader pages and app extension points.                         |
| [`packages/check`](packages/check/README.md)     | Standalone `@typerionlabs/check` command for checking notebook files.            |
| [`packages/run`](packages/run/README.md)         | Private command for running notebooks in headless Chromium and recording output. |
| [`apps/local`](apps/local/)                      | Browser-local app for creating, saving and running notebooks.                    |
| [`tools/config`](tools/config/)                  | Shared build, lint and test configuration.                                       |
| [`tools/repo`](tools/repo/)                      | Development servers, test assets and repository checks.                          |
| [`tools/library-builds`](tools/library-builds/)  | Generates library reader builds, recordings and preview cards.                   |
| [`tools/storybook`](tools/storybook/)            | Composes the UI and editor Storybooks.                                           |

`@typerionlabs/check` is currently the only non-private workspace package.
The other packages are internal workspace dependencies, not separate npm install instructions.

## Documentation

The root README is the starting point. Reference documentation keeps the details outside it.

- [Authoring](docs/authoring.md) and [charts](docs/charts.md): controls, data, text, tables and figures.
- [Languages and packages](docs/languages.md): Python, R, Lua, SQL, shared types and pins.
- [Editor](docs/editor.md) and [presentation](docs/presentation.md): editing, runs, layouts and readers.
- [Compiler](docs/compiler.md) and [runtime](docs/runtime.md): imports, execution, failures and recording.
- [Extending the app](docs/extending.md): stores, routes, slots and shared runtime files.
- [Development and testing](docs/development.md): local servers, Storybook, test ports and caches.
- [Scripts](docs/scripts.md): every root script and what it does.

Component API notes live in the [UI README](packages/ui/README.md).
Catalog and guide APIs live in the [library README](packages/library/README.md).

## Contribute

Read [AGENTS.md](AGENTS.md) for code conventions, package boundaries, accessibility and testing rules.
Use Bun to install dependencies and the workspace's `package.json` scripts to run Vite+.
Do not run Bun's own test runner for this repository.

Keep changes within the package that owns the behavior.
Add behavior documentation under `docs/` by subsystem, or in the relevant package's README.
Notebook-writing instructions belong in the shared author guide.

Validate changes in this order, stopping at the first failure:

1. `bun run check`.
2. `bun run comment-fmt:check`.
3. Test files you added or edited, plus existing files that directly exercise the same component.
   Use one browser unless the change concerns another.
4. `bun run fallow:audit`, with zero findings.

CI runs every package's tests, its consumers, both apps' end-to-end suites and every browser when a
change reaches `main`. Do not repeat the full run in a session. Changes to dependencies, the lockfile,
root configuration or shared tooling are the exception: run `bun run test`.
The [testing reference](docs/development.md) explains the full commands, coverage and infrastructure.

For component work, `bun run storybook` serves the composed UI and editor stories at
<http://127.0.0.1:6008>.

## Adding a language

1. Define its identity, fences, names, execution kind, runtime name and lock ecosystem in `format/languages`.
2. Complete `READ_ATTRIBUTES_BY_LANGUAGE` and `LANGUAGE_SYNTAX`, including import, export and rename syntax.
3. Complete `CHECKING_LANGUAGES`, with every editor feature and explicit `undefined` for absent capabilities.
4. Complete runtime lane, request and captured-graph hooks. Preserve message and recording names.
5. Complete `EDITING_LANGUAGES`: grammar, completion, starter, prompt, documentation and highlighting.
6. Use exhaustive switches. Pass lint, conformance, value-pair, library-run and first-load checks.

## Status and scope

The local app can create, open, edit, save, download and run notebooks.
The standalone checker checks files without running cells.
Checking cannot establish that a notebook executes successfully. Run it and try its controls too.

Account storage and publishing are supplied by a host, not by the local app.
Core exposes store and UI extension points without importing the hosted service.
Plans, business decisions and operations are kept outside this repository.
