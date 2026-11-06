---
typerion: 1
title: 'Code in prose'
summary: ''
---

<!-- cell intro -->

Run this in a terminal:

```bash
bun run check
```

A fence inside a list stays prose, name or not:

- Step one:

  ```ts {#nested}
  const nested = 1;
  ```

```ts {#real}
export const real = 1;
```
