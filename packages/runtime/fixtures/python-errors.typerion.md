---
typerion: 1
title: 'Python errors'
summary: "A Python cell's error reads as its own, and stays in its cell and the cells that read it."
---

```ts {#source}
export const value = 1;
export function describe(): string {
  return 'a function';
}
```

```py {#boom}
from cell.source import value

def divide(by):
    return value / by

result = divide(0)

__all__ = ['result']
```

```py {#helpers}
def divide(top, bottom):
    return top / bottom

__all__ = ['divide']
```

```py {#uses-helper}
from cell.helpers import divide

result = divide(1, 0)
```

```py {#all-string}
a = 1

__all__ = 'a'
```

```py {#reads-boom}
from cell.boom import result

__all__ = ['result']
```

```py {#wants-function}
from cell.source import describe
```

```py {#wants-unshared}
from cell.source import hidden
```

```py {#lists-missing}
__all__ = ['nowhere']
```

```py {#still-runs}
message = 'still runs'

__all__ = ['message']
```

```py {#typo}
total = (1,
```
