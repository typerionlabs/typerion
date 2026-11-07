---
typerion: 1
title: 'Typed empty SQL inputs'
summary: 'Declared data and SQL columns remain queryable before they contain rows.'
---

```csv {#empty-data types="value:number day:date"}
value,day
```

```sql {#not-written columns="value:number"}
-- The query has not been written yet.
```

```sql {#counted columns="data_rows:number sql_rows:number"}
select
  (select count(*) from cell.empty_data where value > 1) as data_rows,
  (select count(*) from cell.not_written where value > 1) as sql_rows
```
