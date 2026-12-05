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
stopifnot(
  inherits(cell.given::when, "POSIXct"),
  format(cell.given::when, "%Y-%m-%dT%H:%M:%SZ", tz = "UTC") == "2026-11-06T12:00:00Z",
  is.numeric(cell.given::big), cell.given::big == 2^64,
  is.data.frame(cell.given::rows), all(checks),
  identical(texts, c("say \"hi\"\n`there`", "if|...|a b|back`tick")),
  identical(framed, c("row.names", "mixed", "", "2", "list")),
  cell.given::deep$a$b$c$d$e == 1
)
#' @export
deepest <- cell.given::deep$a$b$c$d$e
#' @export
frame <- data.frame(day = as.Date("2026-11-06"), level = factor("high"), n = 2L)
#' @export
moment <- as.POSIXct("2026-11-06 12:00:00", tz = "UTC")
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
stopifnot(tripled == 9, slope == -5.34)
```

```ts {#back}
import {frame, missing, moment, named, nested, nothing} from 'cell:seen';
const [row] = frame as {day: Date; level: string; n: number}[];
const namedValues = named as {a: number; b: number};

if (!(row.day instanceof Date) || row.day.toISOString() !== '2026-11-06T00:00:00.000Z') {
  throw new Error('Wrong day');
}
if (!(moment instanceof Date) || moment.toISOString() !== '2026-11-06T12:00:00.000Z') {
  throw new Error('Wrong instant');
}
if (
  row.level !== 'high' ||
  row.n !== 2 ||
  namedValues.a !== 1 ||
  namedValues.b !== 2 ||
  Object.keys(namedValues).length !== 2 ||
  JSON.stringify(nested) !== '[1,"two",{"three":3}]' ||
  nothing !== null ||
  JSON.stringify(missing) !== '[1,null]'
) {
  throw new Error('Wrong R values');
}
export {frame, missing, moment, nothing};
```

```r {#roundtrip}
frame <- cell.back::frame
stopifnot(
  is.data.frame(frame), identical(class(frame$day), "Date"),
  identical(as.character(frame$day), "2026-11-06"),
  inherits(cell.back::moment, "POSIXct"),
  format(cell.back::moment, "%Y-%m-%dT%H:%M:%SZ", tz = "UTC") == "2026-11-06T12:00:00Z",
  identical(frame$level, "high"), frame$n == 2,
  is.null(cell.back::nothing), cell.back::missing[1] == 1, is.na(cell.back::missing[2])
)
```
