---
typerion: 1
title: 'R errors'
summary: "An R cell's error reads as R's console words it, and stays in its cell and the cells that read it."
---

```ts {#source}
export const value = 1;
export function describe(): string {
  return 'a function';
}
```

```r {#boom}
divide <- function(by) {
  if (by == 0) stop("can't divide by zero")
  cell.source::value / by
}
#' @export
result <- divide(0)
```

```r {#top-level}
stop("at the top")
```

```r {#reads-boom}
#' @export
again <- cell.boom::result
```

```r {#wants-function}
cell.source::describe
```

```r {#wants-unshared}
# Wrapped in braces: this tests the run's note, which the check's r-unshared would otherwise pre-empt.
{
  cell.source::hidden
}
```

```r {#marks-missing}
if (FALSE) {
#' @export
nowhere <- 1
}
```

```r {#greedy}
x <- numeric(6e8)
```

```r {#chatty}
message("hello")
warning("careful")
#' @export
quiet <- "still runs"
```

```r {#typo}
total <- (1 +
```
