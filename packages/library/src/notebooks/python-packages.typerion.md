---
typerion: 1
title: "Python packages"
summary: "Four kinds of Python package a cell can import, from Pyodide's build, PyPI, or nowhere."
preview: "months"
---

<!-- cell intro -->
Import Python packages by name, with no install command, and use their results in later cells.
These examples assume you know Python imports and how to import another cell's exports.

The examples read the `days` data cell, which holds a year of Seattle weather. Its `rain` column is
daily rainfall in millimeters. Choose **Edit a copy** to see the data and try changes.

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
2025-01-15,7.2,0.0,cloudy
2025-01-16,6.4,0.1,wet
2025-01-17,6.5,0.3,wet
2025-01-18,6.0,0.0,cloudy
2025-01-19,5.6,0.0,clear
2025-01-20,4.5,0.0,cloudy
2025-01-21,5.6,0.0,cloudy
2025-01-22,4.9,0.0,cloudy
2025-01-23,5.4,0.0,cloudy
2025-01-24,5.9,0.0,cloudy
2025-01-25,5.8,0.0,cloudy
2025-01-26,5.7,0.0,cloudy
2025-01-27,6.3,0.0,clear
2025-01-28,5.8,0.0,cloudy
2025-01-29,6.9,0.0,cloudy
2025-01-30,5.3,1.6,wet
2025-01-31,9.8,19.5,wet
2025-02-01,5.3,1.0,snow
2025-02-02,3.0,5.5,snow
2025-02-03,4.0,1.5,snow
2025-02-04,5.1,0.1,snow
2025-02-05,3.4,4.3,snow
2025-02-06,2.9,11.8,snow
2025-02-07,4.2,0.0,cloudy
2025-02-08,3.7,5.4,snow
2025-02-09,5.4,0.0,cloudy
2025-02-10,4.1,0.2,snow
2025-02-11,1.5,0.0,clear
2025-02-12,4.2,0.0,cloudy
2025-02-13,3.6,0.4,snow
2025-02-14,6.1,0.4,snow
2025-02-15,6.1,2.1,wet
2025-02-16,9.2,6.0,snow
2025-02-17,8.8,7.0,wet
2025-02-18,11.4,0.4,wet
2025-02-19,10.6,7.6,wet
2025-02-20,10.5,0.0,cloudy
2025-02-21,9.7,6.9,wet
2025-02-22,12.1,22.0,wet
2025-02-23,12.6,15.3,wet
2025-02-24,10.3,6.6,wet
2025-02-25,11.4,26.7,wet
2025-02-26,13.5,0.0,cloudy
2025-02-27,16.5,0.0,cloudy
2025-02-28,13.4,0.0,cloudy
2025-03-01,15.8,0.0,cloudy
2025-03-02,10.5,0.1,wet
2025-03-03,11.9,0.4,wet
2025-03-04,9.6,4.2,wet
2025-03-05,10.9,0.0,cloudy
2025-03-06,10.7,0.0,cloudy
2025-03-07,11.1,0.1,wet
2025-03-08,12.4,1.7,wet
2025-03-09,11.8,7.8,wet
2025-03-10,8.9,0.6,wet
2025-03-11,8.7,1.9,wet
2025-03-12,9.6,15.3,wet
2025-03-13,8.6,7.8,wet
2025-03-14,11.6,0.7,wet
2025-03-15,9.3,5.3,wet
2025-03-16,10.7,4.2,wet
2025-03-17,7.9,4.2,wet
2025-03-18,10.0,1.7,snow
2025-03-19,12.0,2.7,wet
2025-03-20,8.7,9.1,wet
2025-03-21,11.3,4.6,wet
2025-03-22,11.3,0.6,wet
2025-03-23,12.3,23.6,wet
2025-03-24,15.3,9.5,wet
2025-03-25,18.2,0.1,wet
2025-03-26,20.7,5.3,wet
2025-03-27,15.9,11.1,wet
2025-03-28,10.9,15.6,wet
2025-03-29,12.7,0.1,wet
2025-03-30,17.6,1.8,wet
2025-03-31,11.1,2.9,wet
2025-04-01,11.6,2.1,wet
2025-04-02,10.9,1.7,wet
2025-04-03,12.7,0.0,cloudy
2025-04-04,15.9,0.0,cloudy
2025-04-05,19.3,0.0,cloudy
2025-04-06,11.8,15.1,wet
2025-04-07,12.8,9.8,wet
2025-04-08,12.2,15.1,wet
2025-04-09,14.2,0.0,cloudy
2025-04-10,18.2,5.1,wet
2025-04-11,11.5,0.0,cloudy
2025-04-12,11.5,1.6,wet
2025-04-13,13.9,0.0,cloudy
2025-04-14,16.0,0.0,cloudy
2025-04-15,15.5,0.0,cloudy
2025-04-16,15.1,0.0,clear
2025-04-17,16.2,0.0,clear
2025-04-18,20.3,0.0,cloudy
2025-04-19,14.4,1.8,wet
2025-04-20,12.7,7.5,wet
2025-04-21,13.5,0.7,wet
2025-04-22,13.7,0.0,cloudy
2025-04-23,16.2,0.0,cloudy
2025-04-24,19.4,0.0,cloudy
2025-04-25,19.3,0.0,cloudy
2025-04-26,17.9,0.0,cloudy
2025-04-27,16.3,0.0,cloudy
2025-04-28,14.9,2.7,wet
2025-04-29,13.6,4.1,wet
2025-04-30,15.4,0.0,cloudy
2025-05-01,21.0,0.0,cloudy
2025-05-02,21.6,0.0,cloudy
2025-05-03,13.9,5.5,wet
2025-05-04,14.9,0.5,wet
2025-05-05,18.2,0.0,clear
2025-05-06,24.3,0.0,cloudy
2025-05-07,17.4,0.0,cloudy
2025-05-08,15.5,0.0,cloudy
2025-05-09,19.5,0.0,cloudy
2025-05-10,17.0,0.2,wet
2025-05-11,16.1,3.3,wet
2025-05-12,17.8,0.8,wet
2025-05-13,18.1,0.0,cloudy
2025-05-14,16.5,0.9,wet
2025-05-15,13.5,2.2,wet
2025-05-16,14.5,2.8,wet
2025-05-17,14.1,11.2,wet
2025-05-18,16.0,1.0,wet
2025-05-19,14.9,8.3,wet
2025-05-20,15.7,0.6,wet
2025-05-21,15.7,3.1,wet
2025-05-22,17.8,0.0,cloudy
2025-05-23,17.7,0.1,wet
2025-05-24,22.0,0.0,cloudy
2025-05-25,21.3,0.0,cloudy
2025-05-26,19.9,0.9,wet
2025-05-27,21.2,0.0,cloudy
2025-05-28,27.8,0.0,clear
2025-05-29,18.9,6.3,wet
2025-05-30,23.6,0.0,cloudy
2025-05-31,15.9,1.3,wet
2025-06-01,17.7,0.0,cloudy
2025-06-02,19.8,0.0,cloudy
2025-06-03,23.1,0.0,cloudy
2025-06-04,21.4,0.1,wet
2025-06-05,23.0,0.0,cloudy
2025-06-06,25.5,0.0,cloudy
2025-06-07,24.7,0.0,cloudy
2025-06-08,29.4,0.0,clear
2025-06-09,28.3,0.0,clear
2025-06-10,26.8,0.0,cloudy
2025-06-11,23.5,0.0,cloudy
2025-06-12,21.5,0.0,cloudy
2025-06-13,18.7,0.0,cloudy
2025-06-14,20.1,0.0,cloudy
2025-06-15,21.2,0.0,cloudy
2025-06-16,24.5,0.0,cloudy
2025-06-17,24.1,0.0,cloudy
2025-06-18,21.0,1.0,wet
2025-06-19,20.0,0.0,cloudy
2025-06-20,17.4,0.2,wet
2025-06-21,16.4,5.9,wet
2025-06-22,20.4,0.0,cloudy
2025-06-23,23.5,0.0,cloudy
2025-06-24,25.1,0.0,cloudy
2025-06-25,21.6,0.2,wet
2025-06-26,19.0,2.7,wet
2025-06-27,19.9,0.2,wet
2025-06-28,22.6,0.0,cloudy
2025-06-29,24.2,0.0,clear
2025-06-30,27.3,0.0,clear
2025-07-01,26.7,0.0,clear
2025-07-02,25.5,0.0,cloudy
2025-07-03,21.9,0.0,cloudy
2025-07-04,24.3,0.0,cloudy
2025-07-05,24.8,0.0,cloudy
2025-07-06,25.0,0.0,cloudy
2025-07-07,27.2,0.0,cloudy
2025-07-08,29.6,0.0,cloudy
2025-07-09,21.9,2.2,wet
2025-07-10,22.2,0.7,wet
2025-07-11,27.4,0.0,cloudy
2025-07-12,26.6,0.0,cloudy
2025-07-13,29.7,0.0,cloudy
2025-07-14,24.6,0.0,cloudy
2025-07-15,29.2,0.0,clear
2025-07-16,33.2,0.0,clear
2025-07-17,28.3,0.0,clear
2025-07-18,24.9,0.0,cloudy
2025-07-19,21.2,0.3,wet
2025-07-20,22.9,0.0,cloudy
2025-07-21,26.4,0.0,cloudy
2025-07-22,26.0,0.0,cloudy
2025-07-23,27.5,0.0,cloudy
2025-07-24,26.0,0.0,cloudy
2025-07-25,22.0,0.5,wet
2025-07-26,23.6,0.0,cloudy
2025-07-27,25.2,0.0,cloudy
2025-07-28,26.6,0.0,clear
2025-07-29,27.6,0.0,clear
2025-07-30,27.4,0.0,cloudy
2025-07-31,27.8,0.0,cloudy
2025-08-01,27.1,0.0,cloudy
2025-08-02,25.7,0.0,cloudy
2025-08-03,23.5,0.0,cloudy
2025-08-04,23.9,0.0,cloudy
2025-08-05,26.1,0.0,cloudy
2025-08-06,21.9,7.8,wet
2025-08-07,20.4,3.4,wet
2025-08-08,22.3,0.0,cloudy
2025-08-09,24.5,0.0,cloudy
2025-08-10,28.3,0.0,clear
2025-08-11,28.6,0.0,clear
2025-08-12,31.6,0.0,clear
2025-08-13,28.7,0.0,cloudy
2025-08-14,25.2,4.9,wet
2025-08-15,20.0,21.7,wet
2025-08-16,22.4,1.5,wet
2025-08-17,22.3,0.0,cloudy
2025-08-18,23.5,0.0,cloudy
2025-08-19,21.9,0.0,cloudy
2025-08-20,21.5,0.0,cloudy
2025-08-21,22.7,0.0,cloudy
2025-08-22,27.2,0.0,clear
2025-08-23,28.6,0.0,cloudy
2025-08-24,30.0,0.0,cloudy
2025-08-25,29.9,0.0,cloudy
2025-08-26,29.3,0.0,cloudy
2025-08-27,26.9,0.0,cloudy
2025-08-28,26.5,0.2,wet
2025-08-29,25.5,0.0,cloudy
2025-08-30,22.8,0.0,cloudy
2025-08-31,22.9,1.4,wet
2025-09-01,22.8,0.0,cloudy
2025-09-02,23.1,0.0,cloudy
2025-09-03,24.0,0.0,cloudy
2025-09-04,24.6,0.0,cloudy
2025-09-05,24.5,0.0,cloudy
2025-09-06,21.6,1.4,wet
2025-09-07,21.9,0.0,cloudy
2025-09-08,21.6,0.0,cloudy
2025-09-09,22.6,0.0,cloudy
2025-09-10,21.9,0.0,clear
2025-09-11,22.3,0.0,cloudy
2025-09-12,21.3,0.0,cloudy
2025-09-13,24.9,0.0,cloudy
2025-09-14,20.3,4.0,wet
2025-09-15,19.5,0.0,cloudy
2025-09-16,30.9,0.0,cloudy
2025-09-17,24.6,0.0,clear
2025-09-18,20.5,0.0,cloudy
2025-09-19,22.2,0.0,clear
2025-09-20,24.5,0.0,cloudy
2025-09-21,19.1,14.5,wet
2025-09-22,19.7,0.0,cloudy
2025-09-23,20.3,0.0,cloudy
2025-09-24,19.6,0.0,clear
2025-09-25,16.8,0.0,cloudy
2025-09-26,20.4,0.0,cloudy
2025-09-27,21.8,0.4,wet
2025-09-28,22.4,0.0,cloudy
2025-09-29,17.3,11.3,wet
2025-09-30,20.4,4.3,wet
2025-10-01,17.2,5.2,wet
2025-10-02,19.5,0.5,wet
2025-10-03,16.5,0.0,cloudy
2025-10-04,16.3,0.6,wet
2025-10-05,16.0,0.0,cloudy
2025-10-06,17.9,0.0,cloudy
2025-10-07,21.2,0.0,cloudy
2025-10-08,15.5,0.1,wet
2025-10-09,15.4,1.0,wet
2025-10-10,16.0,2.4,wet
2025-10-11,13.8,2.3,wet
2025-10-12,12.9,7.0,wet
2025-10-13,13.2,1.1,wet
2025-10-14,12.9,0.0,cloudy
2025-10-15,13.6,0.0,cloudy
2025-10-16,14.0,0.0,cloudy
2025-10-17,14.8,1.3,wet
2025-10-18,11.8,8.0,wet
2025-10-19,15.2,5.3,wet
2025-10-20,14.7,0.0,cloudy
2025-10-21,14.0,0.0,cloudy
2025-10-22,15.9,0.2,wet
2025-10-23,16.4,0.0,cloudy
2025-10-24,14.9,25.3,wet
2025-10-25,12.9,8.0,wet
2025-10-26,9.3,9.8,wet
2025-10-27,11.9,1.6,wet
2025-10-28,12.5,5.1,wet
2025-10-29,14.3,2.9,wet
2025-10-30,10.8,0.0,cloudy
2025-10-31,12.2,16.6,wet
2025-11-01,15.9,20.3,wet
2025-11-02,12.9,0.0,cloudy
2025-11-03,9.7,3.1,wet
2025-11-04,12.8,0.7,wet
2025-11-05,14.2,13.6,wet
2025-11-06,14.1,22.1,wet
2025-11-07,13.1,0.0,cloudy
2025-11-08,13.3,0.0,cloudy
2025-11-09,15.0,0.0,cloudy
2025-11-10,15.2,3.3,wet
2025-11-11,11.9,0.0,cloudy
2025-11-12,12.6,4.2,wet
2025-11-13,14.2,10.2,wet
2025-11-14,11.5,27.8,wet
2025-11-15,13.0,0.5,wet
2025-11-16,12.3,4.7,wet
2025-11-17,12.1,8.6,wet
2025-11-18,9.5,0.0,cloudy
2025-11-19,10.9,0.0,cloudy
2025-11-20,11.9,2.5,wet
2025-11-21,10.8,0.0,cloudy
2025-11-22,11.1,0.2,wet
2025-11-23,10.8,4.4,wet
2025-11-24,8.7,4.4,wet
2025-11-25,7.3,12.9,wet
2025-11-26,9.3,1.6,wet
2025-11-27,10.8,16.6,wet
2025-11-28,10.3,0.2,wet
2025-11-29,8.1,0.0,cloudy
2025-11-30,7.1,0.0,cloudy
2025-12-01,7.5,0.2,wet
2025-12-02,8.9,4.0,wet
2025-12-03,7.5,0.4,wet
2025-12-04,8.0,12.9,wet
2025-12-05,12.9,14.7,wet
2025-12-06,11.5,0.2,wet
2025-12-07,12.7,8.8,wet
2025-12-08,13.3,31.5,wet
2025-12-09,11.1,14.0,wet
2025-12-10,14.1,28.9,wet
2025-12-11,13.5,10.9,wet
2025-12-12,12.5,0.0,cloudy
2025-12-13,12.6,0.0,cloudy
2025-12-14,12.4,3.2,wet
2025-12-15,14.5,16.9,wet
2025-12-16,12.8,19.0,wet
2025-12-17,12.1,15.7,wet
2025-12-18,11.1,10.3,wet
2025-12-19,7.7,0.0,cloudy
2025-12-20,8.0,6.6,wet
2025-12-21,9.6,1.5,wet
2025-12-22,10.1,12.4,wet
2025-12-23,6.8,0.0,cloudy
2025-12-24,9.1,4.1,wet
2025-12-25,6.7,3.0,wet
2025-12-26,7.4,12.3,snow
2025-12-27,5.6,0.5,snow
2025-12-28,5.2,0.1,wet
2025-12-29,5.7,0.1,wet
2025-12-30,6.8,0.0,cloudy
2025-12-31,5.7,0.0,cloudy
```

<!-- cell months-intro -->
## A package from Pyodide

`pandas` comes from Pyodide's browser build, so `import pandas as pd` is enough to load it.
The cell groups rainfall by month and draws the three largest totals as bars. It also exports those
totals as `wettest` for the summary below.

```python {#months read="code output"}
import pandas as pd
from cell.days import rows
from typerion.view import svg

# pandas comes from Pyodide's own build, compiled for the browser, with numpy under it.
days = pd.DataFrame(rows)
days['month'] = pd.to_datetime(days['day']).dt.month_name()
totals = days.groupby('month', sort=False)['rain'].sum().nlargest(3).round(1)
wettest = {month: float(rain) for month, rain in totals.items()}

# The same pandas summary supplies the labels and bar lengths, with no plotting package to install.
BAR_WIDTH = 320
ROW_HEIGHT = 56
LABEL_WIDTH = 125
MAX_RAIN = float(totals.max())
bars = ''.join(
    f'<text x="0" y="{index * ROW_HEIGHT + 26}" fill="currentColor">{month}</text>'
    f'<rect data-ink="blue" x="{LABEL_WIDTH}" y="{index * ROW_HEIGHT + 6}" '
    f'width="{float(rain) / MAX_RAIN * BAR_WIDTH:.1f}" height="30" rx="4" fill="currentColor" />'
    f'<text x="{LABEL_WIDTH + float(rain) / MAX_RAIN * BAR_WIDTH + 8:.1f}" '
    f'y="{index * ROW_HEIGHT + 26}" fill="currentColor">{rain:.1f}</text>'
    for index, (month, rain) in enumerate(totals.items())
)
svg(f'<svg viewBox="0 0 520 210" role="img" aria-label="Seattle’s three wettest months, rainfall in millimeters">'
    f'<text x="0" y="24" fill="currentColor">Seattle’s wettest months · rain (mm)</text>'
    f'<g transform="translate(0 40)" font-size="18">{bars}</g></svg>')

__all__ = ['wettest']
```

<!-- cell spell-intro -->
## A package from PyPI

`humanize` comes from PyPI as a pure-Python wheel. Typerion finds and installs it when the cell imports
it. Here, `naturaldelta` formats the longest run of days with no rain as a duration.

In edit mode, change `row['rain'] == 0` to `row['rain'] < 1` to include days with less than 1 mm of rain.

```python {#spell read="code output"}
from datetime import timedelta

import humanize
from cell.days import rows

streak = longest = 0
for row in rows:
    streak = streak + 1 if row['rain'] == 0 else 0
    longest = max(longest, streak)
dry_spell = humanize.naturaldelta(timedelta(days=longest))

__all__ = ['dry_spell']
```

<!-- cell summary-intro -->
## A module with a different project name

PyYAML's import name is `yaml`. Pyodide's package catalog maps that module to its project, so the
import still loads the right package.

This cell combines `wettest` and `dry_spell` from the previous two cells. `print` writes the YAML
summary to the cell's log, shown below the code.

```python {#summary read="code output"}
import yaml
from cell.months import wettest
from cell.spell import dry_spell

print(yaml.safe_dump({'wettest months': wettest, 'longest dry spell': dry_spell}, sort_keys=False))
```

<!-- cell torch -->
## A package that can't load

PyTorch needs compiled code that Pyodide does not provide. Its PyPI release has no pure-Python wheel,
so Typerion refuses it.

To see the error, type `import torch` in a Python code cell in your copy. The editor marks the import
before you run it and explains that the package cannot run in the browser.

<!-- cell rules -->
## Version pins and project names

Packages from Pyodide use the versions bundled with Typerion's Python. For PyPI packages, the notebook's
lock records versions and file hashes for the package and its dependencies. The checker reads types
from the wheel's Python sources.

In edit mode, open **Dependencies** to see the PyPI pins. If a PyPI project's name differs from its
import name, use **Add** under **Python** to find and pin the project first. Typerion can then find
the import in that wheel.

```toml {.lock}
[pypi]
humanize = {version = "4.15.0", sha256 = "b1186eb9f5a9749cd9cb8565aee77919dd7c8d076161cf44d70e59e3301e1769"}

[resolved.pypi]
humanize = {version = "4.15.0", sha256 = "b1186eb9f5a9749cd9cb8565aee77919dd7c8d076161cf44d70e59e3301e1769", root = true, closure_sha256 = "36d4bd9160c344973200450e60c2907bfed8bc8d4f8d3290019eb129b7b228d1"}
```
