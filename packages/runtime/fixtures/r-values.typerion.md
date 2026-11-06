---
typerion: 1
title: 'R values'
summary: 'Values keep what they mean as they cross between TypeScript and R, and R code stays in R.'
---

```ts {#given}
export const when = new Date('2026-11-06T12:00:00Z');
export const big = 18446744073709551617n;
export const nothing = null;
export const lows = [Number.NaN, Number.NEGATIVE_INFINITY];
export const rows = [
  {name: 'a', size: 1},
  {name: 'b', size: null}
];
export const point = {x: 1.5, label: 'say "hi"\n`there`'};
export const odd = {if: 1, '...': 2, 'a b': 3, 'back`tick': 4};
export const table = [
  {'row.names': 1, mixed: 1, '': 'a'},
  {'row.names': 2, mixed: 'b', '': 'c'}
];
export const deep = {a: {b: {c: {d: {e: 1}}}}};
```

```r {#seen}
#' @export
kinds <- c(
  class(cell.given::when)[1],
  format(cell.given::when, "%Y-%m-%dT%H:%M:%SZ", tz = "UTC"),
  class(cell.given::big),
  class(cell.given::rows)
)
#' @export
checks <- c(
  is.null(cell.given::nothing),
  is.nan(cell.given::lows[1]),
  is.infinite(cell.given::lows[2]),
  is.na(cell.given::rows$size[2]),
  cell.given::big == 2^64
)
#' @export
texts <- c(cell.given::point$label, paste(names(cell.given::odd), collapse = "|"))
#' @export
framed <- c(names(cell.given::table), nrow(cell.given::table), class(cell.given::table$mixed))
#' @export
deepest <- cell.given::deep$a$b$c$d$e
#' @export
frame <- data.frame(day = as.Date("2026-11-06"), level = factor("high"), n = 2L)
#' @export
named <- c(a = 1, b = 2)
#' @export
nested <- list(1, "two", list(three = 3))
#' @export
nothing <- NULL
#' @export
missing <- c(1, NA)
#' @export
triple <- function(x) x * 3
#' @export
model <- lm(mpg ~ wt, mtcars)
```

```r {#uses-code}
#' @export
tripled <- cell.seen::triple(3)
#' @export
slope <- round(unname(coef(cell.seen::model))[2], 2)
```

```ts {#back}
import {frame, missing, named, nested, nothing} from 'cell:seen';

const [row] = frame as {day: Date; level: string; n: number}[];
export const dayText = row.day.toISOString();
export const level = row.level;
export const sum = (named as {a: number; b: number}).a + (named as {a: number; b: number}).b;
export const nestedText = JSON.stringify(nested);
export const isNull = nothing === null;
export const missingText = JSON.stringify(missing);
```
