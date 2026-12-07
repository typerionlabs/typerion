---
typerion: 1
title: 'Worker import order'
summary: 'A Python, R or Lua cell runs after the cells it reads, so it can read only the cells above it.'
---

```lua {#trace}
local angle = require("cell.paint").angle
local same = require("cell.trace")
return {doubled = angle * 2, same = same}
```

```ts {#paint}
import {doubled} from 'cell:trace';

export const angle = 30;
export const label = String(doubled);
```

```python {#fit}
from cell.data import rows
from cell.fit import slope

slope = len(rows)
__all__ = ['slope']
```

```r {#summary}
#' @export
total <- cell.data::rows + cell.summary::total
```

```python {#data}
rows = [1, 2, 3]
__all__ = ['rows']
```
