# Charts

Contributor reference for the behavior of the current implementation. For notebook-writing instructions, start with the [author guide](../packages/library/src/guide/start.md).

## Vega-Lite chart picks

`chart(spec, {pick})` from `typerion:view` returns a signal. Omit the options to draw without a pick.
An unplaced legend moves below a phone chart and back beside it when the frame widens.
The modes preserve the authored pick shapes:

- `x`, `y` and `color`: `isPicked`, `range`, `categories` and `contains(value)`.
- `xy`: `isPicked`, `x`, `y` and `contains(x, y)`.
- `point`: `isPicked`, `row`, `x` and `contains(value)`.
- `points`: `isPicked` and `rows`, in source order.

Lua's `require("typerion.view").chart(spec, {pick = "point"})` and `pick = "points"`
use the same source-row picks. They return native pick values and rerun the cell after a selection.
Lua's `alt` option replaces the spec's `description`, with or without a pick, as Python's does.

Ranges and categories have matching reader controls. Category lists above 200 entries remain
pickable on the chart instead of drawing every option as a pill. Point picks require inline
`data.values` or a top-level named dataset. Aggregated marks without a source-row identity cannot
be point-picked.

Combined chart-pick metadata is limited to 4 MiB per cell. Oversized metadata fails the cell clearly
instead of leaving it running. Recorded figures retain their spec and first data page, without live
pick bindings or table-query handles.

Both `point` and `points` pick the visible SVG shape when marks overlap. Legend picks also work with
independent categorical color scales in composed charts. Their categories form a first-seen union.
A picked value belongs to every view that shows it, even when the views give it different colors.
The reader control uses that value's first swatch.
Vega-Lite, ggplot2 and Matplotlib share category paint for marks and legend entries. Selected kinds
keep their authored SVG opacity, and the others dim. SVG legends use their own category metadata,
not Vega scene data. Clearing or retiring the pick restores authored opacity. Native Plotly repaints
its legend from the same pick after each plot, including layout and theme changes.

A legend bound to a color pick follows its category chips. Each click independently toggles one
category, including with Shift. Removing the last selected category clears the pick, so every series
is included again and no chip is checked. A double-click follows the chips, not native isolation.
Mark clicks and brushes keep their existing selection gestures. An unbound legend keeps the
library's authored behavior.

Recorded color-bound figures retain `legendPick` (`controlId`, channels and axes), and SVG figures
also retain their semantic `legendMap`. Neither contains a live binding identity. This metadata
admits legend input, not live mark or brush picking. The first bound legend input starts the reader
through the existing queued-control path and survives the first live chart's default. The existing
pending drawing covers the handoff, while its semantic legend receives the rest of the native gesture.
Unbound recorded Plotly legends keep native visibility toggling without starting the runtime. Older
records acquire this metadata when they are recorded again.

The host loads pick-message validation only after an admitted gesture from a bound chart.
Pending gestures keep their order, and removing the frame retires pending input.
Retained-chart reply validation uses the same on-demand module after a limits request.

Vega-Lite charts with inline or top-level named data have **Show data** below the figure. The
table uses the same search, filters, sorting and pages as other notebook tables, without fetching
remote chart data. Pick-many charts also offer a picked-row tally and **Picked only**. Chart gestures
turn that view on unless you turned it off. Unchecking a table row keeps it in the current view.
Pick-one tables show their selection through the row's radio and highlight, without a tally or
**Picked only**.
Table picks use the chart's existing control and re-run its consumers, while changing the table's
view does not change the pick. Closing the table resets its search, filters, sorting and page.
Row controls keep keyboard focus while the table refreshes their pick state.
If the data cannot form a table, **Show data** explains why and the chart still renders.

## Vega-Lite chart scrolling

When an interval selection binds scales (`bind: "scales"`), plain wheel scrolling stays with the
page. Hold Ctrl or ⌘ while scrolling to zoom the chart. If a nested chart binds scales, this policy
applies to its whole figure.

On a touch screen, one finger scrolls past the chart. A swipe shows “Use two fingers to move the
chart”. Spread two fingers to zoom, or move them together to pan.

