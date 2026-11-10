# Runs R cells in webR.
#
# Each cell runs in an environment of its own. Other cells read it as `cell.<name>::x`, a namespace
# holding only the names it marks `#' @export`, so a cell shares nothing it did not mark. A cell runs as
# R's console would run it, one top-level expression at a time, so its errors and warnings read as R's
# own, never webR's.

.typerion <- local({
  cell_prefix <- "cell."

  share_hints <- c(
    typescript = "Export a name from that cell to share it.",
    python = "Add a name to that cell's __all__ to share it.",
    r = "Mark a name #' @export in that cell to share it."
  )

  # Deeper than this, a list stays in R, so a value's description stays bounded.
  max_depth <- 6

  # What each imported cell shares, by namespace: its language, and the names it left behind, each by
  # what it is and who can read it, such as a TypeScript function. A read of a name that isn't there
  # says why.
  imported <- new.env()

  reader <- new.env(parent = emptyenv())
  reader$active <- FALSE

  file_value <- function(path, name, size, type, multiple = FALSE, reference_keys, namespaces, generations) {
    structure(as.character(path), name = as.character(name), size = as.numeric(size),
      type = as.character(type), multiple = multiple, class = "typerion_file",
      .typerion_key = as.character(reference_keys), .typerion_module = as.character(namespaces),
      .typerion_generation = as.numeric(generations))
  }

  file_input <- function(accept = NULL, multiple = FALSE, label = NULL) {
    if (!isTRUE(reader$active)) stop("Make a file control at the top of its running cell.", call. = FALSE)
    if (is.null(accept)) accept <- character()
    if (!is.character(accept) || anyNA(accept) ||
        any(nchar(accept, type = "chars") > reader$label_limit) ||
        any(!startsWith(accept, ".") & !grepl("/", accept, fixed = TRUE))) {
      stop("file's accept must be extensions or MIME types, such as c('.csv', 'image/*').", call. = FALSE)
    }
    if (!is.logical(multiple) || length(multiple) != 1 || is.na(multiple)) {
      stop("file's multiple must be TRUE or FALSE.", call. = FALSE)
    }
    if (!is.null(label) && (!is.character(label) || length(label) != 1 || is.na(label) ||
        nchar(label, type = "chars") > reader$label_limit)) {
      stop("file's label must be short text.", call. = FALSE)
    }
    control_id <- length(reader$records)
    if (control_id >= reader$control_limit) {
      stop(sprintf("A cell makes at most %s controls.", reader$control_limit), call. = FALSE)
    }
    binding <- NULL
    if (identical(parent.frame(), reader$env) && identical(sys.call(), reader$call)) {
      binding <- reader$binding
    }
    kept <- reader$kept
    previous <- NULL
    if (!is.null(label)) {
      occurrence <- sum(vapply(reader$records, function(record) identical(record$label, label), logical(1)))
      matches <- Filter(function(entry) identical(entry$label, label), kept)
      if (occurrence < length(matches)) previous <- matches[[occurrence + 1]]
    } else {
      if (!is.null(binding)) {
        matches <- Filter(function(entry) is.null(entry$label) && identical(entry$exportName, binding), kept)
        if (length(matches) > 0) previous <- matches[[1]]
      }
      if (is.null(previous)) {
        matches <- Filter(function(entry) is.null(entry$label) && entry$id == control_id &&
          (is.null(binding) || is.null(entry$exportName) || identical(entry$exportName, binding)), kept)
        if (length(matches) > 0) previous <- matches[[1]]
      }
    }
    if (!is.null(previous)) {
      for (record in reader$records) {
        if (identical(record$key, previous$value$key)) {
          previous <- NULL
          break
        }
      }
    }
    choice <- if (is.null(previous)) NULL else previous$value
    files <- list()
    if (!is.null(choice)) {
      files <- choice$files
    }
    accepts <- function(file) {
      if (length(accept) == 0) return(TRUE)
      name <- tolower(attr(file, "name"))
      mime <- tolower(attr(file, "type"))
      any(vapply(tolower(accept), function(pattern) {
        if (startsWith(pattern, ".")) return(endsWith(name, pattern))
        if (endsWith(pattern, "/*")) return(startsWith(mime, substr(pattern, 1, nchar(pattern) - 1)))
        identical(mime, pattern)
      }, logical(1)))
    }
    if ((!multiple && length(files) > 1) || !all(vapply(files, accepts, logical(1)))) {
      choice <- NULL
      files <- list()
    }
    key <- paste0(reader$scope, ":", control_id)
    if (!is.null(choice)) {
      key <- choice$key
    }
    revision <- if (is.null(choice)) 0 else choice$revision
    count <- "one"
    if (multiple) {
      count <- "several"
    }
    record <- list(
      kind = "file", id = control_id, accept = as.list(accept),
      count = count, key = key, revision = revision,
      value = unname(lapply(files, function(file) list(
        name = attr(file, "name"), size = attr(file, "size"), type = attr(file, "type")
      )))
    )
    if (!is.null(label)) record$label <- label
    if (!is.null(binding)) record$exportName <- binding
    reader$records[[control_id + 1]] <- record
    if (length(files) == 0 && !multiple) return(NULL)
    paths <- vapply(files, as.character, character(1))
    names <- vapply(files, function(file) attr(file, "name"), character(1))
    sizes <- vapply(files, function(file) attr(file, "size"), numeric(1))
    types <- vapply(files, function(file) attr(file, "type"), character(1))
    reference_keys <- vapply(files, function(file) attr(file, ".typerion_key", exact = TRUE), character(1))
    namespaces <- vapply(files, function(file) attr(file, ".typerion_module", exact = TRUE), character(1))
    generations <- vapply(files, function(file) attr(file, ".typerion_generation", exact = TRUE), numeric(1))
    file_value(paths, names, sizes, types, multiple, reference_keys, namespaces, generations)
  }

  registerS3method("$", "typerion_file", function(x, name) {
    switch(name, path = as.vector(unclass(x)), name = attr(x, "name"), size = attr(x, "size"),
      type = attr(x, "type"),
      stop(sprintf("A file has $path, $name, $size and $type, not $%s.", name), call. = FALSE))
  })

  registerS3method("print", "typerion_file", function(x, ...) {
    cat(sprintf("%s (%s bytes)", attr(x, "name"), format(attr(x, "size"), big.mark = ",")), sep = "\n")
    invisible(x)
  })

  # A condition as R's console words it. A call R names as `eval(expr, env)` is `evaluate`'s own, so an
  # error raised at a cell's top level reads `Error: …`, as it does at the console.
  describe <- function(kind, condition) {
    call <- conditionCall(condition)
    if (is.null(call) || identical(call, quote(eval(expr, env)))) {
      paste0(kind, ": ", conditionMessage(condition))
    } else {
      paste0(kind, " in ", deparse(call)[1], ": ", conditionMessage(condition))
    }
  }

  # A name another cell didn't share, or shared with no R form, gets a sentence on how to read it.
  explain <- function(condition) {
    found <- regmatches(
      conditionMessage(condition),
      regexec("^'(.*)' is not an exported object from 'namespace:(.*)'$", conditionMessage(condition))
    )[[1]]
    if (length(found) != 3 || !exists(found[3], envir = imported, inherits = FALSE)) return(NULL)
    name <- found[2]
    path <- found[3]
    shared <- get(path, envir = imported, inherits = FALSE)
    kind <- shared$left_behind[[name]]
    if (!is.null(kind)) {
      return(paste0(path, "'s ", name, " is ", kind, "."))
    }
    names <- sort(getNamespaceExports(path))
    listed <- if (length(names) == 0) "nothing" else paste(names, collapse = ", ")
    paste0(path, " shares ", listed, ". ", share_hints[[shared$language]])
  }

  # Runs `code` in `env` as the console would, printing each visible value. Messages and warnings go to
  # standard error as the console words them. Returns the first error, which stops the cell, or NULL.
  evaluate <- function(code, env) {
    exprs <- tryCatch(parse(text = code, keep.source = FALSE), error = function(e) e)
    if (inherits(exprs, "error")) {
      return(paste0("Error: ", sub("^<text>:", "line ", conditionMessage(exprs))))
    }
    for (expr in exprs) {
      failed <- tryCatch({
        reader$binding <- NULL
        reader$call <- NULL
        if (is.call(expr) && is.symbol(expr[[1]]) && as.character(expr[[1]]) %in% c("<-", "=") &&
            is.symbol(expr[[2]]) && is.call(expr[[3]])) {
          reader$binding <- as.character(expr[[2]])
          reader$call <- expr[[3]]
        }
        withCallingHandlers({
          shown <- withVisible(eval(expr, env))
          if (shown$visible) print(shown$value)
        }, message = function(m) {
          cat(conditionMessage(m), file = stderr())
          invokeRestart("muffleMessage")
        }, warning = function(w) {
          cat(describe("Warning", w), "\n", sep = "", file = stderr())
          invokeRestart("muffleWarning")
        })
        NULL
      }, error = function(e) {
        note <- explain(e)
        text <- describe("Error", e)
        if (is.null(note)) text else paste0(text, "\n", note)
      })
      if (!is.null(failed)) return(failed)
    }
    NULL
  }

  # A namespace holding `values`, as an installed package's would, so `name::x` reads each of them.
  register <- function(name, values) {
    unregister(name)
    ns <- new.env(hash = TRUE, parent = new.env(parent = .BaseNamespaceEnv))
    info <- new.env(hash = TRUE, parent = baseenv())
    assign(".__NAMESPACE__.", info, envir = ns)
    info$spec <- c(name = name, version = "0.0.0")
    setNamespaceInfo(ns, "exports", new.env(hash = TRUE, parent = baseenv()))
    setNamespaceInfo(ns, "imports", list(base = TRUE))
    setNamespaceInfo(ns, "path", "")
    setNamespaceInfo(ns, "dynlibs", NULL)
    setNamespaceInfo(ns, "lazydata", new.env(hash = TRUE, parent = baseenv()))
    setNamespaceInfo(ns, "S3methods", matrix(NA_character_, 0L, 4L))
    assign(".__S3MethodsTable__.", new.env(hash = TRUE, parent = baseenv()), envir = ns)
    for (member in names(values)) assign(member, values[[member]], envir = ns)
    namespaceExport(ns, names(values))
    .Internal(registerNamespace(name, ns))
    invisible(ns)
  }

  unregister <- function(name) {
    if (isNamespaceLoaded(name)) .Internal(unregisterNamespace(name))
  }

  drop <- function(namespace) {
    unregister(namespace)
    if (exists(namespace, envir = imported, inherits = FALSE)) {
      rm(list = namespace, envir = imported)
    }
  }

  vec <- function(x) {
    if (is.factor(x)) return(list(t = "factor", levels = levels(x), v = as.character(x)))
    if (inherits(x, "Date")) return(list(t = "date", v = format(x, "%Y-%m-%d")))
    if (inherits(x, "POSIXct")) return(list(t = "time", v = format(x, "%Y-%m-%dT%H:%M:%OS3Z", tz = "UTC")))
    if (is.logical(x)) return(list(t = "lgl", v = as.vector(x)))
    if (is.numeric(x)) return(list(t = "num", v = as.double(x)))
    if (is.character(x)) return(list(t = "chr", v = as.vector(x)))
    list(t = "r")
  }

  # A value as the value model gives it to the other languages, tagged with its kind, so a factor keeps
  # its levels, a date its day, and anything R alone can use, such as a function or an `lm` model, says
  # so.
  to_js <- function(x, depth = 0) {
    if (inherits(x, "typerion_file")) {
      reference_keys <- attr(x, ".typerion_key", exact = TRUE)
      namespaces <- attr(x, ".typerion_module", exact = TRUE)
      generations <- attr(x, ".typerion_generation", exact = TRUE)
      if (length(reference_keys) != length(x) || length(namespaces) != length(x) ||
          length(generations) != length(x)) {
        stop("A native file result lost its owned reference.", call. = FALSE)
      }
      files <- unname(lapply(seq_along(x), function(index) list(
        t = "file", key = reference_keys[[index]], modulePath = namespaces[[index]],
        generation = generations[[index]]
      )))
      if (isTRUE(attr(x, "multiple"))) return(list(t = "array", values = files))
      if (length(files) == 0) return(list(t = "null"))
      return(files[[1]])
    }
    if (is.null(x)) return(list(t = "null"))
    if (depth > max_depth || is.function(x) || is.environment(x)) return(list(t = "r"))
    if (is.data.frame(x)) {
      return(list(t = "table", names = names(x), columns = unname(lapply(x, function(column) {
        if (is.list(column) && (is.null(attr(column, "class")) || identical(class(column), "AsIs"))) {
          return(list(t = "array", values = unname(lapply(column, to_js, depth = depth + 1))))
        }
        if (is.atomic(column) || is.factor(column)) vec(column) else list(t = "r")
      }))))
    }
    if (is.factor(x) || (is.atomic(x) && is.null(attr(x, "class")))) {
      if (!is.null(names(x)) && !is.factor(x)) {
        return(list(t = "named", names = names(x), value = vec(unname(x))))
      }
      return(vec(x))
    }
    if (inherits(x, c("Date", "POSIXct"))) return(vec(x))
    # A vector a package classes as text or numbers, as glue's strings are, crosses as what it holds.
    if (is.atomic(x) && inherits(x, c("character", "numeric", "integer", "logical"))) {
      return(to_js(unclass(x), depth))
    }
    if (is.list(x) && is.null(attr(x, "class"))) {
      values <- unname(lapply(x, to_js, depth = depth + 1))
      named <- names(x)
      if (!is.null(named) && all(nzchar(named))) return(list(t = "object", names = named, values = values))
      return(list(t = "array", values = values))
    }
    list(t = "r")
  }

  # Clears a package's place in the library for its build to be mounted there, as webR's own install
  # mounts one, and answers the place. A build mounted before is let go first, since it can't be deleted.
  mount_point <- function(name) {
    path <- file.path(.libPaths()[1], name)
    try(webr::unmount(path), silent = TRUE)
    unlink(path, recursive = TRUE)
    dir.create(path, recursive = TRUE, showWarnings = FALSE)
    path
  }

  # Puts a package's build in place of whatever is installed, as webR's own install unpacks one.
  install_file <- function(name, path) {
    lib <- .libPaths()[1]
    unlink(file.path(lib, name), recursive = TRUE)
    utils::untar(path, exdir = lib, tar = "internal")
    unlink(path)
    invisible(NULL)
  }

  register("typerion", list(file = file_input))

  file_outcome <- function(result) {
    result$fileControls <- to_js(unname(reader$records))
    result
  }

  # R's own installers, which would install a package unchecked, say how a package installs here
  # instead, wherever a cell calls them from.
  refuse_install <- function(...) {
    stop(paste(
      "Packages install here when a cell first uses one, as library(glue), at the version the",
      "notebook pins and checked against its hash."
    ), call. = FALSE)
  }
  for (installer in list(c("utils", "install.packages"), c("webr", "install"), c("webr", "mount"))) {
    places <- list(asNamespace(installer[1]))
    attached <- paste0("package:", installer[1])
    if (attached %in% search()) places <- c(places, as.environment(attached))
    for (place in places) {
      if (exists(installer[2], envir = place, inherits = FALSE)) {
        unlockBinding(installer[2], place)
        assign(installer[2], refuse_install, envir = place)
        lockBinding(installer[2], place)
      }
    }
  }

  # Runs one cell, given each cell it reads by its namespace. `live` names the namespaces of the R cells
  # whose last run finished, which are kept. Returns the cell's shared values, each tagged by `to_js`,
  # with the class of each that only R can use, or the cell's error.
  run <- function(code, namespace, exports_code, inputs_code, live_code,
      file_controls_code, file_scope, control_limit, label_limit) {
    reader$kept <- eval(parse(text = file_controls_code))
    reader$scope <- file_scope
    reader$control_limit <- as.integer(control_limit)
    reader$label_limit <- as.integer(label_limit)
    reader$records <- list()
    reader$active <- TRUE
    on.exit({
      reader$active <- FALSE
      reader$env <- NULL
      reader$binding <- NULL
      reader$call <- NULL
      reader$kept <- NULL
      reader$records <- list()
    }, add = TRUE)
    live <- as.character(unlist(eval(parse(text = live_code))))
    for (loaded in loadedNamespaces()) {
      is_cell <- startsWith(loaded, cell_prefix)
      if (is_cell && (!(loaded %in% live) || loaded == namespace)) unregister(loaded)
    }
    inputs <- eval(parse(text = inputs_code))
    rm(list = ls(imported, all.names = TRUE), envir = imported)
    for (path in names(inputs)) {
      shared <- inputs[[path]]
      if (identical(shared$language, "r")) {
        if (!isNamespaceLoaded(path)) {
          return(file_outcome(list(error = paste0("Error: ", path, " ran in an R that has since stopped, so it runs again before this cell."))))
        }
      } else {
        register(path, shared$values)
      }
      assign(path, list(language = shared$language, left_behind = shared$leftBehind), envir = imported)
    }
    exports <- as.character(unlist(eval(parse(text = exports_code))))
    env <- new.env(parent = globalenv())
    reader$env <- env
    failed <- evaluate(code, env)
    if (!is.null(failed)) return(file_outcome(list(error = failed)))
    missing <- exports[!vapply(exports, exists, logical(1), envir = env, inherits = FALSE)]
    if (length(missing) > 0) {
      return(file_outcome(list(error = paste0("Error: ", missing[1], " is marked @export, but the cell never defines it."))))
    }
    values <- mget(exports, envir = env)
    register(namespace, values)
    file_outcome(list(
      shared = lapply(values, to_js),
      classes = lapply(values, function(value) class(value)[1])
    ))
  }

  environment()
})
