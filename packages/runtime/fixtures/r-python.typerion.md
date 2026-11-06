---
typerion: 1
title: 'R and Python'
summary: 'R and Python cells read each other, and each says why a name the other keeps as code is out of reach.'
---

```py {#py-source}
total = 7

def halve(x):
    return x / 2

__all__ = ['total', 'halve']
```

```r {#r-reads}
#' @export
plus <- cell.py_source::total + 1
#' @export
twice <- function(x) x * 2
```

```py {#py-reads}
from cell.r_reads import plus

result = plus * 10

__all__ = ['result']
```

```py {#py-wants-code}
from cell.r_reads import twice
```

```r {#r-wants-code}
cell.py_source::halve
```
