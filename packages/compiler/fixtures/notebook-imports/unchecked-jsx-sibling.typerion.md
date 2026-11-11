---
typerion: 1
---

```ts {#helper}
export const value = 42;
```

```ts {#result}
// @ts-nocheck
/** @jsxRuntime classic */
import {value} from 'cell:helper';
export const answer = value;
export const box = <div>{value}</div>;
```
