# Charts

Contributor reference for how charts work today. For notebook-writing instructions, start with the
[author guide](../packages/library/src/guide/start.md).

A cell draws a figure by passing a native chart object to `chart()`. Each library keeps its own
drawing, and Typerion adds the same reader features on top of all of them:

- **Picks:** a reader's selection on the chart becomes a value other cells read, in any language.
- **Show data:** a table of the rows behind the figure.
- **Details:** hover, tap and keyboard reading of one mark at a time.
- **Zoom:** a shared scroll and touch policy, and **Reset zoom**.

| Library                     | Languages       | Drawn as         |
| --------------------------- | --------------- | ---------------- |
| Vega-Lite                   | TypeScript, Lua | Vega-Lite spec   |
| Observable Plot             | TypeScript      | SVG              |
| Matplotlib                  | Python          | SVG              |
| Altair                      | Python          | Vega-Lite spec   |
| Plotly                      | Python, R       | Native Plotly.js |
| ggplot2, lattice and base R | R               | SVG              |

Each figure draws in a sandboxed display frame.

## Picks

### Pick modes

`chart(spec, {pick})` from `typerion:view` returns a signal. Omit the options to draw without a
pick. Each mode has its own shape:

| Mode                 | Fields                                                  |
| -------------------- | ------------------------------------------------------- |
| `x`, `y` and `color` | `isPicked`, `range`, `categories` and `contains(value)` |
| `xy`                 | `isPicked`, `x`, `y` and `contains(x, y)`               |
| `point`              | `isPicked`, `row`, `x` and `contains(value)`            |
| `points`             | `isPicked` and `rows`, in source order                  |

Python and R picks use the same modes with native names (`is_picked`, `$is_picked`) and native
values. Each library section below lists the modes it supports.

Ranges and categories get matching reader controls beside the chart, which make the same choice as a
drag. A category list above 200 entries stays pickable on the chart but draws no pills. Point picks
need inline `data.values` or a top-level named dataset. Aggregated marks without a source-row
identity cannot be point-picked. When marks overlap, `point` and `points` pick the visible SVG
shape.

Combined pick metadata is limited to 4 MiB per cell. Oversized metadata fails the cell clearly.

### Legend picks

A legend bound to a color pick follows its category chips:

- Each click toggles one category, with or without Shift.
- Removing the last selected category clears the pick. Every series is included again and no chip is
  checked.
- A double-click follows the chips, not the library's native isolation.

Mark clicks and brushes keep their own selection gestures. An unbound legend keeps the library's
behavior.

Legend picks work with independent categorical color scales in composed charts. Their categories
form a first-seen union. A picked value belongs to every view that shows it, even when views color
it differently, and the reader control uses that value's first swatch.

Vega-Lite, ggplot2 and Matplotlib share category paint for marks and legend entries. Selected kinds
keep their authored SVG opacity and the others dim. SVG legends use their own category metadata, not
Vega scene data. Clearing or retiring the pick restores authored opacity. Native Plotly repaints its
legend from the pick after each plot, including layout and theme changes.

### Pick messages

The host loads pick-message validation only after an admitted gesture from a bound chart. Pending
gestures keep their order, and removing the frame retires pending input. Reply validation for
retained charts uses the same on-demand module after a limits request.

## Show data

**Show data** sits below a figure whose rows Typerion can read. The table has the same search,
filters, sorting and pages as other notebook tables, and never fetches remote chart data. If the
data cannot form a table, **Show data** explains why and the chart still draws.

- **Pick-many charts** add a picked-row tally and **Picked only**. Chart gestures turn that view on
  unless the reader turned it off. Unchecking a row keeps it in the current view.
- **Pick-one charts** show their selection through the row's radio and highlight, with no tally or
  **Picked only**.

Table picks use the chart's control and rerun its consumers. Changing the table's view does not
change the pick. Closing the table resets its search, filters, sorting and page. Row controls keep
keyboard focus while the table refreshes their pick state.

## Details

Every chart reads one mark at a time through hover, tap and the keyboard. Escape, or moving focus
away, hides the details without resetting the keyboard's reading position.

