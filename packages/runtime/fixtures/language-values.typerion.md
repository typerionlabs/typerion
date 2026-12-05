---
typerion: 1
title: 'Language value exchanges'
summary: 'Every ordered language pair preserves shared data and computes with its native values.'
---

```ts {#ts-origin}
export const rows = [
  {rowname: 'Vega', amount: 17, ok: true, missing: null, trace: [1, 3]},
  {rowname: 'π', amount: 4, ok: false, missing: 'kept', trace: [2, 4]}
];
```

```py {#py-origin}
import pandas as pd
rows = pd.DataFrame([
    {'amount': 17, 'ok': True, 'missing': None, 'trace': [1, 3]},
    {'amount': 4, 'ok': False, 'missing': 'kept', 'trace': [2, 4]},
], index=pd.Index(['Vega', 'π'], name='rowname'))
__all__ = ['rows']
```

```r {#r-origin}
#' @export
rows <- data.frame(amount = c(17, 4), ok = c(TRUE, FALSE), missing = c(NA_character_, 'kept'), row.names = c('Vega', 'π'))
rows$trace <- I(matrix(1:4, nrow = 2))
```

```sql {#sql-origin}
select 'Vega' as rowname, 17::double as amount, true as ok, NULL::varchar as missing, [1::double, 3::double] as trace
union all
select 'π', 4::double, false, 'kept', [2::double, 4::double]
order by amount desc
```

```py {#ts-py}
from cell.ts_origin import rows as input_rows
rows = [dict(rowname=row['rowname'], amount=row['amount'] * 2, ok=not row['ok'], missing=row['missing'] is None, trace=row['trace']) for row in input_rows]
__all__ = ['rows']
```

```r {#ts-r}
input_rows <- cell.ts_origin::rows
#' @export
rows <- data.frame(rowname = input_rows$rowname, amount = input_rows$amount * 2, ok = !input_rows$ok, missing = is.na(input_rows$missing), trace = I(input_rows$trace))
```

```sql {#ts-sql}
select rowname, amount * 2 as amount, not ok as ok, missing is null as missing, trace
from cell.ts_origin.rows
order by amount desc
```

```ts {#py-ts}
import {rows as input} from 'cell:py-origin';
if (!Array.isArray(input)) {
  throw new Error('Expected shared rows.');
}
export const rows = input.map(row => ({
  rowname: row.rowname,
  amount: row.amount * 2,
  ok: !row.ok,
  missing: row.missing === null,
  trace: row.trace
}));
```

```r {#py-r}
input_rows <- cell.py_origin::rows
#' @export
rows <- data.frame(rowname = input_rows$rowname, amount = input_rows$amount * 2, ok = !input_rows$ok, missing = is.na(input_rows$missing), trace = I(input_rows$trace))
```

```sql {#py-sql}
select rowname, amount * 2 as amount, not ok as ok, missing is null as missing, trace
from cell.py_origin.rows
order by amount desc
```

```ts {#r-ts}
import {rows as input} from 'cell:r-origin';
if (!Array.isArray(input)) {
  throw new Error('Expected shared rows.');
}
export const rows = input.map(row => ({
  rowname: row.rowname,
  amount: row.amount * 2,
  ok: !row.ok,
  missing: row.missing === null,
  trace: row.trace
}));
```

```py {#r-py}
from cell.r_origin import rows as input_rows
rows = [dict(rowname=row['rowname'], amount=row['amount'] * 2, ok=not row['ok'], missing=row['missing'] is None, trace=row['trace']) for row in input_rows]
__all__ = ['rows']
```

```sql {#r-sql}
select rowname, amount * 2 as amount, not ok as ok, missing is null as missing, trace
from cell.r_origin.rows
order by amount desc
```

```ts {#sql-ts}
import {rows as input} from 'cell:sql-origin';
if (!Array.isArray(input)) {
  throw new Error('Expected shared rows.');
}
export const rows = input.map(row => ({
  rowname: row.rowname,
  amount: row.amount * 2,
  ok: !row.ok,
  missing: row.missing === null,
  trace: row.trace
}));
```

```py {#sql-py}
from cell.sql_origin import rows as input_rows
rows = [dict(rowname=row['rowname'], amount=row['amount'] * 2, ok=not row['ok'], missing=row['missing'] is None, trace=row['trace']) for row in input_rows]
__all__ = ['rows']
```

```r {#sql-r}
input_rows <- cell.sql_origin::rows
#' @export
rows <- data.frame(rowname = input_rows$rowname, amount = input_rows$amount * 2, ok = !input_rows$ok, missing = is.na(input_rows$missing), trace = I(input_rows$trace))
```

```ts {#verify-ts-py}
import {rows} from 'cell:ts-py';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-ts-r}
import {rows} from 'cell:ts-r';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-ts-sql}
import {rows} from 'cell:ts-sql';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-py-ts}
import {rows} from 'cell:py-ts';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-py-r}
import {rows} from 'cell:py-r';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-py-sql}
import {rows} from 'cell:py-sql';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-r-ts}
import {rows} from 'cell:r-ts';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-r-py}
import {rows} from 'cell:r-py';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-r-sql}
import {rows} from 'cell:r-sql';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-sql-ts}
import {rows} from 'cell:sql-ts';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-sql-py}
import {rows} from 'cell:sql-py';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```

```ts {#verify-sql-r}
import {rows} from 'cell:sql-r';
if (!Array.isArray(rows)) {
  throw new Error('Expected computed rows.');
}
export const values = JSON.stringify(
  rows.map(row => [row.rowname, row.amount, row.ok, row.missing, row.trace])
);
```
