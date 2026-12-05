# Packages

Import a package by name, with nothing to install. A package from npm, PyPI, CRAN or LuaRocks is pinned
in the notebook's lock, so the notebook runs the same code tomorrow. A pin is never dropped by itself.
An R or PyPI pin keeps its file's SHA-256, and a file that changed since it was pinned stops the cell
that installs it. A Lua pin also hashes every installed Lua file.

- **TypeScript:** any npm package, fetched from esm.sh, with its types for the editor and the check.
  Write `'d3@7'` to choose a version, without an `npm:` prefix. JSR, Node built-ins and URL imports
  are not supported. A package with no types still runs, and its values are untyped.
- **Python:** Pyodide's own build first, such as NumPy, pandas and Matplotlib, at the version
  Typerion's Python ships with. Any other package is a pure-Python wheel from PyPI, which the editor
  pins the first time a cell imports it. The check can't look PyPI up, so until the pin is in the
  lock it reports "No package pinned in this notebook provides Python module …". A package that is
  compiled code with no browser build, such as PyTorch, can't run.
- **R:** `library(name)` or `name::fn` installs from webR's build of CRAN the first time a cell uses it,
  at the version the notebook pins, checked against its hash. With no pin yet, it installs the version
  webR's build serves now, and the lock records it. When webR's copy of a pinned version is gone or has
  changed, a host may keep a store of the pinned version to install from instead. `install.packages` and
  `webr::install` are refused, since a package installs itself on first use. A package with no browser
  build stops the cell and says so. Base R needs nothing.
- **Lua:** use **Dependencies** to pin a pure-Lua rock from LuaRocks before requiring a module it
  provides, such as `require("lunajson")`. Pins keep the whole dependency set. Packages that need
  compiled code or a custom installer cannot run. Lua's standard modules need no pin.

Exporting a page element shares the value without drawing it. Import `view` from `typerion:view`
and add the element to the cell's view to show it, such as `view.append(chart)`. The HTML tab
supplies the view's element, as in the JavaScript packages notebook.
The value display gives this reminder for elements and document fragments, even after the
document that created them has closed.

````markdown
---
typerion: 1
title: 'Hello'
---

```r {#greets read="code output"}
library(glue)
name <- "R"

#' @export
greeting <- glue("Hello from {name}")
```
````
