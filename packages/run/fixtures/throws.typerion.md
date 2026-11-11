---
typerion: 1
title: 'Throws'
---

```ts {#broken}
export const value: number = JSON.parse('{');
```

```ts {#after}
import {value} from 'cell:broken';

export const doubled = value * 2;
```
