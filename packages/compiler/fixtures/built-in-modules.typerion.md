---
typerion: 1
title: 'Built-in modules'
summary: ''
---

```ts {#controls}
import {slider} from 'typerion:input';
import {computed} from 'typerion:signal';
import {caption} from 'typerion:view';

export const radius = slider({min: 1, max: 10, value: 2});
export const area = computed(() => Math.PI * radius.get() ** 2);
caption(area);
```

```html {for=controls}
<div data-view></div>
```
