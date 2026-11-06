---
typerion: 1
title: 'R stop'
summary: 'An R cell that never ends can be stopped, and the R cells that ran before it run again.'
---

```r {#before}
#' @export
base <- 2
```

```r {#spin}
repeat {}
```

```r {#later}
#' @export
later <- cell.before::base * 10
```

```ts {#reader}
import {later} from 'cell:later';

export const shown = Number(later) + 1;
```
