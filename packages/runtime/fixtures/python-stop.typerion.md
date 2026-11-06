---
typerion: 1
title: 'Python stop'
summary: 'A Python cell that never ends can be stopped, and the Python cells that ran before it run again.'
---

```py {#before}
base = 2

__all__ = ['base']
```

```py {#spin}
while True:
    pass
```

```py {#later}
from cell.before import base

later = base * 10

__all__ = ['later']
```

```ts {#reader}
import {later} from 'cell:later';

export const shown = Number(later) + 1;
```
