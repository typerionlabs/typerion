---
typerion: 1
title: 'Nested table columns'
summary: 'Typed empty and populated tables survive an R to TypeScript to R round trip.'
---

```r {#nested}
empty <- data.frame(day = as.Date(character()), moment = as.POSIXct(character(), tz = 'UTC'), n = numeric())
filled <- data.frame(
  day = as.Date(c('2026-11-06', NA)),
  moment = as.POSIXct(c('2026-11-06 12:00:00', NA), tz = 'UTC'),
  n = c(7, NA_real_)
)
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
          identical(names(empty), c('day', 'moment', 'n')),
          identical(class(empty$day), 'Date'), inherits(empty$moment, 'POSIXct'), is.numeric(empty$n),
          is.data.frame(filled), nrow(filled) == 2,
          identical(names(filled), c('day', 'moment', 'n')),
          identical(class(filled$day), 'Date'), inherits(filled$moment, 'POSIXct'), is.numeric(filled$n),
          identical(as.character(filled$day[1]), '2026-11-06'),
          format(filled$moment[1], tz = 'UTC', format = '%Y-%m-%dT%H:%M:%SZ') == '2026-11-06T12:00:00Z',
          filled$n[1] == 7, is.na(filled$day[2]), is.na(filled$moment[2]), is.na(filled$n[2]))
```
