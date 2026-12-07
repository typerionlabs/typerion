---
typerion: 1
---

```ts {#a}
import {x} from 'zzz-no-such-package';
export const a = x;
```

```toml {.lock}
[npm]
zzz-no-such-package = "1.0.0"
```