Vega-Lite, native Plotly and zoom-enabled Matplotlib charts share **Reset zoom** below the figure.
It returns to the drawn view and puts focus back on the chart. Its reserved place keeps the data row's
height when it hides.

## Observable Plot figures

TypeScript cells pass a figure from `@observablehq/plot` to `chart(Plot.plot(…), {pick, label})`.
It draws as SVG with the page's colors, hover and tap details, keyboard navigation and **Show data**.
Picks support `x`, `y`, `xy` and `points`, read by other cells through the same signals as Vega-Lite.
An absent axis, or a `point` or `color` pick, gives a clear refusal.

SVG displays carry optional hover marks and an axis pick map. Recorded figures keep their marks,
and semantic color legend maps, but never live pick bindings. If marks exceed the total text cap, the
chart keeps drawing and axis picking, and explains why details are unavailable. Axis picks stay
keyboard-focusable without mark details, and Escape clears their selection.

For every chart, Escape or moving focus away hides the details without resetting the keyboard's
reading position.
Calendar-day details use the same words across libraries, including a two-digit day:
`Day: Jan 01, 2025`. Observable Plot and Plotly share the runtime's UTC date formatter.
Vega-Lite and Altair also keep plain ISO days in UTC in explicitly listed tooltips, even when the day
is not drawn on an axis. Date axes, picks and **Show data** keep the same calendar day in every time zone.

SVG pick maps can carry shared-axis panels, whole-bin boundaries and drawn legend metadata. Category
order follows the visible legend. Each retained Matplotlib redraw carries fresh mark details or a
capped refusal, rather than keeping the previous drawing's geometry.

The Plot e2e replays pinned real runtime and checker responses from `plotResponses.fixture.har.zip`.
Its provenance includes source URLs, SHA-256 hashes and upstream license notices. An uncaptured
external request fails the spec instead of reaching the network.

## Matplotlib figures

Python cells use `from typerion.view import chart` and `chart(figure, alt='Trial yields')` to show a real
Matplotlib `Figure`. A cell shows one figure. Ordinary `__all__` exports keep their Python object
identity, and drawing a figure does not require `__all__`.

Default series use the page's category palette. An authored `axes.prop_cycle` keeps its own colors.

Bind a reader's axis choice with `picked = chart(figure, pick='x', label='Picked')`.
The supported modes are `x`, `y`, `xy`, `color` and `point`. Omit `pick` to draw without a selection.
The label defaults to a direct assignment's name. Picks expose `is_picked`, `range`,
`categories` and `contains(value)`. An `xy` pick has `x`, `y` and `contains(x, y)`.
Until a reader picks, numeric and date ranges cover the plotted values and category picks include
every category. A reader's move reruns the Python cell with the updated native pick.
Use `pick='color'` for named series. Native legend entries and the category controls share the
same pick, in the drawn legend's order. Lines, scatter points and bar groups retain their own colors.
A Python cell that imports the pick reads the same categories and membership after selection and clear.
Use `pick='point'` to read one mark's `row` and native `x` value. Categories stay strings, dates stay
Python dates, and clearing returns `None` for both. Marks retain their backing-row positions even
outside the current axis limits or after a zoom redraw. Unsupported geometry refuses point picking
instead of returning a different row.

Histogram drags take whole bins. A drag in any panel with matching picked scales draws the pick in
every matching panel. Number, date, categorical and reversed logarithmic axes retain their units.
The keyboard controls beside the chart make the same choice as a drag.

`chart(figure, zoom=True)` requires rectilinear 2D axes and retains the first plot's continuous axes.
Its SVG display includes a `chartId` and zoom metadata in SVG points, with date domains in epoch
milliseconds. Linear and logarithmic axes may be reversed. Category axes are excluded. A fully
categorical plot or a 3D figure refuses zoom. A nonzoom 3D figure remains supported.

