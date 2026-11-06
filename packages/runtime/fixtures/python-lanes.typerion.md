---
typerion: 1
title: 'Python lanes'
summary: 'A slow Python cell holds up only the cells that read it, and running out of memory says what to do.'
---

```py {#slow}
import time

end = time.time() + 2
while time.time() < end:
    pass
is_done = True

__all__ = ['is_done']
```

```ts {#fast}
export const isFast = true;
```

```ts {#after-slow}
import {is_done} from 'cell:slow';

export const isAfter = is_done === true;
```

```py {#greedy}
hoard = [None] * 2**30
```
