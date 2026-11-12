---
typerion: 1
title: 'Stars'
---

```ts {#count}
const response = await fetch('data/stars.csv');
export const lines = (await response.text()).trim().split('\n').length;
```

```py {#first}
with open('data/stars.csv') as f:
    first = f.readline().strip()
```

```ts {#none}
await fetch('data/none.csv');
```

```toml {.lock}
[data]
"data/stars.csv" = "6b8dfd9f303605098883717d8c5f2fb0dc1e9cd8e64b91527cf45d763bd08b61"
```