Calendar days read the same in every library, with a two-digit day: `Day: Jan 01, 2025`. Observable
Plot and Plotly share the runtime's UTC date formatter. Vega-Lite and Altair keep plain ISO days in
UTC in explicitly listed tooltips, even when the day is not on an axis. Date axes, picks and **Show
data** keep the same calendar day in every time zone.

SVG displays carry optional hover marks and an axis pick map. A pick map can carry shared-axis
panels, whole-bin boundaries and drawn legend metadata. Category order follows the visible legend.

If marks pass the total text cap, the chart still draws and still takes axis picks, and explains why
details are unavailable. Axis picks stay keyboard-focusable without mark details, and Escape clears
their selection.

## Zoom and scrolling

Plain wheel scrolling stays with the page. Hold Ctrl or ⌘ while scrolling to zoom a chart. This
applies to Vega-Lite charts that bind scales (`bind: "scales"`), to the whole figure when a nested
chart binds them, and to Plotly and zoom-enabled Matplotlib.

On a touch screen, one finger scrolls past the chart, and a swipe shows "Use two fingers to move the
chart". Spread two fingers to zoom, or move them together to pan.

Vega-Lite, native Plotly and zoom-enabled Matplotlib charts share **Reset zoom** below the figure.
It returns to the drawn view and puts focus back on the chart. Its reserved place keeps the data
row's height when it hides.

## Vega-Lite

`chart(spec, {pick})` draws a Vega-Lite spec in TypeScript. An unplaced legend moves below the chart
on a phone and back beside it when the frame widens.

Lua's `require("typerion.view").chart(spec, {pick = "point"})` and `pick = "points"` use the same
source-row picks. They return native pick values and rerun the cell after a selection. Lua's `alt`
option replaces the spec's `description`, with or without a pick, as Python's does.

## Observable Plot

TypeScript cells pass a figure from `@observablehq/plot` to `chart(Plot.plot(…), {pick, label})`. It
draws as SVG with the page's colors, details and **Show data**. Picks support `x`, `y`, `xy` and
`points`, read by other cells through the same signals as Vega-Lite. An absent axis, or a `point` or
`color` pick, refuses clearly.

The Plot e2e spec replays pinned runtime and checker responses from
`apps/local/e2e/plotResponses.fixture.har.zip`. Its provenance lists source URLs, SHA-256 hashes and
upstream license notices. An uncaptured external request fails the spec instead of reaching the
network.

## Matplotlib

Python cells call `chart(figure, alt='Trial yields')`, imported from `typerion.view`, to show a
Matplotlib `Figure`. A cell shows one figure. Drawing a figure does not need `__all__`, and ordinary
`__all__` exports keep their Python object identity.

Default series use the page's category palette. An authored `axes.prop_cycle` keeps its own colors.

### Picks

`picked = chart(figure, pick='x', label='Picked')` binds a reader's axis choice. The modes are `x`,
`y`, `xy`, `color` and `point`. The label defaults to the name of a direct assignment.

- **Axis picks** expose `is_picked`, `range`, `categories` and `contains(value)`. An `xy` pick has
  `x`, `y` and `contains(x, y)`. Before a reader picks, numeric and date ranges cover the plotted
  values and category picks include every category.
- **`color`** picks named series. Native legend entries and the category controls share the pick, in
  the drawn legend's order. Lines, scatter points and bar groups keep their colors.
- **`point`** reads one mark's `row` and native `x`. Categories stay strings and dates stay Python
  dates. Clearing returns `None` for both. Marks keep their backing-row positions outside the
  current axis limits and after a zoom redraw. Unsupported geometry refuses point picking rather
  than return a different row.

A reader's move reruns the Python cell with the updated native pick. Histogram drags take whole
bins. A drag in any panel with matching picked scales draws the pick in every matching panel.
Number, date, categorical and reversed logarithmic axes keep their units.

### Zoom

`chart(figure, zoom=True)` needs rectilinear 2D axes and keeps the first plot's continuous axes.
Linear and logarithmic axes may be reversed. Category axes are excluded. A fully categorical plot or
a 3D figure refuses zoom. A 3D figure without zoom still draws.

The SVG display includes a `chartId` and zoom metadata in SVG points, with date domains in epoch
milliseconds.

