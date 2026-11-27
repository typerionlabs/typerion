---
typerion: 1
title: 'React implied packages'
summary: ''
---

```ts {#counter}
import {signal} from 'typerion:signal';
import {mount, useSignal} from 'typerion:react';

const count = signal(1);
function Counter() {
  return <div>{useSignal(count).toFixed(0)}</div>;
}
mount(<Counter />);
```

```html {for=counter}
<div data-view></div>
```
