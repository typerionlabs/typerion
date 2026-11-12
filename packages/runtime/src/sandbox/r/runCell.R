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

  # webR's words for a read of a web address that failed, which point at a console a reader can't see.
  # Each holds the address, which the lane words as every language does.
  unread_url_errors <- c(
    "^cannot open the connection to '(https?://[^']+)'\\. See the Javascript console for further information$",
    "^download from '(https?://[^']+)' failed$"
  )
  unread_url_warning <- "^URL https?://\\S+: Download failed\\. See the Javascript console for further information$"

  # `/data` is the running cell's notebook's `data/` folder by an absolute path. It's linked again
  # before each run, so a cell that removed it never breaks the next. Only a link of our own is
  # replaced: a `/data` the author made, such as a folder or a mount of their own, wins in this R.
  data_link <- "/data"
  # The folders a link of our own points at: the root notebook's `data/`, or an imported notebook's,
  # whose folder is named for its address, as `typerion:milo/stars` names `/notebooks/typerion/milo/stars`.
  own_data_folder <- "^(/notebook/data|/notebooks/typerion/@?[a-z][a-z0-9-]*/[a-z][a-z0-9-]*/data)$"
  relink_data <- function(folder) {
    # `NA` when nothing is there, and "" when it's something other than a link.
    target <- Sys.readlink(data_link)
    if (!is.na(target) && nzchar(target)) {
      if (!grepl(own_data_folder, target)) return(invisible(NULL))
      # A plain unlink removes the link itself, and never what it points at.
      unlink(data_link)
    } else if (file.exists(data_link)) {
      return(invisible(NULL))
    }
    stopifnot(file.symlink(file.path(folder, "data"), data_link))
  }

  # Base R's connections warn with the path a file was opened at, then fail with no path at all, from
  # the same call. Only a missing file counts, so a refused write keeps R's own words.
  open_warning <- "^cannot open file '"
  unopened_warning <- "^cannot open file '(.*)': No such file or directory$"
  unopened_error <- "cannot open the connection"

  # A write to a missing folder warns as a read of a missing file does, and only a read gets the
  # notebook's sentence for it, so the connection must be one opened to read.
  read_mode <- "^r[tb]?$"
  opens_to_read <- function(call) {
    if (!is.call(call) || !is.symbol(call[[1]])) return(FALSE)
    opener <- get0(as.character(call[[1]]), envir = baseenv(), mode = "function")
    if (is.null(opener)) return(FALSE)
    open <- tryCatch(match.call(opener, call)$open, error = function(e) NULL)
    is.character(open) && length(open) == 1 && grepl(read_mode, open)
  }

  # What each imported cell shares, by namespace: its language, and the names it left behind, each by
  # what it is and who can read it, such as a TypeScript function. A read of a name that isn't there
  # says why.
  imported <- new.env()

  reader <- new.env(parent = emptyenv())
  reader$active <- FALSE
  next_pick_id <- 0
  pick_cache <- new.env(parent = emptyenv())
  # Reference-free wire snapshots let discarded picks be collected without reading mutable bindings.
  pick_registry <- new.env(parent = emptyenv())

  # Base R exposes no weak references. Pinned `webr:::obj_address` avoids an `rlang` dependency.
  pick_address <- function(value) {
    address <- webr:::obj_address(value)
    if (!is.character(address) || length(address) != 1 || is.na(address) || !nzchar(address)) {
      stop("webR obj_address returned an invalid address", call. = FALSE)
    }
    address
  }

  pick_finalizer <- function(key) {
    force(key)
    function(value) rm(list = key, envir = pick_registry)
  }

  point_row <- function(row) {
    if (is.null(row) || is.data.frame(row)) return(row)
    columns <- lapply(row, function(cell) {
      native_class <- is.null(attr(cell, "class")) || identical(class(cell), "Date") ||
        identical(class(cell), c("POSIXct", "POSIXt")) || identical(class(cell), "factor") ||
        identical(class(cell), c("ordered", "factor"))
      if (is.atomic(cell) && length(cell) == 1 && is.null(dim(cell)) && native_class) cell else I(list(cell))
    })
    structure(columns, class = "data.frame", row.names = 1L)
  }

  date_value <- function(milliseconds) {
    value <- as.POSIXct(milliseconds / 1000, origin = "1970-01-01", tz = "UTC")
    attr(value, ".typerion_milliseconds") <- milliseconds
    value
  }

  js_number <- function(x) {
    if (is.null(x)) return(0)
    if (is.logical(x) || is.numeric(x)) return(as.numeric(x))
    if (!is.character(x)) return(NaN)
    text <- trimws(x)
    if (identical(text, "")) return(0)
    if (grepl("^0[bB][01]+$", text)) {
      digits <- strsplit(substring(text, 3), "", fixed = TRUE)[[1]]
      return(sum(as.numeric(digits) * 2 ^ rev(seq_along(digits) - 1)))
    }
    if (grepl("^0[oO][0-7]+$", text)) {
      digits <- strsplit(substring(text, 3), "", fixed = TRUE)[[1]]
      return(sum(as.numeric(digits) * 8 ^ rev(seq_along(digits) - 1)))
    }
    if (!grepl("^(0[xX][0-9a-fA-F]+|[+-]?(Infinity|([0-9]+\\.?[0-9]*|\\.[0-9]+)([eE][+-]?[0-9]+)?))$", text)) return(NaN)
    suppressWarnings(as.numeric(text))
  }

  point_same <- function(value, picked, keys) {
    if (is.factor(value)) value <- as.character(value)
    if (!is.null(value) && (length(value) != 1 || is.na(value))) return(FALSE)
    value_date <- inherits(value, c("Date", "POSIXct"))
    picked_date <- inherits(picked, c("Date", "POSIXct"))
    if (value_date || picked_date) {
      if (value_date) {
        seconds <- as.numeric(as.POSIXct(value, tz = "UTC"))
        return(isTRUE(seconds == keys$number / 1000))
      }
      return(isTRUE(js_number(value) == keys$number))
    }
    if (is.null(value) || is.null(picked)) return(is.null(value) && is.null(picked))
    if (is.logical(value) || is.logical(picked)) {
      return(is.logical(value) && is.logical(picked) && isTRUE(value == picked))
    }
    if (is.numeric(value) && is.numeric(picked)) return(isTRUE(value == picked))
    if (is.character(value) && is.character(picked)) return(isTRUE(value == picked))
    if (is.numeric(value) && is.character(picked)) return(isTRUE(value == keys$numericWord))
    if (is.character(value) && is.numeric(picked)) return(isTRUE(value == keys$text))
    FALSE
  }

  category_contains <- function(x, keys) {
    if (is.list(x)) {
      numeric_items <- vapply(x, function(value) is.numeric(value) && length(value) == 1, logical(1))
      result <- rep(FALSE, length(x))
      result[numeric_items] <- unlist(x[numeric_items]) %in% unlist(keys$numbers)
      text <- vapply(x[!numeric_items], function(value) {
        if (is.null(value)) return("null")
        if (is.logical(value) && length(value) == 1) return(tolower(as.character(value)))
        if (length(value) == 1) return(as.character(value))
        NA_character_
      }, character(1))
      result[!numeric_items] <- text %in% unlist(keys$text)
      return(result)
    }
    if (is.numeric(x)) return(x %in% unlist(keys$numbers))
    values <- if (is.logical(x)) tolower(as.character(x)) else as.character(x)
    values %in% unlist(keys$text)
  }

  pick_value <- function(data, key = NULL, category_keys = NULL) {
    if (!is.null(key) && exists(as.character(key), envir = pick_cache, inherits = FALSE)) {
      return(get(as.character(key), envir = pick_cache, inherits = FALSE))
    }
    next_pick_id <<- next_pick_id + 1
    id <- next_pick_id
    self <- new.env(parent = emptyenv())
    kind <- data$kind
    if (identical(kind, "xy")) {
      self$x <- pick_value(data$x, category_keys = category_keys$x)
      self$y <- pick_value(data$y, category_keys = category_keys$y)
      self$is_picked <- self$x$is_picked || self$y$is_picked
      self$contains <- function(x, y) self$x$contains(x) & self$y$contains(y)
    } else if (identical(kind, "point")) {
      self$is_picked <- isTRUE(data$isPicked)
      self$row <- point_row(data$row)
      self$x <- data$x
      self$contains <- function(x) {
        if (!self$is_picked) return(rep(FALSE, length(x)))
        vapply(seq_along(x), function(index) {
          value <- if (is.list(x)) x[[index]] else x[index]
          point_same(value, self$x, category_keys)
        }, logical(1))
      }
    } else if (identical(kind, "points")) {
      self$rows <- data$rows
      self$is_picked <- if (is.data.frame(data$rows)) nrow(data$rows) > 0 else length(data$rows) > 0
    } else {
      part <- data$part
      axis <- data$axis
      self$is_picked <- !identical(part$kind, "all")
      ends <- if (identical(part$kind, "range")) part$range else axis$extent
      if (!is.null(ends) && identical(axis$kind, "time")) {
        if (isTRUE(axis$isDays)) ends <- as.Date(ends / 86400000, origin = "1970-01-01")
        else ends <- date_value(ends)
      }
      self$range <- ends
      self$categories <- if (identical(part$kind, "categories")) part$categories else axis$categories
      self$contains <- function(x) {
        if (identical(part$kind, "categories")) {
          if (is.null(category_keys)) {
            values <- if (is.logical(x)) tolower(as.character(x)) else as.character(x)
            return(values %in% as.character(part$categories))
          }
          return(category_contains(x, category_keys))
        }
        if (!identical(part$kind, "range")) return(rep(TRUE, length(x)))
        low <- if (identical(part$open, "start")) x > self$range[1] else x >= self$range[1]
        high <- if (identical(part$open, "end")) x < self$range[2] else x <= self$range[2]
        low & high
      }
    }
    class(self) <- "typerion_pick"
    address <- pick_address(self)
    assign(address, list(id = id, data = to_js(data)), envir = pick_registry)
    reg.finalizer(self, pick_finalizer(address))
    if (!is.null(key)) assign(as.character(key), self, envir = pick_cache)
    self
  }

  read_pick <- function(value) {
    if (!is.environment(value)) return(NULL)
    address <- pick_address(value)
    if (!exists(address, envir = pick_registry, inherits = FALSE)) return(NULL)
    get(address, envir = pick_registry, inherits = FALSE)
  }

  file_value <- function(path, name, size, type, multiple = FALSE, reference_keys, namespaces, generations) {
    structure(as.character(path), name = as.character(name), size = as.numeric(size),
      type = as.character(type), multiple = multiple, class = "typerion_file",
      .typerion_key = as.character(reference_keys), .typerion_module = as.character(namespaces),
      .typerion_generation = as.numeric(generations))
  }

  # File and value controls share one count of ids, and one list of labels for a label's nth use, as
  # the runtime replays them in one call order.
  count_control <- function(label) {
    reader$next_id <- reader$next_id + 1
    reader$labels <- c(reader$labels, list(label))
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
    control_id <- reader$next_id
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
    reader$records[[length(reader$records) + 1]] <- record
    count_control(label)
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

  # The web address an error says a read of failed, as webR words it, or NULL for any other error.
  read_unread_url <- function(condition) {
    for (pattern in unread_url_errors) {
      found <- regmatches(conditionMessage(condition), regexec(pattern, conditionMessage(condition)))[[1]]
      if (length(found) == 2) return(found[2])
    }
    NULL
  }

  # Runs `code` in `env` as the console would, printing each visible value. Messages and warnings go to
  # standard error as the console words them. Returns the first failure, or NULL.
  evaluate <- function(code, env) {
    exprs <- tryCatch(parse(text = code, keep.source = FALSE), error = function(e) e)
    if (inherits(exprs, "error")) {
      return(list(error = paste0("Error: ", sub("^<text>:", "line ", conditionMessage(exprs)))))
    }
    for (expr in exprs) {
      # A failed download's console warning waits until its error is known, since its words replace it.
      held <- character()
      # The path of the last file a connection failed to open to read, and the call that opened it.
      # A `try` can catch that call's error, so a later error counts only when it's from the same call.
      unopened <- NULL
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
          if (grepl(open_warning, conditionMessage(w))) {
            found <- regmatches(conditionMessage(w), regexec(unopened_warning, conditionMessage(w)))[[1]]
            is_read <- length(found) == 2 && opens_to_read(conditionCall(w))
            unopened <<- if (is_read) list(path = found[2], call = conditionCall(w)) else NULL
          }
          if (grepl(unread_url_warning, conditionMessage(w))) {
            held <<- c(held, describe("Warning", w))
          } else {
            cat(describe("Warning", w), "\n", sep = "", file = stderr())
          }
          invokeRestart("muffleWarning")
        })
        NULL
      }, error = function(e) {
        unread <- read_unread_url(e)
        if (!is.null(unread)) return(list(error = describe("Error", e), unread = unread))
        note <- explain(e)
        text <- describe("Error", e)
        package <- if (inherits(e, "packageNotFoundError") && is.character(e$package) &&
            length(e$package) == 1 && !is.na(e$package) && nzchar(e$package)) e$package else NULL
        failure <- list(error = if (is.null(note)) text else paste0(text, "\n", note), package = package)
        if (identical(conditionMessage(e), unopened_error) && identical(conditionCall(e), unopened$call)) {
          failure$unopened <- unopened$path
        }
        failure
      })
      if (is.null(failed$unread)) {
        for (warning in held) cat(warning, "\n", sep = "", file = stderr())
      }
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
    if (inherits(x, "POSIXct")) {
      values <- format(x, "%Y-%m-%dT%H:%M:%OS3Z", tz = "UTC")
      milliseconds <- attr(x, ".typerion_milliseconds", exact = TRUE)
      if (is.numeric(milliseconds) && length(milliseconds) == length(x)) {
        matches <- !is.na(milliseconds) & !is.na(x) & as.numeric(x) == milliseconds / 1000
        for (index in which(matches)) {
          seconds <- floor(milliseconds[index] / 1000)
          parts <- as.POSIXlt(as.POSIXct(seconds, origin = "1970-01-01", tz = "UTC"), tz = "UTC")
          year <- parts$year + 1900
          if (year >= 1 && year <= 9999) {
            values[index] <- sprintf("%04d-%02d-%02dT%02d:%02d:%02d.%03dZ",
              year, parts$mon + 1, parts$mday, parts$hour, parts$min, as.integer(parts$sec),
              as.integer(milliseconds[index] - seconds * 1000))
          }
        }
      }
      return(list(t = "time", v = values))
    }
    if (is.logical(x)) return(list(t = "lgl", v = as.vector(x)))
    if (is.numeric(x)) return(list(t = "num", v = as.double(x)))
    if (is.character(x)) return(list(t = "chr", v = as.vector(x)))
    list(t = "r")
  }

  # A value as the value model gives it to the other languages, tagged with its kind, so a factor keeps
  # its levels, a date its day, and anything R alone can use, such as a function or an `lm` model, says
  # so.
  to_js <- function(x, depth = 0) {
    if (inherits(x, "typerion_pick")) {
      picked <- read_pick(x)
      if (is.null(picked)) return(list(t = "r"))
      return(list(t = "pick", id = picked$id, data = picked$data))
    }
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
      return(list(t = "table", count = nrow(x), names = names(x), columns = unname(lapply(x, function(column) {
        if (!is.null(dim(column))) return(list(t = "r"))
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
      if (!is.null(named) && !anyDuplicated(named)) return(list(t = "object", names = named, values = values))
      return(list(t = "array", values = values))
    }
    list(t = "r")
  }

  table_bridge <- new.env(parent = emptyenv())
  table_bridge$active <- FALSE

  # Only the trusted bootstrap invokes JavaScript. Authored values cross as native R objects.
  run_table_bridge <- function(phase) {
    table_bridge$phase <- phase
    webr::eval_js(table_bootstrap, await = FALSE)
  }

  table_input <- function(data, select = NULL, key = NULL) {
    if (!isTRUE(reader$active)) {
      stop("table must be called while its cell body is running.", call. = FALSE)
    }
    if (!is.null(select) && (!is.character(select) || length(select) != 1L || is.na(select))) {
      stop("select takes NULL, 'one', or 'many'.", call. = FALSE)
    }
    if (!is.null(key) && (!is.character(key) || length(key) != 1L || is.na(key))) {
      stop("key names a column as a string, or NULL.", call. = FALSE)
    }
    table_bridge$data <- to_js(data)
    table_bridge$options <- to_js(list(select = select, key = key))
    positions <- run_table_bridge("table")
    if (is.null(select) || (identical(select, "one") && length(positions) == 0L)) {
      return(invisible(NULL))
    }
    selected <- data[positions + 1L, , drop = FALSE]
    row.names(selected) <- NULL
    selected
  }

  # Makes a value control with TypeScript's own control, in the bridge, from where the reader left it,
  # so its options, defaults and refusals are the same in every language. `lists` names the options
  # that are always lists, so one choice is still a list of one. `reword` puts a refusal in R's terms.
  # Called only from the control's own function, whose call and caller name its binding.
  value_control <- function(kind, options, lists = character(), reword = identity) {
    if (!isTRUE(reader$active)) {
      stop("A control is made as its cell runs, and this cell has finished. Make it at the top of the cell.",
        call. = FALSE)
    }
    given <- control_options(kind, options, lists)
    # A control is named for what it is assigned to, as a TypeScript control is for its export.
    if (is.null(given[["label"]]) && identical(parent.frame(2), reader$env) &&
        identical(sys.call(-1), reader$call)) {
      given[["label"]] <- reader$binding
    }
    label <- given[["label"]]
    control_id <- reader$next_id
    if (control_id >= reader$control_limit) {
      stop(sprintf("A cell makes at most %s controls.", reader$control_limit), call. = FALSE)
    }
    table_bridge$control_kind <- kind
    table_bridge$control_id <- as.double(control_id)
    table_bridge$control_nth <- as.double(sum(vapply(reader$labels, identical, logical(1), label)))
    table_bridge$control_options <- to_js(given)
    made <- run_table_bridge("control")
    if (!is.null(made[["refusal"]])) stop(reword(made[["refusal"]]), call. = FALSE)
    count_control(label)
    reader$value_records <- c(reader$value_records, list(list(kind = kind, id = control_id, options = given)))
    control_value(made)
  }

  # NULL leaves an option out, and a day crosses as its ISO text. A vector of other than one value
  # crosses as a list.
  control_options <- function(kind, options, lists) {
    given <- Filter(Negate(is.null), options)
    crossed <- lapply(names(given), function(name) {
      value <- cross_option(kind, name, given[[name]])
      # An option's own values cross as a list, while an item inside it keeps its field names.
      if (is.list(value)) value <- unname(value)
      if (name %in% lists || length(value) != 1) as.list(value) else value
    })
    stats::setNames(crossed, as.character(names(given)))
  }

  # A value as the control reads it. One JavaScript can't hold is refused by name, never dropped.
  cross_option <- function(kind, name, value) {
    # A POSIXlt is a list to R, so it becomes a moment before lists are read.
    if (inherits(value, "POSIXlt")) value <- as.POSIXct(value)
    if (is.list(value)) {
      return(lapply(Filter(Negate(is.null), value), function(item) cross_option(kind, name, item)))
    }
    if (is.factor(value)) value <- as.character(value)
    if (inherits(value, "Date")) return(format(unname(value), "%Y-%m-%d"))
    sendable <- is.numeric(value) || is.character(value) || is.logical(value) || inherits(value, "POSIXct")
    if (!sendable) {
      stop(sprintf("%s's %s must be a number, text, TRUE or FALSE, or a date, and it is %s.",
        kind, name, class(value)[[1]]), call. = FALSE)
    }
    unname(value)
  }

  as_control_day <- function(days) as.Date(as.character(unlist(days)))

  # A control's start, as the bridge gives it, read as the R value the cell gets.
  control_value <- function(start) {
    value <- start[["value"]]
    switch(start[["kind"]],
      datetime = structure(start[["epochMs"]] / 1000, class = c("POSIXct", "POSIXt"),
        tzone = start[["timeZone"]]),
      range = as.numeric(unlist(value)),
      date = ,
      dateRange = as_control_day(value),
      text = ,
      color = ,
      choice = as.character(value),
      multiselect = as.character(unlist(value)),
      toggle = as.logical(value),
      button = as.integer(value),
      as.numeric(value))
  }

  slider_input <- function(min, max, value, step = NULL, unit = NULL, label = NULL, scale = NULL,
      reverse = NULL) {
    value_control("slider", list(min = min, max = max, value = value, step = step, unit = unit,
      label = label, scale = scale, reverse = reverse))
  }

  number_input <- function(value, min = NULL, max = NULL, step = NULL, unit = NULL, label = NULL) {
    value_control("number", list(value = value, min = min, max = max, step = step, unit = unit,
      label = label))
  }

  text_input <- function(value, lines = NULL, placeholder = NULL, label = NULL) {
    value_control("text", list(value = value, lines = lines, placeholder = placeholder, label = label))
  }

  date_input <- function(value, min = NULL, max = NULL, label = NULL) {
    value_control("date", list(value = value, min = min, max = max, label = label))
  }

  datetime_input <- function(value, tz = NULL, label = NULL) {
    # TypeScript's refusal names its own option, timeZone, which R spells tz.
    reword <- function(message) {
      if (!is.character(tz) || length(tz) != 1 || !startsWith(message, "datetime's timeZone, ")) return(message)
      sprintf("datetime's tz, '%s', isn't a zone such as 'Europe/London'.", tz)
    }
    value_control("datetime", list(value = value, timeZone = tz, label = label), reword = reword)
  }

  color_input <- function(value, label = NULL) {
    value_control("color", list(value = value, label = label))
  }

  choice_input <- function(options, value, label = NULL) {
    value_control("choice", list(options = options, value = value, label = label), lists = "options")
  }

  multiselect_input <- function(options, value, label = NULL) {
    # `c()` is NULL in R, and an R author writes it, as Shiny's `selected = NULL`, for no picks.
    if (is.null(value)) value <- character(0)
    value_control("multiselect", list(options = options, value = value, label = label),
      lists = c("options", "value"))
  }

  toggle_input <- function(value, label = NULL) {
    value_control("toggle", list(value = value, label = label))
  }

  button_input <- function(label) {
    value_control("button", list(label = label))
  }

  play_input <- function(duration = NULL, loop = NULL, autoplay = NULL, label = NULL) {
    value_control("play", list(duration = duration, loop = loop, autoplay = autoplay, label = label))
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

  register("typerion", list(
    file = file_input, table = table_input, slider = slider_input, number = number_input,
    text = text_input, date = date_input, datetime = datetime_input, color = color_input,
    choice = choice_input, multiselect = multiselect_input, toggle = toggle_input,
    button = button_input, play = play_input
  ))

  file_outcome <- function(result) {
    result$fileControls <- to_js(unname(reader$records))
    result$valueControls <- to_js(unname(reader$value_records))
    if (is.null(result$error) && isTRUE(table_bridge$active)) {
      result$table <- to_js(run_table_bridge("collect"))
    }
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
      file_controls_code, file_scope, control_limit, label_limit,
      bridge_run, bridge_generation, table_picks_code, value_starts, folder) {
    reader$kept <- eval(parse(text = file_controls_code))
    reader$scope <- file_scope
    reader$control_limit <- as.integer(control_limit)
    reader$label_limit <- as.integer(label_limit)
    reader$records <- list()
    reader$value_records <- list()
    reader$next_id <- 0
    reader$labels <- list()
    reader$active <- TRUE
    on.exit({
      reader$active <- FALSE
      reader$env <- NULL
      reader$binding <- NULL
      reader$call <- NULL
      reader$kept <- NULL
      reader$records <- list()
      reader$value_records <- list()
      reader$labels <- list()
      pick_cache <<- new.env(parent = emptyenv())
      tryCatch({
        if (isTRUE(table_bridge$active)) run_table_bridge("end")
      }, finally = {
        table_bridge$active <- FALSE
        table_bridge$data <- NULL
        table_bridge$options <- NULL
        table_bridge$picks <- NULL
        table_bridge$control_options <- NULL
        table_bridge$value_starts <- NULL
      })
    }, add = TRUE)
    # Kept starts cross as JSON text, which the bridge parses and checks once for the run's controls.
    table_bridge$value_starts <- value_starts
    table_bridge$run <- as.double(bridge_run)
    table_bridge$generation <- as.double(bridge_generation)
    table_bridge$modulePath <- namespace
    table_bridge$picks <- to_js(eval(parse(text = table_picks_code)))
    live <- as.character(unlist(eval(parse(text = live_code))))
    for (loaded in loadedNamespaces()) {
      is_cell <- startsWith(loaded, cell_prefix)
      if (is_cell && (!(loaded %in% live) || loaded == namespace)) unregister(loaded)
    }
    pick_cache <<- new.env(parent = emptyenv())
    inputs <- eval(parse(text = inputs_code))
    rm(list = ls(imported, all.names = TRUE), envir = imported)
    # An input is named at its path only while this cell runs: another language's values, or an R cell
    # read at another path, as an imported notebook is. Namespaces are global, so one an input hides,
    # such as this notebook's own `cell.base` behind an imported notebook's, comes back after.
    aliases <- character()
    hidden <- list()
    on.exit({
      for (alias in aliases) {
        unregister(alias)
        if (!is.null(hidden[[alias]])) .Internal(registerNamespace(alias, hidden[[alias]]))
      }
    }, add = TRUE)
    for (path in names(inputs)) {
      shared <- inputs[[path]]
      values <- NULL
      if (identical(shared$language, "r")) {
        # A cell read at another path, as an imported notebook is, shares the namespace it ran as.
        source <- if (is.null(shared$modulePath)) path else shared$modulePath
        if (!isNamespaceLoaded(source)) {
          return(file_outcome(list(error = paste0("Error: ", path, " ran in an R that has since stopped, so it runs again before this cell."))))
        }
        if (!identical(source, path)) values <- mget(getNamespaceExports(source), envir = asNamespace(source))
      } else {
        values <- shared$values
      }
      if (!is.null(values)) {
        if (isNamespaceLoaded(path)) hidden[[path]] <- asNamespace(path)
        register(path, values)
        aliases <- c(aliases, path)
      }
      assign(path, list(language = shared$language, left_behind = shared$leftBehind), envir = imported)
    }
    exports <- as.character(unlist(eval(parse(text = exports_code))))
    env <- new.env(parent = globalenv())
    reader$env <- env
    # The cell reads its notebook's files by their lock paths, from the folder that holds them.
    relink_data(folder)
    setwd(folder)
    failed <- evaluate(code, env)
    if (!is.null(failed)) return(file_outcome(failed))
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
