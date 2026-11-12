# Checking and running

## Check on your machine

```sh
npx --yes @typerionlabs/check@latest notebook.typerion.md --json
```

`@typerionlabs/check` isn't on npm yet. If `npx` can't find it, give the author the file unchecked,
and say so.

Run it as a command of its own, once the file is written: a shell that refuses a chain of commands
runs it alone. If it can't run, tell the author the notebook is unchecked, rather than assume it
works.

It needs Node 22 or later, runs no cell, and sends nothing to Typerion. It type-checks TypeScript and
Python cells with the editor's own checkers, parses R cells with R's own parser, and reads the whole
file. It fetches the types of the npm packages the notebook imports, as the editor does. It can't look
a PyPI package up: one outside Pyodide's own packages needs its pin in the lock, which the editor
writes, and until then the check reports it as an error.

- It prints `[]` and exits 0 for a clean notebook.
- Otherwise it prints one object per problem: `cell` (its name, or `null` for the file), `line` and
  `column` (1-based, within the cell, or within the file when `cell` is `null`), `severity` (`error`,
  `warning` or `info`), `message` (the editor's wording) and `language`. It exits 1 when one is an
  error, and 0 for warnings alone.
- It exits 2 when the file can't be read or checked, or the arguments are wrong.

Fix what it reports before you hand the notebook over. Problems it can't see, such as a Python package
that won't install or code that throws, show only when the notebook runs.

## Run on your machine

```sh
npx --yes @typerionlabs/run@latest notebook.typerion.md --json
```

It checks the file first, and runs nothing when that finds an error. Then it runs every cell in a
headless browser and prints how each ended: `ok` is true when every cell finished and nothing threw
outside a cell, and each of `cells` has its `status` (`finished`, `failed`, `skipped`, `timed-out` or
`not-run`), a failed cell's `error`, and `missingPackage` when the failure names a package it couldn't
load. It exits 0 when every cell finished, 1 when one didn't or the check found an error, and 2 when the
file couldn't be read, the arguments are wrong, or no browser could start.

Controls keep their default values, and nothing is clicked, so a cell that only fails for some
setting passes. It reads none of the author's files, and imports only the library's notebooks.
`--timeout=600` gives the whole run 600 seconds, rather than 300. `@typerionlabs/run` isn't on npm
yet either.

## Publishing

Saving a notebook to an account and publishing it as a page are a host's. Its own instructions say
how.
