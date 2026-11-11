---
typerion: 1
title: 'Clean'
---

The planet's orbit, in days.

```ts {#orbit}
export const days = 365.25;
console.log('orbit ready');
```

```ts {#label}
import {days} from 'cell:orbit';

export const label = `${days} days`;
```
