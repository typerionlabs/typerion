---
typerion: 1
title: 'npm package problems'
summary: ''
---

```ts {#classes}
import {clsx} from 'clsx';
import {nope} from 'no-such-package-typerion-zz';
import {down} from 'registry-down';

export const count: number = clsx('card');
export const both = [nope, down];
```
