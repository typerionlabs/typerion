---
typerion: 1
title: 'Unimportable names'
summary: ''
---

```python {#table}
rows = [1, 2]
default = 3
__all__ = ['default', 'rows']
```

```r {#fit shares="my.data:number"}
#' @export
my.data <- 1
```

```ts {#summary}
import {rows} from 'cell:table';

export const first = rows;
```
