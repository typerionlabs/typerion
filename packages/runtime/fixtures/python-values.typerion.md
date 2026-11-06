---
typerion: 1
title: 'Python values'
summary: 'Values keep their meaning as they cross between TypeScript and Python, and Python code stays in Python.'
---

```ts {#given}
export const when = new Date('2026-11-06T12:00:00Z');
export const big = 2n ** 64n;
export const raw = new Uint8Array([1, 2, 255]);
export const nested = {list: [1, {empty: null}]};
export const nan = Number.NaN;
export const inf = Number.POSITIVE_INFINITY;
export const invalid = new Date(Number.NaN);
export const far = new Date(8.64e15);
export const loop: unknown[] = [];
loop.push(loop);
```

```py {#seen}
import datetime
import math

from cell.given import when, big, raw, nested, nan, inf, invalid, far, loop

kinds = [
    type(when).__name__,
    when.isoformat(),
    type(big).__name__,
    big == 2**64,
    type(raw).__name__,
    list(raw),
    nested['list'][1]['empty'] is None,
    math.isnan(nan),
    inf == math.inf,
    invalid is None,
    far is None,
    loop[0] is loop,
]
day = datetime.date(2026, 11, 6)
bigger = big + 1
unknown = None
point = (1.5, 'x')
aware = datetime.datetime(2026, 11, 6, 14, 0, tzinfo=datetime.timezone(datetime.timedelta(hours=2)))
not_a_time = [type('NaT', (datetime.datetime,), {'timestamp': lambda self: math.nan + int('x')})(2000, 1, 1)]
ring = []
ring.append(ring)
lows = [math.nan, -math.inf]

def triple(number):
    return number * 3

__all__ = ['kinds', 'day', 'bigger', 'unknown', 'point', 'aware', 'not_a_time', 'ring', 'lows', 'triple']
```

```py {#uses-code}
from cell.seen import triple

tripled = triple(3)

__all__ = ['tripled']
```

```ts {#back}
import {bigger, day, point, unknown} from 'cell:seen';

export const dayText = day instanceof Date ? day.toISOString() : 'not a date';
export const biggerText = typeof bigger === 'bigint' ? bigger.toString() : 'not a bigint';
export const isNull = unknown === null;
export const pointText = JSON.stringify(point);
```
