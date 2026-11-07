---
typerion: 1
title: 'Independent SQL inputs'
summary: 'SQL and TypeScript track only their own control reads while SQL runs in its Worker.'
---

```ts {#controls}
import {slider} from 'typerion:input';
export const count = slider({label: 'Count', min: 0, max: 10, step: 1, value: 1});
export const other = slider({label: 'Other', min: 0, max: 10, step: 1, value: 1});
```

```sql {#chosen columns="value:number"}
select $cell.controls.count as value
```

```ts {#independent}
import {other} from 'cell:controls';
import {effect} from 'typerion:signal';
await new Promise<void>(resolve => {
  effect(() => {
    if (other.get() >= 2) {
      resolve();
    }
  });
});
export const doubled = other.get() * 2;
```
