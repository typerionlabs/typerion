---
typerion: 1
title: 'R packages'
summary: "An R cell's packages install on first use from webR's build of CRAN, each checked against its pin."
---

```r {#greets}
library(glue)
name <- "R"
#' @export
greeting <- glue("Hello from {name}")
```

```r {#unknown}
library(notapackageanywhere)
```

```r {#installs}
install.packages("glue")
```

```r {#mounts}
webr::install("glue")
```

```r {#repos}
#' @export
repos <- getOption("webr_pkg_repos")
```
