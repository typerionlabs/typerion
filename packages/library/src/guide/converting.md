# Converting a notebook

A Jupyter (`.ipynb`) or marimo (`.py`) notebook becomes a Typerion notebook by rewriting it, cell by
cell, into a `.typerion.md` file. Keep the author's code, prose and order. Change only what Typerion
does another way, and tell the author what you changed and what couldn't come across.

Convert only what you're free to adapt. Keep the original's license and credit its author in a last
text cell: a link to the original, its author, its license, and what you changed, which some licenses
ask for. If the license forbids derivatives, tell the author rather than convert it.

An `.ipynb` file holds each cell's last outputs too, often images far larger than the code, so read
only each cell's `cell_type` and `source`. Save the file first, then read it with a command of its own,
such as `jq -r '.cells[] | .cell_type, (.source | join(""))' notebook.ipynb`.

## What changes

- **Cells run again by what they read.** A cell runs again when a cell it imports from changes, as
  marimo's do. Jupyter's hidden state goes: a value one cell sets and a later one reads becomes an
  export and an import. A cell imports only from cells above it, so keep each value's cell above the
  cells that read it. See `cells-and-values`.
- **Exports instead of shared globals.** A Python cell shares what its `__all__` lists, and a later
  cell imports it with `from cell.<name> import x`, with the cell's dashes as underscores. A marimo cell's returned names are its `__all__`.
  Each cell needs a unique name, which the file writes as its fence's `{#name}`.
- **Each cell imports what it uses.** If one cell writes `import pandas as pd`, add that same import
  to every cell that uses `pd`. Imports do not create notebook-wide names. To read a value named
  `rows` from a cell named `data-source`, list it in that cell's `__all__` and write
  `from cell.data_source import rows` in the cell that uses it.
- **One interpreter, but each cell its own names.** A notebook's Python cells share one interpreter, so
  module state such as `matplotlib.rcParams` and pyplot's current figure carries from one cell to the
  next. A cell's own names don't: it reads another's only through `__all__`.
  Python importing cells receive private, writable copies of supported native data.
  Changing the copy does not change the producer. Functions, general classes and other stateful
  objects are not copied. See `cells-and-values` for supported types and limits.
  A cell runs again on its own, so make each cell's figure itself, as
  `fig, ax = plt.subplots()`, and set a style in the cell that draws with it.
- **Controls instead of widgets.** `ipywidgets` and `mo.ui` become `typerion.input`'s controls, which
  are the value itself in Python. See `inputs`.
- **A call shows output, not the last expression.** Python does not show `df.head()` or another
  final expression automatically. Use `print(value)` for text in the cell's log, or import
  `table` from `typerion.view` and call `table(df.head())` for a data frame. To share a value with
  later cells, assign it to a name and list that name in `__all__`. `plt.show()`, `display(df)` and
  a marimo cell's last expression become `chart(figure)` or `table(frame)` from `typerion.view`.
  A cell shows one, so split a cell that shows two. Python's `chart` draws a Matplotlib or Plotly
  figure or an Altair chart. See `charts`.
- **Axis limits that fit every setting.** If the original fixes its axis limits, check they still fit
  once its sliders reach their ends, and widen them or fit them to the data.
- **Text cells instead of Markdown cells.** A Jupyter Markdown cell or a marimo `mo.md(…)` becomes a
  text cell, and a value in the prose becomes a live `${cell.<name>.<export>}`, with the cell's name
  in camel case. See `text`.
- **Columns by key when you set them.** `df.price = …` can't create a column, as pandas does
  anywhere: write `df['price'] = …`. Reading `df.price` is fine.
- **Plain Python instead of notebook magics.** Remove `%matplotlib inline`, `%%time`, `%pip` and
  `!pip install` lines. Notebook magics and shell commands are not Python. Import packages by name
  instead of installing them, and show a figure with `chart(figure)` from `typerion.view`.
  Pyodide's own packages, such as NumPy and pandas, need nothing more. Any other PyPI package needs a
  pin in the lock, which the editor writes the first time it checks the cell. The check can't look a
  package up itself: until it's pinned, it reports "No package pinned in this notebook provides
  Python module …". See `packages`.
- **R stays R.** A notebook in R, through IRkernel, becomes R cells, which share what `#' @export`
  marks. See `r`.
- **SQL stays SQL.** A marimo `mo.sql` or a `%%sql` cell becomes a SQL cell, which DuckDB answers.
  See `files-and-data`.

## Data

A notebook carries no files of its own yet, so a path on the author's machine can't come along.

- A table that fits becomes a data cell: CSV in the file, typed by its columns. Keep the notebook
  small, since the whole file is the notebook.
- A file at a public URL, such as a raw GitHub file or a gist, is read as each language reads any
  URL: `pandas.read_csv(url)` in Python, `read.csv(url)` in R and `fetch(url)` in TypeScript. Its
  server must let other sites read it. See `files-and-data`.
- Anything bigger can't move yet. Say so to the author, and keep the cell's code, reading a data cell
  of a few sample rows in its place.

## What can't move

Python runs in Pyodide in the reader's browser, so tell the author, rather than work around it:

- A package with compiled code and no browser build, such as PyTorch or TensorFlow, can't import. The
  check reports it at its import line.
- No shell, no `subprocess`, no local files, no databases or servers on the author's network.
- Long training runs and heavy compute belong elsewhere. Keep their results as data instead.

## The loop

1. Write the file, then run `npx --yes @typerionlabs/check@latest notebook.typerion.md --json` and
   fix what it reports until it prints `[]`. It type-checks the Python and TypeScript cells. A PyPI
   package outside Pyodide's own needs its pin first: open the file in Typerion, which pins it, and
   Download the file again.
2. Open it in Typerion, run its cells and try its controls. Fix what fails.
3. Check the file before handing it over. Ask the author to confirm that it reads and runs as the
   original did. Without a shell, ask them to open it and fix the problems the editor reports.
   See `connect` and `checking-and-publishing`.

A host that saves and publishes notebooks says how in its own instructions.
