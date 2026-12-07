# @typerionlabs/library

The built-in notebook catalog, constants and author guide. See [compiler contracts](../../docs/compiler.md) for notebook import resolution and [runtime recording](../../docs/runtime.md#recorded-first-terminal-views) for saved output.

## Standard-library catalog

`@typerionlabs/library` owns the math, physics and astronomy constants catalog, its sources, search,
numeric TypeScript bindings, Python stubs and Markdown rendering. A published constant keeps its
address, name, meaning and unit. Its value may follow an official revision, with updated provenance.
The catalog holds 47 constants: 14 mathematical, 23 physical and 10 astronomical.

Each entry records `status.kind`: `mathematical`, `defined`, `nominal`, `derived` or `measured`.
Measured entries require `status.uncertainty` in the entry's unit. Derived entries require
`status.expression`. Exact entries cannot carry an uncertainty. `provenance` records the source edition,
entry and decimal text, including any printed ellipsis. An optional `entryLabel` spells out an abbreviated
entry for the article and Markdown while `entry` retains the official key for source checks.
A dated source fetch also records `retrieved`.
Exactness describes the quantity, not its binary64 encoding. Imports remain plain numbers in every language.

The article and its Markdown view show the status beside the source. Offline source checks use the
dated CODATA and OEIS excerpts in `src/data/constants/sources/`. Exact derived additions use the full
defining expressions, not the truncated decimals in CODATA's printed table.

The local app and check CLI resolve these three constants modules when checking TypeScript imports,
such as `typerion:constants/physics`. Number presentation shares `@typerionlabs/format/numbers` with
controls and prose, with exact precision for catalog values.

The library also holds notebooks another notebook imports by address. The first is
`typerion:examples/stars`. The local app and both CLIs resolve only these cataloged addresses, so any
other notebook address stays the compiler's named error.
Python and R cells in imported notebooks can read core's built-in data. They do not inherit the
importing notebook's private data files or locked overrides of built-in files.

The catalog groups eight articles under Examples and how-to notebooks under Learn:
Languages, Cells, Packages, Chart types and Web. Constants stays separate. Notebook addresses keep
their `examples/` workspace. Hosts can resolve old section anchors before a tab paints, including
`#start-here` and `#start` to Learn's `#languages`. The local app lists every section on one page and
keeps its existing `#start-here` anchor under the Languages heading.

`examples/typescript-imports` follows controls, signals, views, tables and charts, then imports a
TypeScript function and a Python notebook's planetary systems.
`examples/python-imports` follows one amount through every control, table, chart pick and file a
Python cell can read, a package pinned from PyPI, and two library notebooks imported by name.
`examples/r-imports` follows one amount through every control, table, chart pick and file an R cell
can read, then a fitted model that only R cells share.
`examples/lua-imports` draws a gauge with Lua controls, shares its amount and the golden ratio with
later Lua and TypeScript cells, and shows missing row fields and array slots.
`examples/data-cells` shows a typed table of the eight planets, read by TypeScript, Python, R, Lua and SQL.
Its table selection and chart legend picks drive the cells below them.
`examples/sql-cells` queries planetary missions, joins another cell's array, chains query results and
filters them with controls and a chart pick.
`examples/diagrams` draws Mermaid and Graphviz diagrams, with labels that follow a table of the planets.
`examples/python-packages` compares packages from Pyodide's distribution and PyPI, using pandas,
humanize and PyYAML to summarize a year of weather.
`examples/r-packages` loads lubridate and dplyr, then shows why Arrow cannot run in webR.
`examples/lua-packages` decodes a sample order with Lunajson, charts its line totals and encodes the rows
back to JSON. It follows JavaScript, Python and R in Packages, matching the Languages order.
`examples/files` reads a reader's CSV in TypeScript, Python and R, counts words in a chosen text, and
extracts a photo's colors. The bundled sample photo is used until the reader chooses their own.
`examples/charts` shares picks across chart libraries, TypeScript, Python, R, SQL and Lua, with zoom, pan
and Python-fed 3D graphics.
`examples/over-time-and-spread` draws a year of weather as lines, calendars, histograms, violins,
scatters, contours and hexbins across TypeScript, Python and R.
The old `examples/chart-types` and `examples/more-chart-types` addresses redirect there permanently.
`examples/comparing` compares the same weather through bars, small multiples, rankings and deviations
across TypeScript, Python and R.
`examples/parts-and-flows` draws part-to-whole and flow charts across TypeScript, Python and R, with
donut picks read by SQL.
`examples/maps` draws country populations in Vega-Lite, Altair and ggplot2. Its SQL query combines
selections from all three maps.
`examples/epicycles` samples the mark's visible outlines with NumPy, keeps the largest Fourier
components per outline with SQL, and draws them in sequence on a TypeScript canvas. The hidden data
cell holds polygonal outlines derived from `ui/src/markShapes.ts`, including holes and satellites.
The slider sets the number of circles in each active chain. The live percentage is the retained
Fourier energy across all outlines, excluding their centers. There is no separate chart.
The canvas starts complete and waits for the imports notebooks' `play` clock in Edit and Preview,
including with reduced motion. Play and Pause control playback, which advances only on screen.
Drag or arrow keys pause and scrub. Home and End select the beginning and the finished drawing.
The notebook is an article in Examples.
`examples/ray-tracer` builds a ray tracer in Lua one idea at a time: camera rays, spheres and a floor,
Lambert shading, highlights, shadows and one reflection. Each step traces 240 by 150 pixels into a
`value.bytes` frame, which a TypeScript canvas scales up without smoothing at the screen's density.
Every vector is plain numbers. A table-per-vector sphere test counts its tables to show the cost. The
last Lua cell owns the camera and light sliders, and the canvas below it repaints when either moves.
The tracer calls only pure Lua, so each step's picture is recorded.

`@typerionlabs/library/addresses` exports `LIBRARY_ADDRESSES`, immutable `{workspace, name}` pairs
for every library notebook and constants set. This entry loads only address data, without constants
JSON, notebook text, reader builds or the resolver.

## The guide

`@typerionlabs/library/guide` holds the guide for agents: one Markdown file per topic in
`packages/library/src/guide/`, `GUIDE_TOPICS` in reading order, and `readGuideTopic(id)`, which
answers a topic byte for byte, or `undefined`. The local app serves each at `/guide/<id>.md` as
`text/markdown`, and a host serves the same text. A topic's id is its permanent address. A topic is
plain Markdown with no templating, and each whole notebook it shows must pass the checker, which
`packages/check`'s `guideExamples.test.ts` enforces.

## Writing library notebooks

An article opens with its subject and the relationship its figures explore. Teach that subject,
not the fact that the page is a notebook. Prefer small cuts that preserve an article's voice.
A tutorial or reference opens with the task, prerequisite and first action with an observable result.
Its mechanics are legitimate subjects: name the exact edit and show its effect.

Titles name the subject or feature. Summaries add a useful promise rather than repeating the title.
Use American spelling, present tense for behavior and past tense for history. Distinguish model
assumptions from observations. Retain exact values, units, sources, uncertainty and citations.

Use control for a UI element and input for its role, live value in prose and expression for its
syntax, display generally and chart, table or figure specifically. A package is an imported
dependency and a pick is a selected range, category or row. Keep view shell distinct from its
`view` element, module names distinct from package names, version pins distinct from their lock,
and reader-selected files distinct from attached data.

Build examples around a working result, the cells that consume it, a concrete change to try and
the limits that matter there. Explain language-specific exceptions to imports and package references
at first use. Never imply that functions or models cross language boundaries like ordinary data.
Chart examples name their data, source and units, explain the chart's purpose and show the exact
pick gesture and downstream effect.

An editorial change preserves executable behavior, data, formulas, outputs, cell identities,
order and locks. Backtick identifiers and syntax and use exact control labels. Significant
rewrites need a read for flow while preserving numerical and scientific meaning.

Use the documented build, recording and cover process for affected artifacts and importers.
Serve the matching runtime and inspect the real reader. A source/build identity check does not
by itself prove that a saved picture is current.
