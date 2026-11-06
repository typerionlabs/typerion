---
typerion: 1
title: 'Type error'
summary: 'Two type errors in a cell below a text cell.'
---

<!-- cell intro -->
The orbit's period, in days.

```ts {#period}
const days = 365.25;

export const period: string = days;

export const describe: (period: string) => string = (period: number) => `${period} days`;
```