Readers zoom with Ctrl or ⌘ and the wheel, or by pinching. On a chart without a pick, a drag pans.
On a bound chart, a drag picks and Ctrl or ⌘ with a drag pans. With the chart focused, `+` and `-`
zoom, Shift and the arrow keys pan, and `0` resets. Python redraws the retained figure at the new
limits, with fresh details and axis geometry. Each redraw replaces the marks, or their refusal,
together with the SVG and never reuses the previous drawing's coordinates. Picks combine with
`zoom=True`: every redraw updates the pick's coordinate map and keeps the selection drawn.

Hosts call `RuntimeHost.redrawChart(cellName, chartId, {x: [left, right], y: [bottom, top]})` to
redraw the retained figure without running its author cell.

- An omitted axis returns home. `undefined` or `{}` resets both axes.
- Limits must be finite and distinct. Logarithmic limits must be positive.
- An unknown or retired figure resolves to `undefined`, never an empty SVG.
- Ownership retires, and pending redraws settle, when the author cell is replaced, dropped or
  renamed, its body fails, the Python worker retires, or the host is disposed and its frame removed.
  A successful rerun of the same author keeps eligible reader limits.
- The host refuses excess pending redraws before sending more work. Wait for an accepted request to
  finish before sending another.

Retained-axis zoom is Matplotlib-only. Plotly, Altair and R figures refuse `zoom=True`, and
JavaScript's raw `svg(markup)` has no retained zoom.

### Show data and details

**Show data** has a row for every value the first plot draws: lines, points, bars, contours and
linear-axis hexbins, or a 3D plot's lines and points. Hexbin rows give each bin's center and its
colorbar value. Columns take the axis labels, a series column when the plot has several series or a
legend, and the colorbar's label for its values. Every row is kept. A plot whose columns would share
a name still draws, and **Show data** names the clash.

The first 2D plot carries details. Date axes keep their dates, and axis labels name the values.
Marks outside the drawn axes are clipped without dropping backing rows. If mark details pass the
runtime limits, the figure and its data stay available with a visible explanation.

### Large figures

A figure whose SVG would pass the SVG cap draws its dense collections and long lines as embedded
rasters at 192 dpi, for that save only. Axes, ticks, text and legends stay vector, and hover marks
come from the data, not the SVG. The figure skips the vector save when a low per-mark estimate
already passes the cap. A figure still over the cap after rasterizing fails.

## Altair

Python's `chart(figure, alt=...)` also accepts an Altair chart. It draws the chart's full Vega-Lite
spec through the Vega-Lite renderer, keeping authored configuration. `alt` becomes its description.
Inline values and named datasets back **Show data** with their real rows. Use Altair's
`.interactive()` for zoom.

| Pick                | Selects                                                                  | Returned pick                                          |
| ------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------ |
| `x` or `y`          | Number or date ranges, whole histogram bins, or categories on that axis  | `is_picked`, `range`, `categories`, `contains(values)` |
| `xy`                | Both axes                                                                | `x`, `y`, `contains(x, y)`                             |
| `color`             | The color encoding's categories, through its legend or category controls | As for `x`                                             |
| `point` or `points` | One original row, or several                                             | `is_picked`, `row` and `x`, or `rows`                  |

Vega resolves the actual scale before the cell publishes a color pick. Every pick reruns its
readers.

## Plotly

Python's `chart(figure, alt=...)` accepts a Plotly figure, and R's
`typerion::chart(plotly::plot_ly(...), alt=...)` accepts a Plotly widget. The frame draws Plotly.js
4.1.1 and 2.25.2, from hash-checked bundles, and refuses other Plotly.js versions. The supported
native packages are Python Plotly 7.1.0 and R Plotly 4.12.1. The frame loads the smallest matching
bundle when it first draws the figure, not with the reader's first load, and does not enable
JavaScript `eval`.

Python installs a Plotly renderer that sends `figure.show()` through `chart(figure)`. The cell's
`display(figure)` and `IPython.display.display(figure)` take the same path, with the same figure
JSON, theme, **Show data** and recording.

The figure JSON is limited to 4,194,304 UTF-16 code units before parsing.

