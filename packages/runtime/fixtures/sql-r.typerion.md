---
typerion: 1
title: 'R and SQL'
summary: 'SQL reads an R data frame and shares typed dates, numbers and booleans with R.'
---

```r {#source}
#' @export
missions <- data.frame(name = c('a', 'b'), value = c(1, 2), day = as.Date(c('2024-01-01', '2024-02-01')), ok = c(TRUE, FALSE))
```

```sql {#chosen columns="name:text value:number day:date ok:boolean"}
select * from cell.source.missions where value > 1
```

```r {#reader}
#' @export
name <- cell.chosen::rows$name[1]
#' @export
value <- cell.chosen::rows$value[1]
#' @export
year <- format(cell.chosen::rows$day[1], '%Y', tz = 'UTC')
#' @export
ok <- cell.chosen::rows$ok[1]
```
