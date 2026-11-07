---
typerion: 1
title: 'SQL schema roundtrips'
summary: 'Known empty and all-null columns survive R, SQL and Python worker codecs.'
---

```csv {#data types="value:number day:date ok:boolean text:text"}
value,day,ok,text
,,,
```

```ts {#controls}
import {slider} from 'typerion:input';
export const token = slider({label: 'Iteration', min: 0, max: 2, step: 1, value: 0});
```

```r {#source}
#' @export
missing <- data.frame(value = NA_real_, day = as.Date(NA_character_), ok = NA, text = NA_character_)
#' @export
empty <- missing[FALSE, ]
```

```sql {#selected columns="value:number day:date ok:boolean text:text"}
select * from cell.source.empty
```

```py {#first}
from cell.selected import rows
assert type(rows) is list
__all__ = ['rows']
```

```py {#held}
from cell.first import rows
def get_rows():
    return rows
__all__ = ['get_rows']
```

```py {#bridge}
from cell.held import get_rows
from cell.controls import token
rows = get_rows()
assert type(rows) is list
assert rows is get_rows()
iteration = token
__all__ = ['rows', 'iteration']
```

```py {#deque-held}
from collections import deque
from cell.first import rows
holder = deque([rows])
assert type(holder) is deque
__all__ = ['holder']
```

```py {#deque-bridge}
from cell.deque_held import holder
from cell.controls import token
rows = holder[0]
assert type(rows) is list
iteration = token
__all__ = ['rows', 'iteration']
```

```sql {#deque-summary}
select count(*) as row_count,
  typeof(max(value)) as number_kind,
  typeof(max(day)) as date_kind,
  typeof(max(ok)) as boolean_kind,
  typeof(max(text)) as text_kind
from cell.deque_bridge.rows
```

```r {#r-bridge}
#' @export
empty <- cell.bridge::rows
#' @export
missing <- cell.source::missing
```

```sql {#summary columns="empty_rows:number missing_rows:number number_kind:text date_kind:text bool_kind:text data_number_kind:text data_date_kind:text"}
select
  (select count(*) from cell.r_bridge.empty) as empty_rows,
  (select count(*) from cell.r_bridge.missing) as missing_rows,
  (select typeof(value) from cell.r_bridge.missing limit 1) as number_kind,
  (select typeof(day) from cell.r_bridge.missing limit 1) as date_kind,
  (select typeof(ok) from cell.r_bridge.missing limit 1) as bool_kind,
  (select typeof(value) from cell.data limit 1) as data_number_kind,
  (select typeof(day) from cell.data limit 1) as data_date_kind
```

```sql {#complex columns="items:other object:other json:other"}
select [1] as items, {'x': 2} as object, json('{"ok":true}') as json
```

```r {#complex-bridge}
#' @export
rows <- cell.complex::rows
#' @export
empty <- rows[FALSE, , drop = FALSE]
#' @export
missing <- structure(list(list(NULL), list(NULL), list(NULL)), names = names(rows), class = "data.frame", row.names = c(NA, -1L))
```

```py {#native-frames}
import pandas as pd
import polars as pl
pandas_missing = pd.DataFrame({
    'value': pd.Series([None], dtype='Float64'),
    'day': pd.Series([None], dtype='datetime64[ns]'),
    'ok': pd.Series([None], dtype='boolean'),
    'text': pd.Series([None], dtype='str'),
})
pandas_empty = pandas_missing.iloc[0:0]
polars_missing = pl.DataFrame(
    {'value': [None], 'day': [None], 'ok': [None], 'text': [None], 'items': [None], 'object': [None]},
    schema={'value': pl.Float64, 'day': pl.Date, 'ok': pl.Boolean, 'text': pl.String,
            'items': pl.List(pl.Int64), 'object': pl.Struct({'x': pl.Int64})},
)
polars_empty = polars_missing.head(0)
__all__ = ['pandas_missing', 'pandas_empty', 'polars_missing', 'polars_empty']
```

```py {#native-bridge}
from cell.native_frames import pandas_missing, pandas_empty, polars_missing, polars_empty
from cell.native_frames import pandas_empty as pandas_original, polars_empty as polars_original
assert pandas_empty is pandas_original
assert polars_empty is polars_original
__all__ = ['pandas_missing', 'pandas_empty', 'polars_missing', 'polars_empty']
```

```sql {#native-summary}
select
  (select count(*) from cell.native_bridge.pandas_empty) as pandas_empty_rows,
  (select count(*) from cell.native_bridge.polars_empty) as polars_empty_rows,
  (select typeof(value) from cell.native_bridge.pandas_missing) as pandas_number,
  (select typeof(day) from cell.native_bridge.pandas_missing) as pandas_date,
  (select typeof(ok) from cell.native_bridge.pandas_missing) as pandas_boolean,
  (select typeof(text) from cell.native_bridge.pandas_missing) as pandas_text,
  (select typeof(value) from cell.native_bridge.polars_missing) as polars_number,
  (select typeof(day) from cell.native_bridge.polars_missing) as polars_date,
  (select typeof(ok) from cell.native_bridge.polars_missing) as polars_boolean,
  (select typeof(text) from cell.native_bridge.polars_missing) as polars_text,
  (select typeof(items) from cell.native_bridge.polars_missing) as polars_list,
  (select typeof(object) from cell.native_bridge.polars_missing) as polars_struct,
  (select count(*) from cell.complex_bridge.empty) as complex_empty_rows,
  (select typeof(items) from cell.complex_bridge.missing) as complex_missing_kind,
  (select json_extract_string(items, '$[0]') from cell.complex_bridge.rows) as list_value,
  (select json_extract_string(object, '$.x') from cell.complex_bridge.rows) as struct_value,
  (select json_extract_string(json, '$.ok') from cell.complex_bridge.rows) as json_value
```

```ts {#public-arrays}
import {rows} from 'cell:complex';
import {rows as rRows} from 'cell:complex-bridge';
import {pandas_empty, polars_empty} from 'cell:native-bridge';
const tables = [rows, rRows, pandas_empty, polars_empty];
if (tables.some(value => !Array.isArray(value) || Object.keys(value).includes('columnTypes'))) {
  throw new Error('Public rows must be arrays without enumerable column metadata.');
}
```
