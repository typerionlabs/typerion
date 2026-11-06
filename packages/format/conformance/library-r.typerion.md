---
typerion: 1
title: 'R packages'
summary: "Three kinds of R package a cell can load from webR's build of CRAN, from small to missing."
preview: 'kinds'
---

<!-- cell intro -->

An R cell loads a package with `library()`, and the host installs it from webR's build of CRAN the
first time a cell uses it. Each cell below is one kind of package: a small one, a heavy one, and one
webR can't provide. Each reads the same two weeks of Seattle's days.

```csv {#days key=day set=kind read=""}
day,high,rain,kind
2025-01-01,7.2,1.4,wet
2025-01-02,7.1,2.4,wet
2025-01-03,7.5,12.1,wet
2025-01-04,8.2,7.9,wet
2025-01-05,9.8,1.4,wet
2025-01-06,8.5,0.0,cloudy
2025-01-07,6.4,0.1,wet
2025-01-08,9.5,2.1,wet
2025-01-09,8.6,0.0,cloudy
2025-01-10,10.0,7.2,wet
2025-01-11,7.9,0.0,cloudy
2025-01-12,7.2,0.3,wet
2025-01-13,4.8,0.0,cloudy
2025-01-14,6.4,0.0,cloudy
```

```r {#weekdays shares="" read="code output"}
library(lubridate)

# A small package, which installs in a moment the first time a cell loads it.
days <- cell.days::rows
weekday <- wday(ymd(days$day), label = TRUE, week_start = 1)
round(tapply(days$rain, weekday, mean), 1)
```

```r {#kinds shares="" read="code output"}
library(dplyr)

# A heavy package: dplyr and what it needs are about 7 MB, which a reader downloads the first time
# they run this cell, and never again.
cell.days::rows |>
  group_by(kind) |>
  summarise(days = n(), average_high = round(mean(high), 1)) |>
  arrange(desc(days))
```

```r {#columns shares="" read="code output"}
library(arrow)

# arrow wraps Apache Arrow's C++ library, which webR's build of CRAN doesn't have, so it can't run in
# a browser. The cell says so when it runs.
arrow_table(cell.days::rows)
```

<!-- cell rules -->

## What the host does for every package

It installs a package and what it needs from webR's build of CRAN, which holds most of CRAN, built for
the browser. The editor pins each package's version in the notebook's lock after its first run, so a
notebook runs the same code tomorrow, and it tells the author when a cell's packages are heavy. webR's
build keeps only each package's newest version, so a pin it no longer has stops the cell and says which.
Base R needs nothing: a model, a test or a chart from R's own functions installs nothing at all.

```toml {.lock}
[cran]
dplyr = { version = "1.2.1", sha256 = "58c606c81e4539318c705f6d40a640b4cc9121e60aac3e3632d0029cf6841d08" }
lubridate = { version = "1.9.5", sha256 = "cc501cff3f730dc8defdd866bb04384bfa43c909a23731320fb5146551a3d558" }

[resolved.cran]
cli = { version = "3.6.6", sha256 = "efa9c2b12c2da09cccb0a27d2e7a079ebd4c38fc1d03560d599f7634eb7f9932" }
generics = { version = "0.1.4", sha256 = "a9c7ca26beaef02a95fb0c971a9a1a5b8e09db3d99baf17796537d2bf9a396bc" }
glue = { version = "1.8.1", sha256 = "3b025aa5fd067ad9b87fecd219e561d4537d488b33581af8beabe2b06024d44d" }
lifecycle = { version = "1.0.5", sha256 = "c2f8c5905f58b4526c3b68c6163f891b9a12f81d7e50347ad49a70b1f6592527" }
magrittr = { version = "2.0.5", sha256 = "ff7c81a6839f611a9a7d16b2e03ba6e99859992128012f8e9d3d7a8ef1ad5588" }
pillar = { version = "1.11.1", sha256 = "40c9fcfbfd39a0aa3e7ea784b73abcd7a0a1d4677628bb394ab0c56a0aad9be6" }
pkgconfig = { version = "2.0.3", sha256 = "fc97bdb16f209e9e79fc8e64234a1bb1263035f5f244ea8b748885b28e3c5d97" }
R6 = { version = "2.6.1", sha256 = "134d30277b1c64afe9ae31a4a52857822bc21d32db46479eb3ea2f3a7397c8d6" }
rlang = { version = "1.3.0", sha256 = "c5562dc07b5d3c62fb85ee856a670b83105ba7793c778a30c1d9512d914e208a" }
tibble = { version = "3.3.1", sha256 = "b7f65a179045923b66d9e749aac9c9183b32eef1c4b1a7242eb889f07b948578" }
tidyselect = { version = "1.2.1", sha256 = "df3668720dcce42a097cdef7e92d344dfd069a913647cbc1c0fa19ed0704285b" }
timechange = { version = "0.4.0", sha256 = "22bdfaf86e120df672607bbf1db5f481a21d8dae26f1ac6a8817b08c51ec136c" }
utf8 = { version = "1.2.6", sha256 = "51702a5960a8e85bca8a9064c37ec2f006f9f2655b1e8f35b7c6ef18362340c3" }
vctrs = { version = "0.7.3", sha256 = "42cc19d325e7de2160490273d97099049f261e8b6c3e6736391d96e43923798d" }
withr = { version = "3.0.3", sha256 = "65530833ac1e34d41a8e991aab69713aae1a24500af11257b637256af7cc2195" }
```
