# The notebook file

A notebook is one UTF-8 file named `<name>.typerion.md`, with LF line endings and a final newline. It
holds front matter, then its cells in order, then its closing blocks, with one blank line between
blocks:

````markdown
---
typerion: 1
title: 'Planets'
summary: 'How far each planet is from the Sun.'
---

<!-- cell intro -->

The planets, by their distance from the Sun.

```csv {#planets key=name}
name,distance
Mercury,0.39
Earth,1
Jupiter,5.2
```

```ts {#farthest read="code output"}
import {rows} from 'cell:planets';

export const farthest = rows.reduce((far, planet) => (planet.distance > far.distance ? planet : far));
```
````

The full specification, with every rule and error code, is `packages/format/SPEC.md` in Typerion's
source.

## Front matter

The file opens with a YAML mapping between two `---` lines.

- `typerion: 1` is required: the format's version.
- `title:` and `summary:` are quoted text. The page shows both above the first cell, so don't repeat
  them in a first heading or sentence.
- `preview:` names one of the notebook's cells, whose figure previews the notebook. The editor's
  **Use as preview** sets it.
- Any other key is kept as written.

## Code cells

A fence of backticks, opened by the cell's language and its attributes in braces, as
` ```ts {#series read="code output"} `. The fence is longer than any run of backticks in the code.

- **Languages:** `ts` (or `typescript`), `python` (or `py`), `r`, `lua`, `sql`, and `csv` for a data cell.
- **`#name`:** the cell's name, unique in the notebook: a lowercase letter, then lowercase letters,
  digits and dashes. Other cells import it by this name.
- **`read=`:** what read mode shows of the cell: `code`, `output` or both, space-separated in quotes.
  Without it, a reader sees the output only. `read=""` shows nothing. Give a cell that only fetches or
  prepares data `read=""`, unless the reader should see its exports as a raw line of values.
- Attributes are Pandoc's: `#id`, `.class`, `key=value` and `key="value with spaces"`. Unknown ones are
  kept, in order.

## Data, SQL and R cells

- **Data cell:** CSV in a `csv` fence, with a header row. Quote a value only when it holds a comma, a
  quote or a line break.
  - `key=` names the column other cells look a row up by.
  - `set=` lists the columns that hold a fixed set of values.
  - `types=` sets a column's type, from `number`, `text`, `boolean` and `date`, as
    `types="born:date code:text"`.
  - A key or set column is always text. Every other column's type comes from its values.
  - Write a space in a column name as `%20`, as `key=first%20name`.
- **SQL cell:** a `sql` fence. Leave out `columns=`: Typerion writes the result's columns there after
  a run.
- **R cell:** an `r` fence. `#' @export` above a definition shares it with later cells. Leave out
  `shares=`: Typerion writes what the cell shares there after a run.

## Text cells

A marker line, `<!-- cell intro -->`, then Markdown up to the next cell or closing block. The marker
takes `read=` too, as `<!-- cell intro {read="output"} -->`.

- Prose with no marker before it is a text cell of its own, named `text`, then `text-2`, and so on.
- A fence with no `#name` is part of the prose, so a text cell can show code. One tagged with a cell's
  language, such as ` ```python `, warns that it has no name, since nothing checks or runs it.

## A view's shell

A TypeScript cell that draws a view may have its HTML and CSS right after it, each in a fence tied to
it by `for=`: ` ```html {for=series} ` and ` ```css {for=series} `.

## Closing blocks

After the last cell, in this order, each optional:

- ` ```bibtex {.references} `: the notebook's sources, as BibTeX. Text cites one as `[@key]`.
- ` ```toml {.lock} `: the lock, which Typerion writes. Leave it out of a new file, and keep it as it
  is when you edit one.
  - `[imports]` pins each notebook a cell imports, by its published hash.
  - `[npm]`, `[pypi]` and `[cran]` pin each package a cell imports, at its version.
  - `[resolved.<ecosystem>]` pins what those packages depend on.
  - `[data]` pins files beside the notebook, each by its path and hash.

## Errors

A file that can't be read gets an error naming the line and the reason, such as no front matter, an
unknown language, a duplicate cell name, a companion block for no such cell, or a fence left open.
