# R

An R cell runs in webR, in the reader's browser. See `cells-and-values`.

- `#' @export` above a definition shares it. Another R cell reads it as `cell.<name>::<export>`, with
  the cell name's dashes as underscores: `cell.fetch_users::rows`.
- TypeScript and Python cells import it as data, and a data frame reaches them as rows. A function or
  a model stays with R cells, and other languages get the data it computes.
- Printed text and data frames go to the log. Printed plots become figures.
- Leave out the fence's `shares=`, which Typerion writes after a run.

## Plain R plots

Draw with `plot()`, `hist()` or `barplot()` as in R. A ggplot2 or lattice object draws when printed:
write `print(p)`, or leave a visible `p` as the last expression. Inside a loop or function, call
`print(p)` explicitly. Assigning `p <- ggplot(...)` alone does not draw it.

Where the plot's geometry can be read, these figures get the same theme, chart reader, details and
**Show data** as `typerion::chart()`. Use `typerion::chart()` for Plotly, for your own alternative
text, or to feed a reader's pick to another cell. `dev.new(width = 7, height = 3)` before drawing sets
a plain figure's size in inches.

## The functions

Typerion's functions are in the `typerion` namespace. Write `typerion::` every time: base R has a
`text()`, a `date()` and a `table()` of its own.

- The controls: `typerion::slider`, `number`, `text`, `date`, `datetime`, `color`, `file`, `play`,
  `choice`, `multiselect`, `toggle` and `button`. Each is the value itself, and moving one runs the
  cell again. Each gives:
  - `slider`, `number` and `play`: a `numeric`, and a slider with `value = c(low, high)` a numeric
    pair, low then high.
  - `text`, `color` and `choice`: a `character`. A color is lowercase hex, and a choice is its option's
    value.
  - `multiselect`: a `character` vector in the options' order, `character(0)` when nothing is picked.
  - `date`: a `Date`, and with two days, a `Date` pair.
  - `datetime`: a `POSIXct` in its `tz`, or on the reader's own clock without one.
  - `toggle`: a `logical`.
  - `button`: an `integer` count of presses, from 0, as Shiny's `actionButton` gives.
  - `file`: a path, or `NULL` until the reader chooses one.
- `typerion::table(frame, select = …, key = …)` shows a data frame, and with `select`, `"one"` or
  `"many"`, returns the picks. `key` names a column that keeps each pick on its row.
- `typerion::chart(plot, alt = …, width = …, height = …, pick = …)` shows a base, lattice or ggplot2
  plot, or a plotly chart, drawn in the page's theme. `alt` names it for a screen reader, or its titles
  do. `width` and `height` are in inches, as R's own devices take them, 7 by 4.5 by default. With
  `pick`, `"x"`, `"y"`, `"xy"`, `"color"`, `"point"` or `"points"`, it returns what the reader picks.
  `"color"` reads a ggplot2 legend, so a base, lattice or plotly chart takes every pick but `"color"`.
  See `charts`.
- `typerion::svg(markup)` shows an SVG figure.
- A cell shows one figure or interactive table. A second plot, `typerion::table` or `typerion::svg`
  is an error, so give each its own cell. A plot and `print(frame)` can share a cell: the data frame
  goes to the log.
- `typerion.<workspace>.<notebook>::<name>` reads another notebook's exports, such as
  `typerion.constants.math::GOLDEN_RATIO`.

A cell reads a URL as R does anywhere, as `read.csv(url)`, from a server that lets other sites read
it. See `files-and-data`.

## Controls

````markdown
---
typerion: 1
title: 'A gauge'
---

```r {#gauge read="code output"}
amount <- typerion::slider(min = 0, max = 100, value = 40, step = 1, unit = "%")
when <- typerion::datetime(value = "2026-03-13T09:00", tz = "Europe/London")
moons <- typerion::multiselect(options = c("Io", "Europa", "Titan"), value = "Io")

#' @export
summary <- sprintf("%d%% at %s, with %d moons", as.integer(amount), format(when, "%H:%M"), length(moons))
```
````

## A table a reader picks from

````markdown
---
typerion: 1
title: 'Planets'
---

```r {#picked read="code output"}
planets <- data.frame(name = c("Mercury", "Earth", "Mars"), moons = c(0, 1, 2))

#' @export
picked <- typerion::table(planets, select = "many", key = "name")
```
````

## A model, which stays in R

````markdown
---
typerion: 1
title: 'A fit'
---

```r {#fit}
heights <- data.frame(age = c(2, 4, 6, 8), height = c(86, 102, 115, 128))

#' @export
model <- lm(height ~ age, data = heights)
```

```r {#predicted read="code output"}
#' @export
predicted <- data.frame(age = 10, height = predict(cell.fit::model, data.frame(age = 10)))
```
````
