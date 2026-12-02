# Checking and publishing

## Check on your machine

```sh
npx --yes @typerionlabs/check@latest notebook.typerion.md --json
```

After each edit, check the file before handing it over or publishing it. Run the command on its own,
once the file is written. If it can't run, tell the author the notebook is unchecked, rather than
assume it works.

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

## Open it in the editor

Open the notebook in Typerion and fix the problems the editor reports. Run its cells and try its
controls: a clean check does not prove that the notebook runs correctly.

Without a shell, ask the author to open the notebook in the editor. See `connect`.

## Publishing

A host provides account saving and publishing. Follow its instructions.

Check with the author before publishing a notebook.
