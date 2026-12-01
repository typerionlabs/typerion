# The notebook file

A notebook is one UTF-8 file named `<name>.typerion.md`, with LF line endings and a final newline: front
matter, then its cells in order, then its closing blocks, each block apart from the next by one blank
line. A whole small one:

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

This topic is the short version. The full specification, with every rule and error code, is
`packages/format/SPEC.md` in Typerion's source.

## Front matter

`---`, a YAML mapping, `---`, opening the file.

- `typerion: 1` is required: the format's version.
- `title:` and `summary:` are text, in quotes. The page shows both above the first cell, so a first heading
  that repeats the title, or a first sentence that restates the summary, says it twice.
- `preview:` names the cell whose figure previews the notebook, as the editor's Use as preview sets it.
  It must name a cell the notebook has.
- Any other key is kept as written.

## Code cells

A fence of backticks whose first line is the cell's language and its attributes in braces, as
` ```ts {#series read="code output"} `. The fence is longer than any run of backticks in the code.

- **Languages:** `ts` (or `typescript`), `python` (or `py`), `r`, `sql`, and `csv` for a data cell.
- **`#name`:** the cell's name, unique in the notebook: a lowercase letter, then lowercase letters,
  digits and dashes. Other cells import it by this name.
- **`read=`:** what read mode shows of the cell, from `code` and `output`, space-separated in quotes.
  Without it, a reader sees the output only. `read=""` shows nothing. A cell that only fetches or
  prepares data shows its exports as a raw line of values, so give it `read=""` unless the reader
  should see them.
- Attributes are Pandoc's: `#id`, `.class`, `key=value` and `key="value with spaces"`. Unknown ones are
  kept, in order.

## Data, SQL and R cells

- **Data cell:** CSV in a `csv` fence, with a header row, quoting a value only when it holds a comma, a
  quote or a line break. `key=` names the column other cells look a row up by, `set=` lists the
  columns that hold a fixed set of values, and `types=` overrides a column's type, as
  `types="born:date code:text"`, from `number`, `text`, `boolean` and `date`. A key or set column is
  always text. Every other column's type comes from its values. A column name with a space in these
  attributes is written `%20`, as `key=first%20name`.
- **SQL cell:** a `sql` fence. Its `columns=` is the result's columns, which Typerion writes after a
  run. Leave it out.
- **R cell:** an `r` fence. `#' @export` above a definition shares it with later cells. Its `shares=`
  is what Typerion found the cell shares, which Typerion writes after a run. Leave it out.

## Text cells

A marker line, `<!-- cell intro -->`, then Markdown up to the next cell or closing block. The marker
takes `read=` too, as `<!-- cell intro {read="output"} -->`. Prose with no marker before it is a text
cell of its own, named `text`, then `text-2`, and so on. A fence in the prose with no `#name` is part
of the prose, so a text cell can show code. A prose fence tagged with a cell's language, such as
` ```python `, warns that it has no name, since nothing checks or runs it.

## A view's shell

A TypeScript cell that draws a view may have its HTML and CSS right after it, each in a fence tied to
it by `for=`: ` ```html {for=series} ` and ` ```css {for=series} `.

## Closing blocks

After the last cell, in this order, each optional:

- ` ```bibtex {.references} `: the notebook's sources, as BibTeX. Text cites one as `[@key]`.
- ` ```toml {.lock} `: the lock, which Typerion writes. A new file leaves it out. `[imports]` pins
  each notebook a cell imports, by its published hash. `[npm]`, `[pypi]` and `[cran]` pin each package
  a cell imports, at its version, and `[resolved.<ecosystem>]` pins what those depend on. Keep it as
  it is when you edit a notebook.

## Not yet

The format has a `[data]` table in the lock that pins files beside the notebook, but nothing reads
those files yet, so a notebook can't carry data files of its own. Put a small table in a data cell,
and read a larger one from a public URL.

## Errors

The reader names the line and the reason: no front matter, an unknown language, a duplicate cell
name, a companion block for no such cell, or a fence left open.
