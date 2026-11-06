---
typerion: 1
title: 'Type error'
---

```ts {#count}
export const count: number = 'three';
```

```ts {#total}
import {count} from 'cell:count';
import {missing} from 'cell:nowhere';

export const total: string = count;
```
