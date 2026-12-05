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
assert type(when) is datetime.datetime and when.isoformat() == '2026-11-06T12:00:00+00:00'
assert type(big) is int and big == 2**64
assert type(raw) is bytes and list(raw) == [1, 2, 255]
assert nested['list'][1]['empty'] is None
assert math.isnan(nan) and inf == math.inf
assert invalid is None and far is None and loop[0] is loop
day = datetime.date(2026, 11, 6)
bigger = big + 1
unknown = None
point = (1.5, 'x')
aware = datetime.datetime(2026, 11, 6, 14, 0, tzinfo=datetime.timezone(datetime.timedelta(hours=2)))
ring = []
ring.append(ring)
lows = [math.nan, -math.inf]

def triple(number):
    return number * 3

__all__ = ['kinds', 'day', 'bigger', 'unknown', 'point', 'aware', 'ring', 'lows', 'triple']
```

```py {#uses-code}
from cell.seen import ring, triple

tripled = triple(3)
assert tripled == 9
assert type(ring) is list and ring[0] is ring

__all__ = ['tripled']
```

```ts {#back}
import {aware, bigger, day, lows, point, unknown} from 'cell:seen';

if (!(day instanceof Date) || day.toISOString() !== '2026-11-06T00:00:00.000Z') {
  throw new Error('Wrong day');
}
if (!(aware instanceof Date) || aware.toISOString() !== '2026-11-06T12:00:00.000Z') {
  throw new Error('Wrong instant');
}
if (bigger !== 18446744073709551617n || unknown !== null || JSON.stringify(point) !== '[1.5,"x"]') {
  throw new Error('Wrong Python values');
}
if (!Array.isArray(lows) || lows.length !== 2 || !Number.isNaN(lows[0]) || lows[1] !== -Infinity) {
  throw new Error('Wrong non-finite values');
}
export {day, aware, unknown};
```

```py {#roundtrip}
import datetime
from cell.back import day, aware, unknown

assert type(day) is datetime.date and day == datetime.date(2026, 11, 6)
assert type(aware) is datetime.datetime
assert aware == datetime.datetime(2026, 11, 6, 12, tzinfo=datetime.timezone.utc)
assert unknown is None
__all__ = []
```
