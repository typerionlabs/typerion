---
typerion: 1
title: 'npm packages'
summary: 'Cells import npm packages, pinned by the lock, from esm.sh.'
---

```ts {#classes}
import {clsx} from 'clsx';

export const classes = clsx('card', {active: true, hidden: false});
```

```ts {#greeting}
import {classes} from 'cell:classes';

export const greeting = `${classes} ready`;
```

```ts {#badge}
export const badge = <b className="badge">Hi</b>;
```

```toml {.lock}
[npm]
clsx = "2.1.1"
react = "19.2.0"
```
