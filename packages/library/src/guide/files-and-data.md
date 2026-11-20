# Files and data

## Data cells

A data cell is a small table in the file, as CSV. Other cells read its `rows`, and with a `key=`
column, each row by its key from `byKey`, or from `byName` when the key column is `name`. A key or
`set=` column named in letters, digits and underscores also names its type, such as `StarName` for
`star_name`. Each column keeps its type: numbers, booleans, dates or text. A `key=` or `set=` column
stays text, even `1, 2, 3`, so a misspelled value is a type error: compare it with text, or cast it in
SQL. Python reads a row as a dict, and R reads the table as a data frame.

A fence names its key, sets and types, as ` ```csv {#planets key=name set=kind types="born:date"} `.
Each key is unique and never blank. A set of more than 20 values warns, since it reads better as text.
A column's type comes from its values unless `types=` says otherwise. A checkbox is `true` or `false`,
`yes` or `no`, `y` or `n`, `1` or `0`, `✓` or `✗`, or `checked` or `unchecked`. A column of only `1`
and `0` reads as numbers, so name it a checkbox with `types="done:boolean"`. A date is `2026-03-13`, and
a date and time names its zone, as `2026-03-13T09:00Z`.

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

A SQL cell asks a question of other cells' tables, and DuckDB answers it in the browser. Its result is a
table too, exported as `rows`. A query names a cell's table as `cell.<name>`, with the cell's dashes as
underscores, an exported array of objects as `cell.<name>.<export>`, and a value as
`$cell.<name>.<value>`. TypeScript types the result's rows once the cell has run. See
`cells-and-values`.

## A reader's file

`file()` asks the reader for a file, which never leaves their browser. Each language reads it with its
own tools: a `File` in TypeScript, a path-like `File` in Python, and a path in R. See `inputs`.

## Bigger data

A notebook carries no data files of its own yet, so a table goes in a data cell, and the whole file is
the notebook. A larger table can be read from a public URL whose server lets other sites read it, as a
raw GitHub file or a gist's does, the way each language reads any URL:

- **TypeScript:** `fetch(url)`.
- **Python:** `pandas.read_csv(url)`, `requests`, `urllib`, or `await pyfetch(url)` from `pyodide.http`.
  See `python`.
- **R:** `read.csv(url)`. See `r`.

A site that doesn't let other sites read it can't be read from a notebook: the cell stops and says it
couldn't read the address. Paste such data into a data cell instead.
