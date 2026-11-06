---
typerion: 1
title: 'Python and R exports'
summary: ''
---

```python {#table}
rows = [1, 2]
__all__ = ['rows']
```

```r {#fit shares="count:number"}
#' @export
count <- 3
```

```ts {#summary}
import {rows} from 'cell:table';
import {count} from 'cell:fit';

export const label: string = count;
export const doubled: number = rows;
```
