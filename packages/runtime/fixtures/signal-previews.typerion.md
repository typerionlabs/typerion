---
typerion: 1
title: 'Signal previews'
summary: "An exported signal's preview follows its value after its cell has run."
---

```ts {#source}
import {signal} from 'typerion:signal';

export const count = signal(1);
export const label = 'fixed';
```

```ts {#bump}
import {count} from 'cell:source';

setTimeout(() => {
  count.set(2);
  count.set(3);
});
```
