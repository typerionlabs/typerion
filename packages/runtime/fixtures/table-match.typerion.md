---
typerion: 1
title: 'Table match'
summary: 'A reader picks every row a filter keeps from a table far past the cap of row identities.'
---

```ts {#numbers}
import {table} from 'typerion:view';

export const picked = table(
  Array.from({length: 20_000}, (_, index) => ({id: index, parity: index % 2 === 0 ? 'even' : 'odd'})),
  {select: 'many', key: 'id'}
);
```

```ts {#count}
import {picked} from 'cell:numbers';

export const count = picked.get().length;
```

```ts {#single}
import {table} from 'typerion:view';

export const chosen = table([{id: 1}, {id: 2}], {select: 'one', key: 'id'});
```
