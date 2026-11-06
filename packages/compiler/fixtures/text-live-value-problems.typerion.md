---
typerion: 1
title: 'Text live value problems'
summary: 'A live value that names what no cell above shares is a type error in the prose.'
---

```ts {#orbit}
export const period = 365.25;
```

<!-- cell caption -->
The year lasts ${cell.orbit.days} days.

In a formula, $T = ${cell.orbit.period.toUpperCase()}$, and from below, ${cell.later.value}.

```ts {#later}
export const value = 1;
```
