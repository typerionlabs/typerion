---
typerion: 1
title: 'npm packages'
summary: ''
---

```ts {#classes}
import {clsx} from 'clsx';
import noop from 'noop3';

export const classes: string = clsx('card', {active: true});
export const run = noop;
```

```ts {#box}
export const box = <div className="card">Hi</div>;
```
