---
typerion: 1
title: 'Python'
summary: 'A Python cell reads a TypeScript signal, shares its own values, and runs again when the signal changes.'
---

```ts {#source}
import {signal} from 'typerion:signal';

export const count = signal(2);
export const unit = 'm';
export const tags = ['a', null];
export function describe(): string {
  return 'a function';
}
```

```py {#scaled-up}
from cell.source import count, unit, tags

doubled = count * 2
label = f'{doubled} {unit}'
missing = tags[1] is None
print('scaled', doubled)

__all__ = ['doubled', 'label', 'missing']
```

```ts {#reader}
import {doubled, label} from 'cell:scaled-up';

export const message = `${String(label)} from ${String(doubled)}`;
```

```ts {#bump}
import {count} from 'cell:source';

setTimeout(() => count.set(5));
```
