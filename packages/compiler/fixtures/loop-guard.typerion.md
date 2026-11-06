---
typerion: 1
title: 'Loop guard'
summary: 'Every loop body checks in, so a loop that never ends stops instead of freezing the page.'
---

```ts {#count}
let total = 0;
for (let step = 0; step < 10; step += 1) {
  while (total < step) total += 1;
}
export const counted = total;
```
