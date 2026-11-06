---
typerion: 1
title: 'Text live value statements'
summary: 'A live value is one expression, so it cannot end itself to import a module.'
---

```ts {#orbit}
export const period = 365.25;
```

<!-- cell above -->
The year lasts ${0); import {period} from 'cell:orbit'; (period} days.

<!-- cell below -->
The radius is ${0); import {radius} from 'cell:circle'; (radius} metres.

```ts {#circle}
export const radius = 2;
```
