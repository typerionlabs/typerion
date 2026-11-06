---
typerion: 1
title: 'Import from below'
summary: 'A cell runs after the cells it reads, so it can read only the cells above it.'
---

```ts {#area}
import {radius} from 'cell:circle';
import type {Unit} from 'cell:circle';
import {area as itself} from 'cell:area';

export const area: number = Math.PI * radius ** 2;
export const unit: Unit = 'm';
export const same = itself;
```

```ts {#circle}
export type Unit = 'm';
export const radius = 2;
```
