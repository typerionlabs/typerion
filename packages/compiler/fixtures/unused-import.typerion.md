---
typerion: 1
title: 'Unused import'
summary: 'An import nothing reads is unused, and no other declaration nothing reads is a problem.'
---

```csv {#planets key=name}
name,moons
Mercury,0
Saturn,146
```

```ts {#circle}
export const radius = 2;
export const unit = 'm';
```

```ts {#area}
import {radius, unit} from 'cell:circle';
import {rows} from 'cell:planets';
import {speedOfLight} from 'typerion:physics/constants';

const spare = 1;
function helper(): void {}

export const area: number = Math.PI * radius ** 2;
export const count = rows.length;
```
