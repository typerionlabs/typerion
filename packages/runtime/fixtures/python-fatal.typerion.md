---
typerion: 1
title: 'Python fatal'
summary: 'A Python cell that breaks Pyodide fails alone, and Python starts afresh for the cells after it.'
---

```py {#before}
base = 1

__all__ = ['base']
```

```py {#crash}
import ctypes

ctypes.CFUNCTYPE(None)(1)()
```

```py {#after}
from cell.before import base

after = base + 1

__all__ = ['after']
```