Readers hold Ctrl or ⌘ while scrolling to zoom. Plain wheel and one-finger gestures scroll the page.
Drag to pan a chart without a pick. On a bound chart, drag to pick or hold Ctrl or ⌘ to pan.
Use two fingers to pinch and pan. With the chart focused, `+` and `-` zoom,
Shift and the arrow keys pan, and `0` resets. **Reset zoom** returns focus to the chart.
Python redraws the retained figure at the new limits, with fresh details and axis geometry.

Hosts call `RuntimeHost.redrawChart(cellName, chartId, {x: [left, right], y: [bottom, top]})` to redraw
the actual retained figure without evaluating its author. Omitted axes return home. Pass `undefined`
or `{}` to reset both axes. Limits must be finite and distinct. Logarithmic limits must be positive.
An unknown or retired figure resolves to `undefined`, never an empty SVG. Replacing, dropping or
renaming its author, a failed body, Python worker retirement and host disposal followed by frame
removal retire ownership and settle pending redraws. A successful same-incarnation author rerun keeps
eligible reader limits.
The host refuses excess pending redraws before sending more work. Wait for an accepted question to
finish before requesting another.

A figure also has **Show data**: a row for every value its first plot draws, from its lines, points,
bars, contours and linear-axis hexbins, or a 3D plot's lines and points. Hexbin rows give each bin's
center and its colorbar value. Columns take the axis labels, with a series column
when the plot has several or a legend, and a colorbar's label for its values. Every row is kept. A
plot whose columns would share a name still draws, and **Show data** says which name.

Its first 2D plot also carries hover and tap details, read one mark at a time with the keyboard.
Date axes keep their dates and axis labels name the values. Marks outside the drawn axes are clipped
without discarding backing rows. If mark details exceed the runtime limits, the figure and its data
remain available with a visible explanation. A retained redraw replaces the marks or their refusal
together with the SVG, never reuses the previous drawing's coordinates.

The retained-axis API remains Matplotlib-only. Picks can be combined with `zoom=True`: every redraw
updates the pick's coordinate map and keeps the selection drawn. Plotly and Altair figures refuse
`zoom=True`. JavaScript's raw `svg(markup)` has no retained zoom capability.

## Altair charts

Python's `chart(figure, alt=...)` also accepts a native Altair chart. It draws the chart's complete
Vega-Lite specification through the existing renderer, preserving authored configuration. Explicit
`alt` becomes its description. Inline values and named datasets back Show data with their real rows.
Use Altair's `.interactive()` for its own zoom. `zoom=True` remains Matplotlib-only.
Use `pick='x'` or `pick='y'` for number or date ranges, whole histogram bins, or categories on that axis.
Its native pick exposes `is_picked`, `range`, `categories` and `contains(values)`.
Use `pick='xy'` for both axes, with `x`, `y` and `contains(x, y)` on the returned pick.
Use `pick='color'` for the color encoding's categories, selected through its legend or category controls.
Vega resolves the actual scale before the cell publishes its pick to readers.
Use `chart(figure, pick='point')` for one original row or `pick='points'` for several.
The returned pick exposes `is_picked`, `row` and `x`, or `rows`, and reruns its readers.

## Country maps

The sandbox serves 177 Natural Earth country shapes at `/data/countries-110m.json`, as TopoJSON's
`countries` feature. The file and its [provenance](../packages/runtime/src/vendor/data/README.md) ship
with core. No external data host is needed or allowed by the display frame.

Vega-Lite and Altair maps keep their country rows inline and look up the shapes from that URL.
Use TypeScript's `chart(spec, {pick: 'points'})` or Python's `chart(figure, pick='points')`.
R opens the same path with `sf::st_read`, wraps the dateline with `sf::st_wrap_dateline`, and draws
one `geom_sf` layer through `typerion::chart(plot, pick = "points")`. A native map pick requires one
panel and one shape per data row. Picks retain the rows without their geometry.

Click or Enter toggles a country. Arrow keys move among countries, and Escape clears the pick.
`point` selects one country, while `points` keeps several in source order. Other cells read the
selection through the usual chart-pick API. Plotly's separate CDN basemap remains out of scope.

## R figures

