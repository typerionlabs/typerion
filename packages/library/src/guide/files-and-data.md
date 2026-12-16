# Files and data

## Data cells

A data cell is a small table in the file, as CSV. Other cells read its `rows`, and with a `key=`
column, each row by its key from `byKey`, or from `byName` when the key column is `name`. Python reads
a row as a dict, R reads the table as a data frame, and Lua reads rows as tables.

A fence names its key, sets and types, as ` ```csv {#planets key=name set=kind types="born:date"} `.

- Each key is unique and never blank.
- A `key=` or `set=` column stays text, even `1, 2, 3`: compare it with text, or cast it in SQL.
- A key or set column named in letters, digits and underscores also names its type, such as
  `StarName` for `star_name`, so a misspelled value is a type error.
- A set of more than 20 values warns, since it reads better as text.
- Any other column's type comes from its values: numbers, booleans, dates or text. `types=` overrides
  it.
- A checkbox is `true` or `false`, `yes` or `no`, `y` or `n`, `1` or `0`, `✓` or `✗`, or `checked` or
  `unchecked`. A column of only `1` and `0` reads as numbers, so mark it a checkbox with
  `types="done:boolean"`.
- A date is `2026-03-13`. A date and time names its zone, as `2026-03-13T09:00Z`.

````markdown
---
typerion: 1
title: 'Planets'
---

```csv {#planets key=name set=kind}
name,kind,moons
Mercury,rocky,0
Earth,rocky,1
Jupiter,giant,95
```

```ts {#earth read="code output"}
import {byKey} from 'cell:planets';

export const moons = byKey['Earth']?.moons;
```
````

## SQL cells

A SQL cell queries other cells' tables with DuckDB, in the browser. Its result is a table too, exported
as `rows`. See `cells-and-values`.

- `cell.<name>` is a cell's table, with the cell name's dashes as underscores.
- `cell.<name>.<export>` is an exported array of objects.
- `$cell.<name>.<value>` is a single value.

TypeScript types the result's rows once the cell has run.

## A reader's file

`file()` asks the reader for a file, which each language reads with its own tools: a `File` in
TypeScript, a path-like `File` in Python, and a path in R. In Lua, `tostring(file)` gives its path. See
`inputs`.

## Bigger data

Read a larger table from a public URL whose server lets other sites read it, such as a raw GitHub file
or a gist. Each language reads it as it reads any URL:

- **TypeScript:** `fetch(url)`.
- **Python:** `pandas.read_csv(url)`, `requests`, `urllib`, or `await pyfetch(url)` from `pyodide.http`.
  See `python`.
- **R:** `read.csv(url)`. See `r`.

When a server doesn't let other sites read it, the cell stops and says it couldn't read the address.
Paste such data into a data cell instead.
