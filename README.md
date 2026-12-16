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

The app opens at <http://127.0.0.1:5280> and keeps your notebooks as files in that folder. Leave the
folder out to keep them in the browser. See the [`typerion` README](packages/typerion/README.md) for
options.

## Write a notebook

Start with the [author guide](packages/library/src/guide/start.md), or open an example in the app's
library and choose **Edit a copy**. The [format specification](packages/format/SPEC.md) defines the
file.

## Check a notebook file

Find type errors and file problems without running any cell:

```sh
npx --yes @typerionlabs/check@latest notebook.typerion.md
```

See the [checker README](packages/check/README.md) for its output and exit codes.

## Develop

You need [Bun](https://bun.sh/) 1.4.0. To run the app from a clone:

```sh
git clone https://github.com/typerionlabs/typerion.git
cd typerion
bun install
bun run --cwd packages/typerion build
mkdir -p ~/notebooks
bun packages/typerion/dist/cli.js ~/notebooks
```

To work on it, `bun run dev` serves the app at <http://127.0.0.1:5380>. Before you send a change, run:

```sh
bun run check
bun run comment-fmt:check
bun run fallow:audit
```

Run a package's tests with its own script, such as `bun run --cwd packages/format test`.
[Development and testing](docs/development.md) covers the rest, and [`AGENTS.md`](AGENTS.md) holds
the code conventions.

## Packages

| Path                                               | What it is                                          |
| -------------------------------------------------- | --------------------------------------------------- |
| [`packages/format`](packages/format/)              | The notebook file format and its parser.            |
| [`packages/python`](packages/python/)              | Python loading and package resolution.              |
| [`packages/lua`](packages/lua/README.md)           | LuaRocks package resolution.                        |
| [`packages/compiler`](packages/compiler/)          | Checking and compiling notebooks.                   |
| [`packages/runtime`](packages/runtime/)            | Running cells in the browser.                       |
| [`packages/library`](packages/library/README.md)   | Built-in notebooks, constants and the author guide. |
| [`packages/ui`](packages/ui/README.md)             | The design system.                                  |
| [`packages/editor`](packages/editor/README.md)     | The editor, reader pages and app shell.             |
| [`packages/check`](packages/check/README.md)       | The `@typerionlabs/check` command.                  |
| [`packages/typerion`](packages/typerion/README.md) | The `typerion` command that serves the local app.   |
| [`packages/run`](packages/run/README.md)           | Runs notebooks in headless Chromium. Private.       |
| [`apps/local`](apps/local/)                        | The local app.                                      |
| [`tools/config`](tools/config/)                    | Shared build, lint and test configuration.          |
| [`tools/repo`](tools/repo/)                        | Dev servers, test assets and repository checks.     |
| [`tools/library-builds`](tools/library-builds/)    | Builds library readers, recordings and cards.       |
| [`tools/storybook`](tools/storybook/)              | Composes the UI and editor Storybooks.              |

Another app can build on these packages through the extension points in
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
