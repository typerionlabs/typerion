---
typerion: 1
title: 'Re-run'
summary: 'A cell that reads a signal runs again when it changes, with the cells below that import it.'
---

```ts {#source}
import {signal} from 'typerion:signal';

export const count = signal(1);
```

```ts {#doubled}
import {count} from 'cell:source';

export const doubled = count.get() * 2;
```

```ts {#quadrupled}
import {doubled} from 'cell:doubled';

export const quadrupled = doubled * 2;
```

```ts {#bump}
import {count} from 'cell:source';

setTimeout(() => count.set(5));
```
