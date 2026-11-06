---
typerion: 1
title: 'R'
summary: 'An R cell reads a TypeScript signal, shares its own values, and runs again when the signal changes.'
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

```r {#scaled-up}
#' @export
doubled <- cell.source::count * 2
#' @export
label <- paste(doubled, cell.source::unit)
#' @export
missing <- is.na(cell.source::tags[2])
cat("scaled ", doubled, "\n", sep = "")
```

```ts {#reader}
import {doubled, label} from 'cell:scaled-up';

export const message = `${String(label)} from ${String(doubled)}`;
```

```ts {#bump}
import {count} from 'cell:source';

setTimeout(() => count.set(5));
```
