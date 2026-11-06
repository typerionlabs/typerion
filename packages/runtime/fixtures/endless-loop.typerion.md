---
typerion: 1
title: 'Endless loop'
summary: 'A loop that never ends is stopped, even after code built at run time tries to turn the guard off.'
---

```ts {#disarm}
const key = Symbol.for('typerion.loopCheck');
new Function('key', 'globalThis[key] = () => {}; delete globalThis[key];')(key);

export const isGuardKept = Object.getOwnPropertyDescriptor(globalThis, key)?.writable === false;
```

```ts {#spin}
let turns = 0;
while (turns >= 0) {
  turns += 1;
}

export const spun = turns;
```

```ts {#after}
export const message = 'runs after the loop';
```
