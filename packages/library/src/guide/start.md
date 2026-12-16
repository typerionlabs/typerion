# Start here

Typerion notebooks are interactive articles. A notebook is an ordered list of cells in TypeScript,
Python, R, Lua, SQL, data (CSV) and text (Markdown), checked as one program and run in the reader's
browser.

## The file

A notebook is one `.typerion.md` file of Markdown, each code cell a fence named as ` ```ts {#gauge} `.
The `format` topic gives the whole file.

## The loop

1. Read the topics you need, as you need them. Each fits one read.
2. Write the file, as `notebook.typerion.md`. To change a notebook, edit its file.
3. Run `npx --yes @typerionlabs/check@latest notebook.typerion.md --json` (Node 22+) as its own
   command, after writing the file, and fix what it reports until it prints `[]`.
4. Open it in Typerion, run its cells and try its controls. Without a shell, ask the author to open it
   and fix the problems the editor reports. See `connect` and `checking-and-publishing`.

A host may offer more, such as an MCP server that saves and publishes notebooks. Follow its
instructions, and publish only when the author asks.

## What to know first

- A cell shares values only by exporting them, and a later cell imports them. See `cells-and-values`
  for how cells run, which types they share, and the exceptions.
- A shared value belongs to the cell that made it, and an importing cell can't change it:
  - TypeScript freezes shared plain objects and arrays.
  - Python gives each importing cell its own writable copy.
  - R's vectors, lists and data frames copy on modify.
- A control is a value. `slider(…)` is a signal in TypeScript, and the number itself in Python, R and Lua.
- A chart can be an input: a reader's pick flows to the cells that read it.
- Python and R run in the browser, through Pyodide and webR, so only packages built for it load.
- Smooth motion belongs in a TypeScript view. Python, R and Lua redraw by running their cell again.
- Every value a reader sees comes from code. Use the library's own way of styling, and leave fonts,
  colors and spacing to Typerion.