### Look

Figures use the page's font and chart colors and keep authored trace colors and axis labels. An
unplaced legend moves below the chart on a phone and back beside it when wide. Long titles wrap
inside the chart below its mode bar.

- **Python:** Plotly Express gets the page's category colors before it creates traces. Heatmaps
  without an authored scale use the page's sequential palette. Explicit scales and templates keep
  their colors.
- **R:** `ggplotly`'s scale and geom defaults resolve before conversion, while authored palettes and
  fixed colors can still be told apart from defaults. `plot_ly`'s unchosen palettes use the page's
  category and sequential colors. Authored colors and opacity stay unchanged, even when they match
  R's defaults.

The shared details show native values, with keyboard navigation for flat marks and SVG shapes.

### Show data

Scatter, 3D scatter, bar, pie and Sankey figures keep queryable rows. Axis labels name plotted
columns, series names tell traces apart, and Sankey links name their ends. An unsupported data shape
leaves the figure visible and reports why data is unavailable.

### Picks

| Pick              | Python | R   | Notes                                                                                                     |
| ----------------- | ------ | --- | --------------------------------------------------------------------------------------------------------- |
| `x`, `y`, `xy`    | Yes    | Yes | Same ranges, categories and `contains` as SVG charts. Dates stay native. Histogram drags take whole bins. |
| `color`           | Yes    | No  | Selects named traces through legend entries or category controls.                                         |
| `point`, `points` | Yes    | Yes | `point` returns one row and its x value. `points` returns rows in original input order.                   |

Escape clears the focused chart's selection. On a phone, hold before dragging to brush.

A `color` pick exposes `categories`, `is_picked` and `contains(values)`. Before a reader picks, it
includes every named series in trace order. Give each trace a name, or use Plotly Express's `color`
argument. Each legend click toggles the matching category chip and reruns the pick's consumers.
Without a color-bound legend, Plotly keeps its native click-to-toggle and double-click-to-isolate,
including in recorded drawings.

Read selected marks with `chart(figure, pick='point', label='Place')` in Python or
`typerion::chart(widget, pick = "points", label = "Places")` in R. `points` includes selections
across traces from Plotly's lasso or box tool. Pie slices, geographic points, treemap regions and
scatter points keep their original row identities. Empty picks keep native column types. Unsupported
trace types refuse picking before registering a control.

Geographic points draw without a basemap through `figure.update_geos(visible=False)` in Python. Map
shapes and basemaps need Plotly's external TopoJSON asset, which core does not ship and its sandbox
policy does not allow.

## R figures

`typerion::svg(markup)` shows an authored SVG document through the shared SVG renderer. An SVG,
chart or table fills the cell's one display face. Two plots, or a plot and `typerion::table()`, get
the one-face error. A plot and `print(frame)` work together: the data frame goes to the log.

Plain `plot()`, `hist()` and `barplot()` draw native SVG. A ggplot2 or lattice object draws through
`print(p)` or a visible last expression, including explicit prints inside loops and functions.
Assignment alone does not draw. Plain figures are 7 by 4.5 inches. Call
`dev.new(width = 7, height = 3)` before drawing to choose another size. `typerion::chart()` adds
picks that feed other cells, custom alternative text, and Plotly.

These figures get the same details as `typerion::chart()`. **Show data** keeps every projected row,
including real dates and labels, even when details are refused. Unsupported native geometry still
draws, with an explanation when its details or data cannot be read.

ggplot2 and lattice use the page's category palette by default. ggplot2 draws without its own
background, and page inks work in light and dark. Authored themes, geom defaults and lattice
`par.settings` keep their choices.

### Summaries

- ggplot2 boxes expose one row per group: Max, Q3, Median, Q1 and Min of the value axis. Max and Min
  are the drawn whisker ends, without outliers.
- Violins expose one span per group, not the density samples along their outlines.
- Rectangles from `geom_rect()`, as in waterfalls and funnels, expose their authored rows. Their
  details sit at each rectangle's center, and a pointer can read the whole rectangle.

Details and **Show data** use these summaries, with facet columns kept for each panel.

### Picks

