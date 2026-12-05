---
typerion: 1
title: 'Nested table columns'
summary: 'Typed empty and populated tables survive an R to TypeScript to R round trip.'
---

```r {#nested}
empty <- data.frame(day = as.Date(character()), n = numeric())
filled <- data.frame(day = as.Date('2026-11-06'), n = 7)
outer <- data.frame(id = c(1, 2))
outer$payload <- list(empty, filled)
#' @export
rows <- outer
```

```ts {#bridge}
import {rows} from 'cell:nested';
export const returned = rows;
```

```r {#seen}
frame <- cell.bridge::returned
empty <- frame$payload[[1]]
filled <- frame$payload[[2]]
stopifnot(is.data.frame(empty), nrow(empty) == 0,
          identical(names(empty), c('day', 'n')),
          inherits(empty$day, 'Date'), is.numeric(empty$n),
          is.data.frame(filled), nrow(filled) == 1,
          identical(names(filled), c('day', 'n')), filled$n == 7,
          inherits(filled$day, 'Date'),
          format(filled$day, format = '%Y-%m-%d') == '2026-11-06')
#' @export
answer <- 42
```
