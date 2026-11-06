# Typerion

The open core of Typerion, a notebook app: the notebook format, its checkers, the runtime, the design
system, the editor, and a local app that runs notebooks in the browser. The hosted service lives in a
separate repo that builds on this one.

## Install and check

```sh
bun install
bun run check
bun run test
```

## Scripts

| Script              | What it does                                                 |
| ------------------- | ------------------------------------------------------------ |
| `check`             | Formats, lints and type-checks the repo with Vite+.          |
| `comment-fmt:check` | Checks that comments are wrapped and formatted.              |
| `fallow:audit`      | Finds dead code, unused exports and dependencies, and dupes. |
| `prepare`           | Installs the Git hooks in `.vite-hooks` after `bun install`. |
| `test`              | Runs every workspace's `test` script.                        |
| `typecheck`         | Runs every workspace's `typecheck` script.                   |
