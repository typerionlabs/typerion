---
typerion: 1
title: 'SQL result types'
summary: 'A SQL cell reads a data cell and a value, and its rows are typed by its last run.'
---

```csv {#missions}
target,launched
Mars,1965-07-14
Venus,1962-12-14
```

```ts {#controls}
export const since = new Date('1960-01-01');
```

```sql {#launches columns="target:text missions:number first%20launch:date?"}
-- Missions per target, from cell.ignored in this comment.
select target, count(*) as missions, min(launched) as "first launch"
from cell.missions
where launched > $cell.controls.since
group by target
```

```ts {#busiest}
import {rows} from 'cell:launches';

export const busiest: string | undefined = rows.toSorted((left, right) => right.missions - left.missions)[0]?.target;
export const first: Date | null | undefined = rows[0]?.['first launch'];
```
