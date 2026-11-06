---
typerion: 1
title: 'Error'
summary: 'An error stays in its cell and the cells that read it.'
---

```ts {#broken}
export const value = Number('1');
throw new Error('broken on purpose');
```

```ts {#reader}
import {value} from 'cell:broken';

export const doubled = value * 2;
```

```ts {#independent}
export const message = 'still runs';
```
