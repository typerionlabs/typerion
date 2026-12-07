---
typerion: 1
---

```lua {#first}
local second = require("cell.second")
return {first = second.later + 1}
```

```lua {#second}
return {later = 1}
```
