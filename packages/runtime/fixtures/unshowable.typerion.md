---
typerion: 1
title: 'Unshowable'
summary: "A cell whose result the host couldn't read fails, in words, rather than seeming never to finish."
---

```ts {#knob}
import {slider} from 'typerion:input';

export const level = slider({min: 0, max: 10, value: 5});
level.set(Number.NaN);
```

```ts {#pick}
import {choice} from 'typerion:input';

export const mode = choice({options: ['a', 'b'], value: 'a'});
mode.set('z' as 'a');
```
