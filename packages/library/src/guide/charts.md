# Charts

Draw in each language's own library, written as its authors write it. Typerion fills in the look:
fonts, colors, tooltips and the keyboard. Say only what carries meaning: the data, the marks, the
scales and the order.

## What draws in each language

- **TypeScript: Vega-Lite.** `chart(spec, {pick})` from `typerion:view`. A spec fills the page's width,
  so give it a height and no width. Put its rows in `data.values`, which a mark pick needs: fetch a
  larger table in a TypeScript cell first. Name it for a screen reader with the spec's `description`,
  or its title names it.
- **TypeScript: Observable Plot.** Import `@observablehq/plot` and pass its figure to
  `chart(Plot.plot(…), {pick})`. The page adds its colors, hover and tap details, keyboard navigation
  and **Show data**.
- **Python: Matplotlib, Altair and Plotly.** `chart(figure, alt=…, pick=…, label=…)` from
  `typerion.view`, drawn in the page's theme. `alt` names it for a screen reader, or its titles do.
- **R:** draw base graphics normally. Print a lattice or ggplot2 object with `print(p)` or a visible
  last expression. Use `typerion::chart(plot, alt = …, width = …, height = …, pick = …)` for picks
  that feed other cells, custom alternative text, or Plotly.
- **Lua: Vega-Lite.** `chart(spec, {pick="x", label="Days"})` from `require("typerion.view")`.
  Write the spec as a Lua table, with rows in `data.values` and a `description` for its accessible name.
  Picks take `x`, `y`, `xy` or `color`. See `lua`.

A cell shows one face, so a second chart, table or figure in the same cell is an error: put each in its
own cell.

## The recommended library

- **TypeScript: Vega-Lite.** `chart(spec, {pick})` from `typerion:view`.
- **Python: Altair.** `chart(altair_chart, pick=…)` from `typerion.view`.
- **R: ggplot2.** A visible `ggplot(…) + geom_…()` draws directly. Use
  `typerion::chart(ggplot(…), pick = …)` to feed a pick to another cell.

Each takes every pick. The others draw through `chart` too, for an author who knows them.

## Which library draws what

The recommended three draw lines, areas, histograms, box plots, scatters, bars, small multiples and
maps. Reach for another library only for what it alone does:

- **3D charts:** Plotly, in Python or R.
- **Treemaps, sunbursts and Sankeys:** Plotly. Vega-Lite draws none of them.
- **Waffles and trees:** Observable Plot, in a TypeScript cell.
- **A 3D scene or anything else custom:** any npm package in a TypeScript view, such as three.js, fed by
  any language's data.
- **Diagrams:** Mermaid for sequences, flowcharts and most kinds, Graphviz for big, tangled graphs. Both
  are fences in a text cell. See `text`.

Pass a chart only the columns it draws. Altair embeds the whole table it's given in the figure, and a
figure past 4 MB of Vega-Lite or Plotly, or 8 MB of SVG, doesn't draw.

The library's chart notebooks draw each kind in each library: `examples/over-time-and-spread`,
`examples/comparing`, `examples/parts-and-flows` and `examples/maps`.

## A chart is an input

In TypeScript, with `pick`, a reader's pick is the chart's value, in the data's own units:

- `'x'` or `'y'`: a drag along that axis. A number or date axis gives `.range`, a pair, and a category
  axis `.categories`, by a click on a bar or a drag across several.
- `'xy'`: a box across both, with `.x` and `.y`, each such a pick.
- `'color'`: series or categories from the legend, as `.categories`.
- `'point'`: one mark, by click, tap or keyboard, as its `.row`.
- `'points'`: any number of marks, each click taking one or letting it go, as their `.rows`.
- An axis or legend with nothing picked means everything, and `.isPicked` is false. A mark pick with
  nothing picked holds no rows.

`label` names the pick, as a control's label does: `chart(spec, {pick: 'x', label: 'Days'})`.
In Python, use keyword options: `chart(figure, pick='x', label='Days')`. A Python pick uses
`is_picked` instead of `isPicked`.
Calendar-axis ranges contain Python `date` values. Timestamp-axis ranges contain aware UTC `datetime`
values, even when their ends fall at midnight.

Observable Plot supports `x`, `y`, `xy` and `points`. Its `point` and `color` picks are refused.

````markdown
---
typerion: 1
title: 'Rain'
---

```ts {#days read="code output"}
import {chart} from 'typerion:view';

const spec = {
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: 'Rain on each day of a week',
  data: {
    values: [
      {day: 'Mon', rain: 2},
      {day: 'Tue', rain: 5},
      {day: 'Wed', rain: 1}
    ]
  },
  mark: 'bar',
  encoding: {x: {field: 'day', type: 'nominal'}, y: {field: 'rain', type: 'quantitative'}},
  height: 200
} as const;

export const days = chart(spec, {pick: 'x', label: 'Days'});
```

```ts {#picked}
import {days} from 'cell:days';

export const picked = days.get().categories ?? [];
```
````

## Zoom

A chart zooms when its author asks, in the library's own way: Vega-Lite's `bind: 'scales'` on an
interval selection, or `zoom=True` for a Matplotlib figure. Zooming never changes the data or a pick.

## Diagrams

Mermaid for sequences, flowcharts and most kinds, Graphviz for big, tangled graphs. Both are fences in
a text cell. See `text`.