Use `typerion::svg(markup)` to show an authored SVG document through the shared SVG renderer.
An SVG, chart or table occupies the cell's one display face.

Plain `plot()`, `hist()` and `barplot()` draw native SVG. A ggplot2 or lattice object draws through
`print(p)` or a visible last expression, including explicit prints inside loops and functions.
Assignment alone does not draw. These figures use the same chart reader, keyboard, hover and tap
details as `typerion::chart()`. **Show data** keeps all projected rows, including real dates and labels.
A detail-limit refusal does not discard those rows. Unsupported native geometry still draws,
with an explanation when its details or backing data cannot be read.
`typerion::chart()` still adds picks that feed other cells, custom alternative text and Plotly.
Plain figures default to 7 by 4.5 inches. Call `dev.new(width = 7, height = 3)` before drawing to
choose a different size. Two plots or a plot and `typerion::table()` get the one-face error.
A plot and `print(frame)` work together: the data frame goes to the log.

ggplot2 and lattice use the page's category palette by default. ggplot2 draws without its own
background so page inks work in light and dark. Authored themes, geom defaults and lattice
`par.settings` keep their choices.

ggplot2 boxes expose one summary row per group: Max, Q3, Median, Q1 and Min of the value axis.
Max and Min are the drawn whisker ends, excluding outliers. Violins expose one span per group,
not the density samples along their outlines. Keyboard details and **Show data** use these same
summaries, with facet columns kept for each panel.

Rectangles from `geom_rect()` expose their authored rows, as waterfalls and funnels do. Their hover
and keyboard details sit at each rectangle's center, and a pointer can read the whole rectangle.

Bind a reader's axis choice with `pick = "x"`, `"y"` or `"xy"`:

```r
picked <- typerion::chart(plot(0:99, 0:99), pick = "x", label = "Picked")
#' @export
ends <- picked$range
```

Omit `pick` to draw only. `label` defaults to a direct assignment's name. The returned pick exposes
`$is_picked`, `$range`, `$categories` and `$contains(values)`. An xy pick exposes `$x` and `$y`, and
`$contains(x, y)` checks both axes. Date ranges retain their R date or time class.

ggplot2, lattice and base R accept `pick = "point"` for one drawn mark. A point pick exposes
`$is_picked`, `$row`, `$x` and `$contains(values)`, retaining native dates.
Polar bars pick their slices instead of axes.
A donut with one data row per slice keeps the complete row, and its fill category names `$x`.
Use `pick = "points"` for several marks in any of these libraries. Its `$rows` data frame retains
native types and chart order, including complete source rows for a donut with one row per slice.

For ggplot2's discrete color or fill groups, use `pick = "color"`. Native legend entries, mark
clicks and category controls share the same choice. A drag across violins selects every group
it crosses. Base R and lattice keep axis picks and explain how to use ggplot2 for a color pick.

ggplot2 histograms select whole bins. ggplot2 facets and lattice panels share a choice when their
picked axes match the first panel's scales, even when an unpicked axis differs. The range controls
below the chart bind keyboard changes to the same native pick. Without `pick`, keyboard detail
navigation does not select notebook data. Unsupported coordinates or transformations explain how
to draw without a pick. R charts do not accept Matplotlib's retained-axis zoom options.

## Plotly figures

Python's `chart(figure, alt=...)` also accepts a native Plotly figure. R's
`typerion::chart(plotly::plot_ly(...), alt=...)` accepts a Plotly widget. Supported native packages
are Python Plotly 7.1.0 and R Plotly 4.12.1, using hash-checked Plotly.js 4.1.1 and 2.25.2 bundles.
The frame loads the smallest matching bundle when it first draws the figure, not with the reader's
initial code. It does not enable JavaScript eval.

Python installs a Plotly renderer that sends ordinary `figure.show()` calls through `chart(figure)`.
The cell's `display(figure)` and `IPython.display.display(figure)` use that same chart path.
These calls retain the supported path's figure JSON, theme, data backing and recording behavior.

