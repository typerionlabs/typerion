---
typerion: 1
title: 'Constants import'
summary: ''
---

```ts {#light}
import {speedOfLight} from 'typerion:constants/physics';

export const label: string = speedOfLight;
```

```ts {#unknown}
import {g} from 'typerion:physics/unknown';

export const weight = 70 * g;
```

```ts {#gravity}
export {g} from 'typerion:physics/broken';
```

```ts {#tides}
import {moonMass} from 'typerion:physics/offline';

export const pull = moonMass;
```
