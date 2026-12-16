# Typerion

Notebooks that run in the reader's browser.

Typerion is a notebook for TypeScript, Python, R, SQL and Lua. A notebook is one `.typerion.md` file
of text, code and data cells. Cells share values, and a reader gets the notebook as an article whose
controls and charts run in their own browser.

Write and publish notebooks at [typerion.dev](https://typerion.dev). This repository is Typerion's
open core: the notebook format, its checkers, the runtime, the design system, the editor and a local
app that runs on your own machine.

## Run it on your machine

With Node 22 or later:

```sh
npx @typerionlabs/typerion ~/notebooks
```

The command opens the app at <http://127.0.0.1:5280> and keeps your notebooks as files in the folder
you name. Leave the folder out to keep notebooks in the browser instead. Press Ctrl+C to stop it.

The [`typerion` command's README](packages/typerion/README.md) covers its options, the folder of
notebooks and network use.

## Write a notebook

Start with the [author guide](packages/library/src/guide/start.md). It covers the file format,
sharing values between cells, controls, charts and package pins. For an example, open the app's
library and choose **Edit a copy**. The [format specification](packages/format/SPEC.md) defines the
saved file.

## Check a notebook file

The standalone checker checks a file without running any cell. Build it from a clone, as in
[Develop](#develop):

```sh
bun run --cwd packages/check build
bun packages/check/dist/cli.js notebook.typerion.md --json
```

A clean check prints `[]`. See the [checker README](packages/check/README.md) for its output, exit
codes and network use.

## Develop

You need [Bun](https://bun.sh/) 1.4.0, the version pinned in `package.json`. To run the app from a
clone:

```sh
git clone https://github.com/typerionlabs/typerion.git
cd typerion
bun install
bun run --cwd packages/typerion build
mkdir -p ~/notebooks
bun packages/typerion/dist/cli.js ~/notebooks
```

To work on it, start the dev server:

```sh
bun run dev
```

The dev server serves the app at <http://127.0.0.1:5380>. Before you send a change, run:

```sh
bun run check
bun run comment-fmt:check
bun run fallow:audit
```

Run a package's tests with its own script, such as `bun run --cwd packages/format test`.
[Development and testing](docs/development.md) covers servers, ports, browsers and the full suites.
[`AGENTS.md`](AGENTS.md) holds the code conventions and package boundaries.

## Packages

| Path                                               | Responsibility                                                                   |
| -------------------------------------------------- | -------------------------------------------------------------------------------- |
| [`packages/format`](packages/format/)              | Notebook file format, parsing, schemas and shared value formatting.              |
| [`packages/python`](packages/python/)              | Pinned Python loader, package resolution and wheel contract.                     |
| [`packages/lua`](packages/lua/)                    | LuaRocks resolution, source-rock verification and module contract.               |
| [`packages/compiler`](packages/compiler/)          | Notebook checking, compilation and dependency resolution.                        |
| [`packages/runtime`](packages/runtime/)            | Browser execution, language workers, signals and sandboxed output.               |
| [`packages/library`](packages/library/README.md)   | Built-in notebooks, constants and the author guide.                              |
| [`packages/ui`](packages/ui/README.md)             | Design-system components, tokens, fonts and recipes.                             |
| [`packages/editor`](packages/editor/)              | Notebook editing, reader pages and app extension points.                         |
| [`packages/check`](packages/check/README.md)       | Standalone `@typerionlabs/check` command for checking notebook files.            |
| [`packages/typerion`](packages/typerion/README.md) | The `typerion` command that serves the local app.                                |
| [`packages/run`](packages/run/README.md)           | Private command for running notebooks in headless Chromium and recording output. |
| [`apps/local`](apps/local/)                        | Browser-local app for creating, saving and running notebooks.                    |
| [`tools/config`](tools/config/)                    | Shared build, lint and test configuration.                                       |
| [`tools/repo`](tools/repo/)                        | Development servers, test assets and repository checks.                          |
| [`tools/library-builds`](tools/library-builds/)    | Generates library reader builds, recordings and preview cards.                   |
| [`tools/storybook`](tools/storybook/)              | Composes the UI and editor Storybooks.                                           |

Other apps can build on these packages through the store, route, panel and menu extension points in
[Extending the app](docs/extending.md).

## Contributor reference

These docs explain how core works, for contributors changing it. To write notebooks, read the
[author guide](packages/library/src/guide/start.md) instead.

- [Development and testing](docs/development.md): setup, servers, test ports, caches and CI. Start here.
- [Authoring](docs/authoring.md) and [charts](docs/charts.md): how cells, controls, data, tables and
  figures behave.
- [Languages and packages](docs/languages.md): Python, R, Lua, SQL, shared types and pins.
- [Editor](docs/editor.md) and [presentation](docs/presentation.md): editing, runs, layouts and readers.
- [Notebook versions](docs/versions.md): the whole-notebook versions behind History.
- [Compiler](docs/compiler.md) and [runtime](docs/runtime.md): checking, imports, execution and
  recording.
- [Extending the app](docs/extending.md): stores, slots and page frames, for building your own app on
  core.
- [Scripts](docs/scripts.md): every root script and what it does.

## Contributing

Issues and discussions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull
request.

## Security

Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes, not in a public issue.

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
