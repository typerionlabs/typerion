---
typerion: 1
title: 'Text live values'
summary: 'A text cell shows the values of the cells above it.'
---

```ts {#orbit}
export const period = 365.25;
export const planet = 'Earth';
```

<!-- cell caption -->
The year on ${cell.orbit.planet} lasts ${cell.orbit.period.toFixed(1)} days, so $T = ${cell.orbit.period}$.
Code such as `${cell.orbit.missing}` stays code.

<!-- cell plain -->
Prose with no live value runs nothing.
