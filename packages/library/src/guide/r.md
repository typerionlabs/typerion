# R

An R cell runs in webR, in the reader's browser. A cell shares each name marked `#' @export` above it,
and another R cell reads it as `cell.<name>::<export>`, with a cell name's dashes as underscores:
`cell.fetch_users::rows`. TypeScript and Python cells import it as data, and a data frame reaches them
as rows. What a cell prints goes to its log. Leave out the fence's `shares=`, which Typerion writes
after a run. See `cells-and-values`.

## The functions

Typerion's functions are in the `typerion` namespace. Write `typerion::` every time: base R has a
`table()` of its own.

- `typerion::table(frame, select = …, key = …)` shows a data frame, and with `select`, `"one"` or
  `"many"`, returns the picks. `key` names a column that keeps each pick on its row.
- `typerion::file(accept, multiple, label)` asks the reader for a file, which never leaves their
  browser: a path, or `NULL` until they choose one.
- `typerion.<workspace>.<notebook>::<name>` reads another notebook's exports, such as
  `typerion.math.constants::PHI`.

An R cell has no other control yet, and no way to show a plot yet. To show an R result as a chart,
export the data frame and draw it in a TypeScript cell. See `charts`.

A cell reads a URL as R does anywhere, as `read.csv(url)`, from a server that lets other sites read
it. See `files-and-data`.

A function or a model stays with R cells, and other languages get the data it computes.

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
