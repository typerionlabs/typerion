---
typerion: 1
title: 'React pinned packages'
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

```toml {.lock}
[npm]
react = "19.2.0"
react-dom = "19.2.0"
```
