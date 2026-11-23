# Start here

Typerion notebooks are interactive articles. A notebook is an ordered list of cells, in TypeScript,
Python, R, SQL, data (CSV) and text (Markdown), checked as one program and run in the reader's browser.

## The file

A notebook is one `.typerion.md` file of Markdown, each code cell a fence named as ` ```ts {#gauge} `.
The `format` topic gives the whole file.

## The loop

1. Read the topics you need, as you need them. Each fits one read.
2. Write the file, as `notebook.typerion.md`. To change a notebook, edit its file.
3. Run `npx --yes @typerionlabs/check@latest notebook.typerion.md --json` (Node 22+) as its own
   command, after writing the file, and fix what it reports until it prints `[]`.
4. Run it: `npx --yes @typerionlabs/run@latest notebook.typerion.md --json` runs every cell in a
   headless browser and reports how each one ended. Or give the author the file to open in Typerion,
   where it runs. See `connect`.

`@typerionlabs/check` and `@typerionlabs/run` aren't on npm yet. If `npx` can't find them, give the
author the file unchecked, and say so.

A host may offer more, such as an MCP server that saves and publishes notebooks. Its own instructions
say how.

## What to know first

- A cell shares values only by exporting them, and a later cell imports them. See `cells-and-values`
  for How cells run, including code edits and controls.
- A control is a value. `slider(…)` is a signal in TypeScript, and the number itself in Python and R.
- A chart can be an input: a reader's pick flows to the cells that read it.
- Python and R run in the browser, through Pyodide and webR, so only packages built for it load.
- Smooth motion belongs in a TypeScript view. Python and R redraw by running their cell again.
- Every value a reader sees comes from code. Use the library's own way of styling, and leave fonts,
  colors and spacing to Typerion.
