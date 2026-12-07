---
typerion: 1
---

```python {#first}
from cell.second import later
first = later + 1
__all__ = ["first"]
```

```python {#second}
later = 1
__all__ = ["later"]
```
