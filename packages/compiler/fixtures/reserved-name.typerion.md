---
typerion: 1
title: 'Reserved name'
summary: 'A cell cannot use the loop guard names, which could turn the guard off.'
---

```ts {#spin}
function spin(): void {
  const __typerionLoopCheck = (): void => {};
  __typerionLoopCheck();
  while (true) {}
}
export const run = spin;
```
