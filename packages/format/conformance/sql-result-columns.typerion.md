---
typerion: 1
title: 'SQL'
summary: ''
---

```csv {#missions}
mission,target,launched
Juno,Jupiter,2011-08-05
```

```sql {#by-target columns="target:text missions:number first:date" read="code output"}
select target, count(*) as missions, min(launched) as first
from cell.missions
group by target
```

```sql {#odd-names columns="first%20launch:date note:other? ok:boolean?"}
select min(launched) as "first launch", null as note, true as ok
from cell.missions
```

```sql {#nothing columns=""}
select 1 where false
```

```sql {#not-run-yet}
select 1 as one
```
