---
typerion: 1
title: 'Cross-cell import'
summary: ''
---

```ts {#circle}
export const radius = 2;
```

```ts {#area}
import {radius} from 'cell:circle';

export const area = Math.PI * radius ** 2;
```
