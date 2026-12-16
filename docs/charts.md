# Charts

Contributor reference for how charts work today. For notebook-writing instructions, start with the
[author guide](../packages/library/src/guide/start.md).

A cell draws a figure by passing a native chart object to `chart()`. Each library keeps its own
drawing, and Typerion adds the same reader features to all of them:

- **Picks:** a reader's selection on the chart becomes a value other cells read, in any language.
- **Show data:** a table of the rows behind the figure.
- **Details:** hover, tap and keyboard reading of one mark at a time.
- **Zoom:** one scroll and touch policy, and **Reset zoom**.

| Library                     | Languages       | Drawn as         |
| --------------------------- | --------------- | ---------------- |
| Vega-Lite                   | TypeScript, Lua | Vega-Lite spec   |
| Observable Plot             | TypeScript      | SVG              |
| Matplotlib                  | Python          | SVG              |
| Altair                      | Python          | Vega-Lite spec   |
| Plotly                      | Python, R       | Native Plotly.js |
| ggplot2, lattice and base R | R               | SVG              |

Every figure draws in the sandboxed display frame. SVG figures share one SVG renderer and carry
their mark details and an axis pick map beside the SVG.

## Picks

`chart(spec, {pick})` from `typerion:view` returns a signal. Python and R take the same modes as a
`pick` argument and return a native pick value. Omit the pick to draw only.

| Mode                 | Fields                                                  |
| -------------------- | ------------------------------------------------------- |
| `x`, `y` and `color` | `isPicked`, `range`, `categories` and `contains(value)` |
| `xy`                 | `isPicked`, `x`, `y` and `contains(x, y)`               |
| `point`              | `isPicked`, `row`, `x` and `contains(value)`            |
| `points`             | `isPicked` and `rows`, in source order                  |

Python and R spell the fields natively (`is_picked`, `$is_picked`) and keep native dates and
categories. A reader's change reruns every cell that reads the pick.

- Ranges and categories get keyboard controls beside the chart that make the same choice as a drag.
- Point picks need a source-row identity: inline data or a named dataset. Aggregated marks refuse.
- Histogram drags take whole bins. Facets and panels with matching picked scales share one pick.
- Before a reader picks, a range covers the plotted values and a category pick includes every
  category.

A legend bound to a `color` pick follows its category chips. Each click toggles one category, and
clearing the last one clears the pick. Selected categories keep their authored opacity and the rest
dim. An unbound legend keeps its library's own behavior.

The host loads pick-message validation only after the first gesture on a bound chart. Pick metadata
is capped per cell (`packages/runtime/src/sandbox/pickTransport.ts`).

## Show data

**Show data** appears below a figure whose rows Typerion can read. It uses the notebook table's
search, filters, sorting and pages, and never fetches remote chart data. Pick-many charts add a
picked-row tally and **Picked only**. Picking rows in the table sets the chart's pick. If the data
cannot form a table, **Show data** says why and the chart still draws.

## Details and zoom

Every chart reads one mark at a time through hover, tap and the keyboard. Calendar days read the
same in every library and every time zone. When marks pass the runtime's detail limits
(`MAX_CHART_MARKS` in `packages/runtime/src/schemas/limits.ts`), the chart still draws and takes
axis picks, and explains why details are unavailable.

Plain wheel scrolling and one-finger swipes stay with the page. Ctrl or ⌘ with the wheel, or two
fingers, zoom a chart. This covers Vega-Lite charts that bind scales, Plotly, and Matplotlib with
`zoom=True`. They share **Reset zoom** below the figure.

## Libraries

### Vega-Lite and Lua

TypeScript passes a Vega-Lite spec to `chart(spec, {pick})`. Lua's
`require("typerion.view").chart(spec, options)` draws the same specs, with `point` and `points`
picks and an `alt` option.

### Observable Plot

TypeScript passes `Plot.plot(…)` from `@observablehq/plot` to `chart()`. It draws as SVG with the
page's colors and supports `x`, `y`, `xy` and `points` picks.

The Plot e2e spec replays pinned responses from `apps/local/e2e/plotResponses.fixture.har.zip` and
fails on any uncaptured network request.

### Matplotlib

Python's `chart(figure, alt=…)` from `typerion.view` shows a Matplotlib `Figure`, one per cell.
Default series use the page's category palette. An authored `axes.prop_cycle` keeps its colors.
Picks support `x`, `y`, `xy`, `color` and `point`.

`zoom=True` keeps the figure alive in the worker and redraws it at new axis limits. It needs
rectilinear 2D axes, and other libraries refuse it. Hosts drive it with
`RuntimeHost.redrawChart(cellName, chartId, limits)`, which redraws without rerunning the author
cell. A redraw resolves to `undefined` once the figure retires, never to an empty SVG.

**Show data** lists every value the first plot draws. A figure whose SVG would pass the size cap
draws dense collections as embedded rasters, keeping axes and text as vector.

### Altair

Python's `chart()` also accepts an Altair chart and draws its full Vega-Lite spec through the
Vega-Lite renderer. Picks support `x`, `y`, `xy`, `color`, `point` and `points`. Use Altair's
`.interactive()` for zoom.

### Plotly

Python accepts a Plotly figure, and R a `plotly` widget, in `chart()`. The frame draws Plotly.js
4.1.1 and 2.25.2 from hash-checked bundles, and refuses others
(`packages/runtime/src/sandbox/display/plotlyLibrary.ts`). The supported packages are Python Plotly
7.1.0 and R Plotly 4.12.1. It loads the bundle on first draw, not with the page.

In Python, `figure.show()` and `display(figure)` take the same path as `chart(figure)`. Figures use
the page's fonts and default palettes, while authored colors and templates win.

Picks support `x`, `y`, `xy`, `point` and `points` in both languages, and `color` in Python only. A
color pick starts with every named trace. Name each trace, or use Plotly Express's `color` argument.
Map shapes need Plotly's external TopoJSON, which the sandbox does not allow.

### R

`typerion::chart()` draws base R, ggplot2 and lattice plots, and Plotly widgets. A plain `plot()` or
a printed ggplot2 or lattice object also draws, with the same details and **Show data** but no pick.
`typerion::svg(markup)` shows authored SVG. A cell has one display face: two plots, or a plot and a
table, are an error.

```r
picked <- typerion::chart(plot(0:99, 0:99), pick = "x", label = "Picked")
#' @export
ends <- picked$range
```

All three libraries support axis, `point` and `points` picks. Only ggplot2 supports `color`. ggplot2
boxes and violins expose one summary row per group, not their drawn geometry. ggplot2 draws without
its own background, and authored themes keep their choices.

### Lua images

`require("typerion.view").image(source)` shows PNG, JPEG, GIF, WebP or SVG from a path, a chosen
file, bytes, a data URL or SVG markup. SVG goes through the shared sanitizer.

## Country maps

The sandbox serves Natural Earth country shapes at `/data/countries-110m.json`. The file and its
[provenance](../packages/runtime/src/vendor/data/README.md) ship with core, and maps need no
external host. Vega-Lite, Altair and R's `geom_sf` maps can pick countries with `point` or `points`.

## Recording and loading

A recorded figure keeps its spec or native JSON and its first data page, never a live pick binding.
Color-bound recordings keep a `legendPick`, and SVG recordings a `legendMap`, which let the first
legend click start the runtime through the queued-control path.

A recorded figure that needs a live run keeps its reserved space while its cell runs. A drawing that
stalls past its deadline (`DRAW_DEADLINE_MS` in `packages/editor/src/DisplayFrame.tsx`), or a
library that fails to load, offers **Retry**, which replaces the display frame.
