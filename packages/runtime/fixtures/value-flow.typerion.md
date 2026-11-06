---
typerion: 1
title: 'Value flow'
summary: 'A value one cell exports reaches the cell that imports it.'
---

```ts {#circle}
export const radius = 2;
export const unit = 'm';
```

```ts {#area}
import {radius, unit} from 'cell:circle';

export const area = radius * radius * 3;
export const label = `${area} ${unit}²`;
```
