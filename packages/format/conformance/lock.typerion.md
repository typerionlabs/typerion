---
typerion: 1
title: 'Lock'
summary: ''
---

```ts {#fetch}
import axios from 'axios';
export const client = axios.create();
```

```toml {.lock}
[npm]
axios = "1.20.0"

[pypi]
plotly = { version = "7.1.0", sha256 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }
pyyaml = { version = "6.0.2", module = "yaml" }

[cran]
"data.table" = "1.18.6.1"
ggplot2 = "4.0.3"

[resolved.cran]
cli = "3.6.6"
rlang = { version = "1.1.6", sha256 = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }

[nodes]
stars = "2026-11-01"
```
