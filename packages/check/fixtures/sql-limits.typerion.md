---
typerion: 1
---

```sql {#extension}
-- geometry
select ST_Area(NULL)
```

```sql {#install}
-- extensions
  INSTALL spatial
```

```sql {#parquet}
select *
from 'rows.parquet'
```

```sql {#url}
select *
from read_json('https://example.test/rows.json')
```

```ts {#last}
export const wrong: string = 1;
```
