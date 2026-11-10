---
typerion: 1
title: "Python packages"
summary: "Four kinds of Python package a cell can import, from Pyodide's build, PyPI, or nowhere."
---

<!-- cell intro -->
Python cells use Pyodide's fixed package catalog or explicitly pinned PyPI distributions. The checker
verifies a pure-Python wheel before using its sources for types, and the runtime installs only that
locked environment. These cells show SDK packages, a checked PyPI wheel, a differently named module,
and an explanatory compiled-package example. Each runnable cell reads the same two weeks of days.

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

# The explicit humanize pin admits its checked pure-Python wheel and source types.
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

The PyPI path accepts pure-Python wheels, not third-party compiled wheels. A compiled package needs
a build supplied by the pinned Pyodide SDK. This unnamed import is explanatory prose, not a checked
or executed cell:

```python
import torch
```

> PyPI distribution names are explicit pins, never guesses from import names.

<!-- cell rules -->
## What the host does for every package

SDK packages keep the versions and hashes in Typerion's fixed Python distribution. For an explicit
PyPI pin, the browser resolves direct and transitive dependencies once with native micropip and saves
every version and SHA-256 in the lock. Execution verifies the admitted bytes and never resolves again.

Wheel sources provide types, and checked wheel contents map import names to their real distributions.
No import guesses a project name. A changed direct pin replaces its resolved closure, including its
root witness, so removed dependencies cannot linger.

```toml {.lock}
[pypi]
humanize = {version = "4.16.0", sha256 = "353eb2f34c09d098b2880eee8bef21832eae6d174f48c5762fff7e5fcb74d01d"}

[resolved.pypi]
humanize = {version = "4.16.0", sha256 = "353eb2f34c09d098b2880eee8bef21832eae6d174f48c5762fff7e5fcb74d01d", root = true, closure_sha256 = "f94742ec3ba846bc166c4aed940e5ac7cc5add1d95cc9fb4b0a987b10ae7e485"}
```
