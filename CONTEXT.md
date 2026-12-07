# Context

Typerion's domain terms. Use them in code, comments and commits.

## Notebooks and cells

- **Notebook:** an ordered list of cells that reads as an article and runs as a program.
- **Notebook file:** a notebook saved as Markdown, `<name>.typerion.md`, with `typerion: 1` in its front
  matter.
- **Cell:** one unit of a notebook, either code (TypeScript, Python, R or SQL), text or data.
- **Cell name:** a cell's unique name, also its import specifier (`cell:<name>`). New cells count up
  from `cell-1`, and a deleted name is never reused.
- **Text cell:** Markdown prose that can hold live values, formulas, citations and diagrams.
- **Data cell:** a typed table edited in a grid and saved as CSV.
- **Export:** a value a cell shares with the cells below it: `export` in TypeScript, `__all__` in Python,
  `#' @export` in R.
- **Import:** a cell's typed read of an earlier cell's exports, or of another notebook's.
- **Cell ownership:** a value belongs to the cell that made it. Readers cannot change its supported
  data: JavaScript plain data is frozen, Python imports get private copies, and ordinary R data uses
  copy-on-modify. Stateful capabilities and SQL session state are outside the current guarantee.
- **Exports cell:** the last code cell, whose exports are what the notebook shares with other notebooks.
- **Value model:** the language-neutral shape values take when they cross between languages.
- **Lock:** the closing block of a notebook file that pins each package to a version.
- **Data file:** a file a notebook's cells read by its path in the notebook's `data/` folder, such as
  `data/stars.csv`. The lock's `[data]` table pins each one by its SHA-256.
- **Package:** a third-party library a cell imports from npm, PyPI, CRAN or LuaRocks.

## Running

- **Runtime:** the engine that runs cells, tracks what each reads, and re-runs what a change affects.
- **Sandbox:** the separate origin where cell code runs, cut off from the app's document, storage and
  cookies.
- **Frame:** a cell's iframe on the sandbox origin, where its display draws.
- **Signal:** a value that can change in place. Reading one makes a cell re-run when it changes.
- **Control:** an input a cell declares, such as a slider, menu or date, whose value is a signal.
- **Display:** what a cell shows: a table, chart, SVG or canvas.
- **Pick:** a reader's selection in a chart or table, readable by other cells as typed rows.
- **Checker:** the type-checker for a notebook's TypeScript, Python and R cells. It runs in the editor and
  as `@typerionlabs/check`.

## Authoring and reading

- **Edit mode:** the editor, where an author writes and runs cells.
- **Read mode:** the article view, which shows each cell's chosen parts (code, output or both) and no
  editor.
- **Draft:** the working copy of a notebook, saved as the author edits.
- **Version:** a published snapshot of a notebook, identified by its content hash.
- **Publish:** turning a draft into a new version that readers can open at a stable address.
- **Record:** the recorded first render of a version, which paints the article before any runtime
  starts.
- **Card:** a notebook's preview picture, from its chosen preview cell or first figure.

## Shared content

- **Library:** Typerion's standard library: the constants sets every notebook can import.
- **Constants set:** a named set of published constants, each with its value, unit, meaning and
  source, imported as `typerion:constants/<set>`.
- **Guide:** the instructions that teach agents to write, check and run notebooks.