```r
picked <- typerion::chart(plot(0:99, 0:99), pick = "x", label = "Picked")
#' @export
ends <- picked$range
```

Omit `pick` to draw only. `label` defaults to the name of a direct assignment.

| Pick     | Libraries                | Returned pick                                                                               |
| -------- | ------------------------ | ------------------------------------------------------------------------------------------- |
| `x`, `y` | ggplot2, lattice, base R | `$is_picked`, `$range`, `$categories`, `$contains(values)`. Date ranges keep their R class. |
| `xy`     | ggplot2, lattice, base R | Also `$x` and `$y`. `$contains(x, y)` checks both axes.                                     |
| `point`  | ggplot2, lattice, base R | `$is_picked`, `$row`, `$x`, `$contains(values)`, with native dates.                         |
| `points` | ggplot2, lattice, base R | `$rows`, a data frame with native types in chart order.                                     |
| `color`  | ggplot2 only             | Discrete color or fill groups.                                                              |

- Polar bars pick their slices instead of axes. A donut with one data row per slice keeps the
  complete row, and its fill category names `$x`.
- A ggplot2 `color` pick is shared by legend entries, mark clicks and category controls. A drag
  across violins selects every group it crosses. Base R and lattice refuse `color` and point to
  ggplot2.
- ggplot2 histograms select whole bins. Facets and lattice panels share a choice when their picked
  axes match the first panel's scales, even when an unpicked axis differs.
- The range controls below the chart bind keyboard changes to the same pick. Without `pick`,
  keyboard detail navigation selects nothing.
- Unsupported coordinates or transformations explain how to draw without a pick.

## Lua images

`require("typerion.view").image(source)` shows PNG, JPEG, GIF, WebP or SVG on the responsive SVG
surface. `source` accepts a native file path, a selected file, raw bytes, a base64 image data URL,
an SVG data URL or SVG markup. Read native file bytes with `io.open`, or pass bytes from another
cell directly.

Raster images keep their decoded size. SVG sources go through the shared SVG sanitizer. Both use the
figure cap and the SVG recording path.

## Country maps

The sandbox serves 177 Natural Earth country shapes at `/data/countries-110m.json`, as TopoJSON's
`countries` feature. The file and its [provenance](../packages/runtime/src/vendor/data/README.md)
ship with core. Maps need no external data host, and the display frame allows none.

- **Vega-Lite and Altair** keep their country rows inline and look up shapes from that URL. Use
  TypeScript's `chart(spec, {pick: 'points'})` or Python's `chart(figure, pick='points')`.
- **R** opens the same path with `sf::st_read`, wraps the dateline with `sf::st_wrap_dateline`, and
  draws one `geom_sf` layer through `typerion::chart(plot, pick = "points")`. A native map pick
  needs one panel and one shape per data row.

Click or Enter toggles a country. Arrow keys move among countries, and Escape clears the pick.
`point` selects one country, and `points` keeps several in source order. Picks keep the rows without
their geometry. Plotly's CDN basemap is out of scope.

## Recording, loading and failures

A recorded figure keeps its spec, or its native JSON, and its first data page. It has no live pick
binding or table-query handle. Recorded Plotly figures also keep their library version, in the
version-2 record format. Recorded SVG figures keep their marks and semantic color legend maps.

Recorded color-bound figures keep `legendPick` (`controlId`, channels and axes). SVG figures also
keep a semantic `legendMap`. Neither holds a live binding identity. This metadata admits legend
input only, not live mark or brush picking. The first bound legend input starts the reader through
the queued-control path and survives the first live chart's default. The pending drawing covers the
handoff, while its semantic legend takes the rest of the gesture. Unbound recorded Plotly legends
keep native visibility toggling without starting the runtime. Records made before this metadata
existed gain it when recorded again.

A recorded figure that needs live execution keeps its reserved space while its cell runs. That wait
does not spend the drawing deadline or reveal an unverified saved drawing.

An admitted drawing request has a 30-second deadline for a missing payload, a silent frame or a
stalled draw. Chart-library loading has its own progress deadline. Load failures and drawing
timeouts offer **Retry**, which replaces the display frame. An explicit drawing error stays an error
until a valid figure arrives.
