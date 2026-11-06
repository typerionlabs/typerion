---
typerion: 1
title: 'Python printing'
summary: "A line a cell's background task prints goes to that cell's log, never the next cell's."
---

```py {#background}
import asyncio


async def report():
    await asyncio.sleep(0.2)
    print('from background')


task = asyncio.ensure_future(report())
```

```py {#next}
import asyncio

await asyncio.sleep(0.6)
print('from next')
```
