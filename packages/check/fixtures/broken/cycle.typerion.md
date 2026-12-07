---
typerion: 1
---

```ts {#a}
import {b} from 'cell:b';
export const a = b;
```

```ts {#b}
import {a} from 'cell:a';
export const b = a;
```
