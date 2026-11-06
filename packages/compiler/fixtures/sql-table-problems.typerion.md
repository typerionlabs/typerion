---
typerion: 1
title: 'SQL table problems'
summary: 'What a query names under cell, in SQL words, before it runs.'
---

```csv {#missions}
target,launched
Mars,1965-07-14
```

```ts {#catalogue}
export const planets = [{name: 'Mars'}];
export const cutoff = 3;
```

```sql {#counts}
select *
from cell.missions.rows
join cell.catalogue on true
join cell.catalogue.planet on true
join cell.mision on true
join cell.later on true
where 1 = $cell.catalogue.cutof and 2 = $cell.missions and 3 = $cell.catalogue
```

```sql {#later}
select 1
```