The native figure JSON is limited to 4,194,304 UTF-16 code units before parsing. Figures use the
page's font and chart colors while keeping authored trace colors and axis labels. Ordinary wheel
scrolling stays with the page. Hold Ctrl or ⌘ while scrolling, or use two fingers, to move a zoomable
chart. The shared details show native values, with keyboard navigation for flat marks and SVG shapes.

Python Plotly Express assigns the page's category colors before creating traces. Heatmaps without
an authored scale use the page's sequential palette. Explicit scales and templates keep their colors.
R resolves `ggplotly`'s scale and geom defaults before conversion, while authored palettes and fixed
colors are still distinguishable from defaults. `plot_ly`'s unchosen palettes also use the page's category
and sequential colors. Authored colors and opacity remain unchanged, even when they match R's defaults.
An unplaced legend moves below a phone chart and back beside it when wide. Long titles wrap inside
the chart below its mode bar, then unwrap when the frame widens.

Scatter, 3D scatter, bar, pie and Sankey figures retain queryable **Show data** rows. Axis labels
name plotted columns, series names distinguish multiple traces, and Sankey links name their ends.
An unsupported data representation leaves the figure visible and reports why data is unavailable.
Use `pick='x'`, `'y'` or `'xy'` in Python, or `pick = "x"`, `"y"` or `"xy"` in R, for an
axis selection. Both languages expose the same ranges, categories and `contains` predicate as
native SVG charts. Date ranges keep native dates, and histogram drags take whole bins.
Escape clears the focused chart's selection. On a phone, hold before dragging to brush.
Python also accepts `pick='color'` to select named traces through native legend entries or category
controls. Each legend click toggles the matching category chip and reruns consumers of the pick.
Without a color-bound legend, Plotly keeps its native click-to-toggle and double-click-to-isolate
behavior, including in recorded drawings. R Plotly/ggplotly supports axis and point picks, not color picks.
The native pick exposes `categories`, `is_picked` and `contains(values)`. Until a reader picks, it
includes every named series in trace order. Give each trace a name, or use Plotly Express's `color`
argument.
Use `chart(figure, pick='point', label='Place')` in Python or
`typerion::chart(widget, pick = "points", label = "Places")` in R to read selected marks.
`point` returns one row and its x value. `points` returns selected rows in original input order,
including selections across traces from Plotly's lasso or box tool. Pie slices, geographic points,
treemap regions and scatter points retain their original row identities. Empty picks retain native
column types. Unsupported trace types refuse picking before registering a control.
Geographic points can draw with `figure.update_geos(visible=False)` in Python, without a basemap.
Map shapes and basemaps require Plotly's external TopoJSON asset, which core does not ship or allow
through its sandbox policy. Matplotlib's `zoom=True` and retained-axis redraw API remain SVG-only.

A Matplotlib figure whose SVG would pass the SVG cap draws its dense collections and long lines as
embedded rasters at 192 dpi, for that save only. Axes, ticks, text and legends stay vector, and hover
marks come from the data, not the SVG. The figure skips the vector save when a low per-mark estimate
already passes the cap. A figure still past the cap after rasterizing fails as before.

Recorded Plotly figures keep their native JSON, library version and observed data page in the
unchanged version-2 format. They carry no live pick binding or table-query handle.

## Lua images

`require("typerion.view").image(source)` shows PNG, JPEG, GIF, WebP or SVG on the existing
responsive SVG surface. `source` accepts a native file path, a selected file, raw binary bytes,
a base64 image data URL, an SVG data URL or SVG markup. Read native file bytes with `io.open`
or pass bytes from another cell directly.

Raster images retain their decoded dimensions. SVG sources use the shared SVG sanitizer.
Both use the existing figure cap and SVG recording/replay path.

## Figure loading and failures

A recorded figure that needs live execution keeps its reserved space while its cell runs. That wait
does not spend the drawing deadline or reveal an unverified saved drawing.

An admitted drawing request has a 30-second deadline for a missing payload, silent frame or stalled
draw. Chart-library loading uses its own progress deadline.

Load failures and drawing timeouts offer **Retry**, which replaces the display frame. An explicit
drawing error stays an error until a valid figure arrives.
