---
typerion: 1
title: 'Python packages'
summary: "Four kinds of Python package a cell can import, from Pyodide's build, PyPI, or nowhere."
---

<!-- cell intro -->

A Python cell imports a package by name, and the host finds it the first time the cell runs. Each
cell below is one kind of package: one from Pyodide's own build, one pure-Python wheel from PyPI, one
imported by a name its project doesn't share, and one that can't run in a browser. Each reads the same
two weeks of Seattle's days.

```csv {#days key=day set=kind read=""}
day,high,rain,kind
2025-01-01,7.2,1.4,wet
2025-01-02,7.1,2.4,wet
2025-01-03,7.5,12.1,wet
2025-01-04,8.2,7.9,wet
2025-01-05,9.8,1.4,wet
2025-01-06,8.5,0.0,cloudy
2025-01-07,6.4,0.1,wet
2025-01-08,9.5,2.1,wet
2025-01-09,8.6,0.0,cloudy
2025-01-10,10.0,7.2,wet
2025-01-11,7.9,0.0,cloudy
2025-01-12,7.2,0.3,wet
2025-01-13,4.8,0.0,cloudy
2025-01-14,6.4,0.0,cloudy
```

```python {#months read="code output"}
import pandas as pd
from cell.days import rows

# pandas comes from Pyodide's own build, compiled for the browser, with numpy under it.
days = pd.DataFrame(rows)
days['month'] = pd.to_datetime(days['day']).dt.month_name()
totals = days.groupby('month', sort=False)['rain'].sum().nlargest(3).round(1)
wettest = {month: float(rain) for month, rain in totals.items()}

__all__ = ['wettest']
```

```python {#spell read="code output"}
from datetime import timedelta

import humanize
from cell.days import rows

# Pyodide has no humanize, so it installs from PyPI, as any package with a pure-Python wheel does.
streak = longest = 0
for row in rows:
    streak = streak + 1 if row['rain'] == 0 else 0
    longest = max(longest, streak)
dry_spell = humanize.naturaldelta(timedelta(days=longest))

__all__ = ['dry_spell']
```

```python {#summary read="code output"}
import yaml
from cell.months import wettest
from cell.spell import dry_spell

# PyYAML's module is yaml. Pyodide's build knows which project holds each module it has.
print(yaml.safe_dump({'wettest months': wettest, 'longest dry spell': dry_spell}, sort_keys=False))
```

<!-- cell torch -->

## A package that can't load

PyTorch is compiled code, and neither Pyodide's build nor PyPI has a pure-Python wheel of it, so it
can't run in a browser. The editor marks the import while you type, before anything runs:

```python
import torch
```

> `torch` 2.15.0 has no pure-Python wheel on PyPI, so it cannot run in the browser.

<!-- cell rules -->

## What the host does for every package

It looks for a package in Pyodide's build first, then for a pure-Python wheel on PyPI. A package from
Pyodide's build comes at the version Typerion's Python ships with. A package from PyPI is pinned in the
notebook's lock on its first import, so the notebook runs the same code tomorrow, and its types come
from the wheel's own sources. An import that can't run says why at the import line.

Not yet: a PyPI package imported by a name its project doesn't share, as only Pyodide's build maps
those, and pins for a wheel's own dependencies, which install at their newest version.

```toml {.lock}
[pypi]
humanize = { version = "4.16.0", sha256 = "353eb2f34c09d098b2880eee8bef21832eae6d174f48c5762fff7e5fcb74d01d" }
```
