---
typerion: 1
title: 'Tables'
summary: 'A cell shows rows as a table, which the host pages through and a reader picks from.'
---

```ts {#planets}
import {table} from 'typerion:view';

table(
  Array.from({length: 12}, (_, index) => ({
    name: `Planet ${String(index).padStart(2, '0')}`,
    moons: index % 4
  }))
);
```

```ts {#picker}
import {table} from 'typerion:view';

export const picked = table(
  [
    {name: 'Venus', moons: 0},
    {name: 'Earth', moons: 1},
    {name: 'Mars', moons: 2}
  ],
  {select: 'many', key: 'name'}
);
```

```ts {#reader}
import {picked} from 'cell:picker';

export const names = picked
  .get()
  .map(row => row.name)
  .join(', ');
```
