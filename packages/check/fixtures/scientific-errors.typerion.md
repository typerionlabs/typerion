---
typerion: 1
title: Scientific errors
---

```py {#frame}
import pandas as pd
frame = pd.DataFrame({"value": [1, 2]})
frame.no_such_dataframe_method()
```

```py {#array}
import numpy as np
np.zeros((2, 2), dtype=123)
```

```py {#function}
import pandas as pd
pd.to_datetim("2025-01-01")
```
