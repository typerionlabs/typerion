---
typerion: 1
title: 'Missing export'
summary: ''
---

```ts {#circle}
const radius = 2;
```

```ts {#area}
import {radius} from 'cell:circle';

export const area = Math.PI * radius ** 2;
```
