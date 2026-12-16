# Checking and publishing

## Check on your machine

```sh
npx --yes @typerionlabs/check@latest notebook.typerion.md --json
```

Run it after each edit, as its own command once the file is written, and before you hand the notebook
over or publish it. If it can't run, tell the author the notebook is unchecked.

It needs Node 22 or later, runs no cell, and sends nothing to Typerion. It reads the whole file:

- TypeScript, Python and Lua cells get the editor's own type checkers.
- R cells get R's own parser.
- npm packages' types are fetched, as the editor fetches them.
- A PyPI package outside Pyodide's own needs its pin in the lock, which the editor writes. The check
  can't look PyPI up, so it reports a missing pin as an error.

Its output and exit code:

- It prints `[]` and exits 0 for a clean notebook.
- Otherwise it prints one object per problem: `cell` (its name, or `null` for the file), `line` and
  `column` (1-based, within the cell, or within the file when `cell` is `null`), `severity` (`error`,
  `warning` or `info`), `message` (the editor's wording) and `language`. It exits 1 when one is an
  error, and 0 for warnings alone.
- It exits 2 when the file can't be read or checked, or the arguments are wrong.

Fix what it reports. Problems it can't see, such as a Python package that won't install or code that
throws, show only when the notebook runs.

## Open it in the editor

Open the notebook in Typerion and fix the problems the editor reports. Run its cells and try its
controls: a clean check does not prove that the notebook runs correctly.

Without a shell, ask the author to open the notebook in the editor. See `connect`.

## Publishing

A host provides account saving and publishing. Follow its instructions, and publish only when the
author asks.
