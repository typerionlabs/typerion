# @typerionlabs/library

The built-in library: the constants catalog, the example notebooks, and the author guide. Notebooks
import from it by address, such as `typerion:constants/physics` or `typerion:examples/stars`. The
local app and both CLIs resolve those addresses with `createLibraryResolver()`.

See [compiler contracts](../../docs/compiler.md) for import resolution and
[runtime recording](../../docs/runtime.md#recorded-first-terminal-views) for saved output.

## Constants

The catalog holds 47 math, physics and astronomy constants: 14 mathematical, 23 physical and 10
astronomical. This package owns their sources, search, TypeScript bindings, Python stubs and Markdown
rendering. Imports are plain numbers in every language.

A published constant keeps its address, name, meaning and unit. Its value may follow an official
revision, with updated provenance.

Each entry records `status.kind`: `mathematical`, `defined`, `nominal`, `derived` or `measured`.

- A measured entry needs `status.uncertainty`, in the entry's unit.
- A derived entry needs `status.expression`. Exact derived entries use the full defining expressions,
  not the truncated decimals in CODATA's printed table.
- An exact entry can't carry an uncertainty. Exactness describes the quantity, not its binary64
  encoding.
- `provenance` records the source edition, entry and decimal text, including any printed ellipsis. A
  dated source fetch also records `retrieved`. An optional `entryLabel` spells out an abbreviated
  `entry` for the article and Markdown, while `entry` keeps the official key for source checks.

The article and its Markdown view show the status beside the source. Offline source checks use the
dated CODATA and OEIS excerpts in `src/data/constants/sources/`. Number presentation shares
`@typerionlabs/format/numbers` with controls and prose, with exact precision for catalog values.

## Notebooks

Every library notebook can be imported by its address. The resolver answers only cataloged addresses,
and any other address stays the compiler's named error. Python and R cells in an imported notebook can
read core's built-in data. They don't inherit the importing notebook's private data files or its
locked overrides of built-in files.

The catalog groups eight articles under Examples, and how-to notebooks under Learn: Languages, Cells,
Packages, Chart types and Web. Constants stays separate. Every notebook address keeps its `examples/`
workspace. Hosts can resolve old section anchors before a tab paints, such as `#start-here` and
`#start` to Learn's `#languages`. The local app lists every section on one page and keeps its
`#start-here` anchor under the Languages heading.

- `examples/typescript-imports` follows controls, signals, views, tables and charts, then imports a
  TypeScript function and a Python notebook's planetary systems.
- `examples/python-imports` follows one amount through every control, table, chart pick and file a
  Python cell can read, a package pinned from PyPI, and two library notebooks imported by name.
- `examples/r-imports` follows one amount through every control, table, chart pick and file an R cell
  can read, then a fitted model that only R cells share.
- `examples/lua-imports` draws a gauge with Lua controls, shares its amount and the golden ratio with
  later Lua and TypeScript cells, and shows missing row fields and array slots.
- `examples/data-cells` shows a typed table of the eight planets, read by TypeScript, Python, R, Lua
  and SQL. Its table selection and chart legend picks drive the cells below them.
- `examples/sql-cells` queries planetary missions, joins another cell's array, chains query results and
  filters them with controls and a chart pick.
- `examples/diagrams` draws Mermaid and Graphviz diagrams, with labels that follow a table of the
  planets.
- `examples/python-packages` compares packages from Pyodide's distribution and PyPI, using pandas,
  humanize and PyYAML to summarize a year of weather.
- `examples/r-packages` loads lubridate and dplyr, then shows why Arrow can't run in webR.
- `examples/lua-packages` decodes a sample order with Lunajson, charts its line totals and encodes the
  rows back to JSON. It follows JavaScript, Python and R in Packages, matching the Languages order.
- `examples/files` reads a reader's CSV in TypeScript, Python and R, counts words in a chosen text, and
  extracts a photo's colors. A bundled sample photo stands in until the reader chooses their own.
- `examples/charts` shares picks across chart libraries, TypeScript, Python, R, SQL and Lua, with zoom,
  pan and Python-fed 3D graphics.
- `examples/over-time-and-spread` draws a year of weather as lines, calendars, histograms, violins,
  scatters, contours and hexbins across TypeScript, Python and R. The old `examples/chart-types` and
  `examples/more-chart-types` addresses redirect here permanently.
- `examples/comparing` compares the same weather through bars, small multiples, rankings and
  deviations across TypeScript, Python and R.
- `examples/parts-and-flows` draws part-to-whole and flow charts across TypeScript, Python and R, with
  donut picks read by SQL.
- `examples/maps` draws country populations in Vega-Lite, Altair and ggplot2. Its SQL query combines
  selections from all three maps.

### Epicycles

`examples/epicycles` is an article in Examples. It samples the mark's visible outlines with NumPy,
keeps the largest Fourier components per outline with SQL, and draws them in sequence on a TypeScript
canvas. There is no separate chart.

- The hidden data cell holds polygonal outlines derived from `ui/src/markShapes.ts`, including holes
  and satellites.
- The slider sets the number of circles in each active chain. The live percentage is the retained
  Fourier energy across all outlines, excluding their centers.
- The canvas starts complete and waits for the imports notebooks' `play` clock in Edit and Preview,
  including with reduced motion. Play and Pause control playback, which advances only on screen.
- Dragging or arrow keys pause and scrub. Home and End select the beginning and the finished drawing.

### Ray tracer

`examples/ray-tracer` builds a ray tracer in Lua one idea at a time: camera rays, spheres and a floor,
Lambert shading, highlights, shadows and one reflection.

- Each step traces 240 by 150 pixels into a `value.bytes` frame. A TypeScript canvas scales it up
  without smoothing, at the screen's density.
- Every vector is plain numbers. A table-per-vector sphere test counts its tables to show the cost.
- The last Lua cell owns the camera and light sliders, and the canvas below it repaints when either
  moves.
- The tracer calls only pure Lua. Each step's picture is recorded.

## Addresses

`@typerionlabs/library/addresses` exports `LIBRARY_ADDRESSES`, immutable `{workspace, name}` pairs
for every library notebook and constants set. It loads only address data: no constants JSON, notebook
text, reader builds or resolver.

## The guide

`@typerionlabs/library/guide` holds the guide for agents: one Markdown file per topic in `src/guide/`,
`GUIDE_TOPICS` in reading order, and `readGuideTopic(id)`, which returns a topic byte for byte, or
`undefined`. The local app serves each at `/guide/<id>.md` as `text/markdown`, and a host serves the
same text.

- A topic's id is its permanent address.
- A topic is plain Markdown with no templating.
- Each whole notebook a topic shows must pass the checker. `packages/check`'s `guideExamples.test.ts`
  enforces it.

## Writing library notebooks

**Openings.** An article opens with its subject and the relationship its figures explore. Teach that
subject, not the fact that the page is a notebook. A tutorial or reference opens with the task, the
prerequisite and a first action with an observable result. Its mechanics are fair subjects: name the
exact edit and show its effect.

**Titles and summaries.** A title names the subject or feature. A summary adds a useful promise rather
than repeating the title.

**Style.** Use American spelling, present tense for behavior and past tense for history. Separate model
assumptions from observations. Keep exact values, units, sources, uncertainty and citations. Backtick
identifiers and syntax, and use exact control labels.

**Terms.**

- _Control_ is the UI element. _Input_ is its role.
- _Live value_ in prose. _Expression_ for its syntax.
- _Display_ in general. _Chart_, _table_ or _figure_ when specific.
- A _package_ is an imported dependency. A _pick_ is a selected range, category or row.
- Keep a view shell distinct from its `view` element, module names from package names, version pins
  from their lock, and reader-selected files from attached data.

**Examples.** Build each around a working result, the cells that consume it, a concrete change to try
and the limits that matter there. Explain a language's exceptions to imports and package references
at first use. Never imply that functions or models cross language boundaries like ordinary data. A
chart example names its data, source and units, says what the chart is for, and shows the exact pick
gesture and what it changes downstream.

**Edits.** An editorial change keeps executable behavior, data, formulas, outputs, cell identities,
order and locks. A significant rewrite gets a read for flow that keeps its numbers and science intact.

**Recordings.** Rebuild, record and re-cover affected notebooks and their importers with the
documented process. Serve the matching runtime and look at the real reader. A source and build
identity check alone doesn't prove a saved picture is current.
