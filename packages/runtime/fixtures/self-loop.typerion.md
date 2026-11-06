---
typerion: 1
title: 'Self loop'
summary: 'A cell that reads and sets one signal stops, and names the signal.'
---

```ts {#counter}
import {signal} from 'typerion:signal';

export const count = signal(0);
```

```ts {#loop}
import {count} from 'cell:counter';

count.set(count.get() + 1);
```
