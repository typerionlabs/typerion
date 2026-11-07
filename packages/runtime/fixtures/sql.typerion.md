---
typerion: 1
title: 'SQL values'
summary: 'A slider filters data through SQL, then TypeScript and Python read its rows.'
---

```csv {#missions}
mission,year,launched
Mariner,1962,1962-08-27
Juno,2011,2011-08-05
Perseverance,2020,2020-07-30
```

```ts {#controls}
import {slider} from 'typerion:input';
export const since = slider({label: 'Since', min: 1960, max: 2020, step: 1, value: 2000});
```

```sql {#chosen columns="mission:text year:number launched:date"}
select * from cell.missions where year >= $cell.controls.since order by year
```

```ts {#reader}
import {rows} from 'cell:chosen';
export const names = rows.map(row => row.mission).join(', ');
export const firstYear = rows[0]?.launched.getUTCFullYear();
```

```py {#python-reader}
from cell.chosen import rows
names = ', '.join(row['mission'] for row in rows)
first_year = rows[0]['launched'].year if rows else None
__all__ = ['names', 'first_year']
```
