# Runs R cells in webR.
#
# Each cell runs in an environment of its own. Other cells read it as `cell.<name>::x`, a namespace
# holding only the names it marks `#' @export`, so a cell shares nothing it did not mark. A cell runs as
# R's console would run it, one top-level expression at a time, so its errors and warnings read as R's
# own, never webR's.

.typerion <- local({
  cell_prefix <- "cell."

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

  # Each cell's environment from its last run, by namespace, which the editor's questions about the
  # cell read. A run replaces its cell's, and a drop removes it, so they never pile up.
  envs <- new.env(parent = emptyenv())

  # A name R may look up without calling anything: `x`, `pkg::f`, `cell.y::x`, or a `$` chain of names.
  # The host checks it too. This is the line R holds itself.
  name_pattern <- "^([A-Za-z.][A-Za-z0-9._]*:::?)?[A-Za-z.][A-Za-z0-9._]*(\\$[A-Za-z.][A-Za-z0-9._]*)*$"
  token_pattern <- "^([A-Za-z.][A-Za-z0-9._]*:::?)?([A-Za-z.][A-Za-z0-9._]*\\$)*[A-Za-z0-9._]*$"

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

  native_column_kind <- function(column) {
    if (inherits(column, "Date")) return("date")
    if (inherits(column, "POSIXct")) return("datetime")
    if (is.numeric(column)) return("number")
    if (is.logical(column)) return("boolean")
    "text"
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
    assign(address, list(id = id, data = to_js(data, purpose = "shared")), envir = pick_registry)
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
        trace_print_masks()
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
          if (!is.null(plain$device) && isTRUE(plain$capture$has_extra)) {
            stop("This cell already shows a chart. Put the second chart in its own cell.", call. = FALSE)
          }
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
        if (is.null(note)) note <- explain_unloaded(e)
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
    if (exists(namespace, envir = envs, inherits = FALSE)) {
      rm(list = namespace, envir = envs)
    }
  }

  # Answers `answer()` with the cell's last run in reach, or with only what's global before it ran.
  in_cell <- function(namespace, answer) {
    env <- if (exists(namespace, envir = envs, inherits = FALSE)) get(namespace, envir = envs) else NULL
    if (is.null(env)) return(answer())
    attach(env, name = "typerion:cell", warn.conflicts = FALSE)
    on.exit(detach("typerion:cell"))
    answer()
  }

  # The value `name` names, or NULL. A package's name answers only once the package is loaded, so a
  # question never loads one, and only a checked name is ever evaluated.
  find_name <- function(name) {
    if (!grepl(name_pattern, name)) return(NULL)
    owner <- regmatches(name, regexec("^([A-Za-z.][A-Za-z0-9._]*):::?", name))[[1]]
    if (length(owner) == 2 && !isNamespaceLoaded(owner[2])) return(NULL)
    tryCatch(eval(str2lang(name), globalenv()), error = function(e) NULL)
  }

  parameters <- function(f) {
    fs <- formals(args(f))
    list(names = names(fs), defaults = vapply(fs, function(d) {
      if (identical(d, quote(expr = ))) NA_character_ else paste(deparse(d), collapse = " ")
    }, character(1), USE.NAMES = FALSE))
  }

  help_title <- function(name) {
    parts <- strsplit(name, ":::?")[[1]]
    topic <- parts[length(parts)]
    found <- tryCatch(
      if (length(parts) == 2) utils::help(topic, package = (parts[1])) else utils::help(topic),
      error = function(e) character()
    )
    if (length(found) == 0) return(NA_character_)
    tryCatch(tools:::.Rd_get_metadata(utils:::.getHelpFile(found[1]), "title"), error = function(e) NA_character_)
  }

  # R's own completions for `token`, inside a call to `call` when there is one, so its arguments come too.
  complete <- function(namespace, token, call) in_cell(namespace, function() {
    has_call <- !is.null(call) && nzchar(call)
    if (!grepl(token_pattern, token) || (has_call && !grepl(name_pattern, call))) return(NULL)
    line <- if (has_call) paste0(call, "(", token) else token
    utils:::.assignLinebuffer(line)
    utils:::.assignEnd(nchar(line))
    guessed <- utils:::.guessTokenFromLine()
    utils:::.completeToken()
    list(token = guessed, items = as.character(utils:::.retrieveCompletions()))
  })

  signature <- function(namespace, name, call = NULL) in_cell(namespace, function() {
    f <- find_name(name)
    if (is.function(f)) parameters(f) else NULL
  })

  hover <- function(namespace, name, call = NULL) in_cell(namespace, function() {
    x <- find_name(name)
    if (is.null(x)) return(NULL)
    if (is.function(x)) return(c(parameters(x), list(title = help_title(name))))
    list(summary = paste(utils::capture.output(utils::str(x, max.level = 1, list.len = 8, vec.len = 3)), collapse = "\n"))
  })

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
    if (is.raw(x)) return(list(t = "bytes", v = as.integer(x)))
    # webR converts both NA and NaN to null, so keep NaN's positions before that conversion.
    if (is.numeric(x)) return(list(t = "num", v = as.double(x), nan = which(is.nan(x))))
    if (is.character(x)) return(list(t = "chr", v = as.vector(x)))
    list(t = "r")
  }

  # Row names other than the default `1..n` lead as a `rowname` column in displays and shared data
  # alike, so a reader sees which row is which. Only shared data carries matrix dimensions.
  to_js <- function(x, depth = 0, purpose = "display") {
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
      columns <- unname(lapply(x, function(column) {
        if (!is.null(dim(column))) {
          if (identical(purpose, "display")) return(list(t = "r"))
          return(to_js(column, depth = depth + 1, purpose = purpose))
        }
        if (is.list(column) && (is.null(attr(column, "class")) || identical(class(column), "AsIs"))) {
          return(list(t = "array", values = unname(lapply(column, to_js, depth = depth + 1, purpose = purpose))))
        }
        if (is.atomic(column) || is.factor(column)) vec(column) else list(t = "r")
      }))
      column_names <- names(x)
      labels <- row.names(x)
      if (!identical(labels, as.character(seq_len(nrow(x))))) {
        column_names <- c("rowname", column_names)
        columns <- c(list(vec(labels)), columns)
      }
      return(list(t = "table", count = nrow(x), names = column_names, columns = columns))
    }
    # The dim attribute, never a class's dim method, as an rsplit's counts its rows and columns while
    # it holds four parts.
    dimensions <- attr(x, "dim", exact = TRUE)
    if (identical(purpose, "shared") && !is.null(dimensions)) {
      if (depth + length(dimensions) > max_depth) return(list(t = "r"))
      encode_axis <- function(axis, offset, stride) {
        # Keep atomic rows packed, rather than allocating a tagged list for every matrix element.
        if (axis == length(dimensions) && is.atomic(x) && !is.raw(x)) {
          values <- x[offset + 1L + (seq_len(dimensions[[axis]]) - 1L) * stride]
          encoded <- vec(values)
          encoded$shape <- "array"
          return(encoded)
        }
        values <- lapply(seq_len(dimensions[[axis]]), function(position) {
          index <- offset + (position - 1L) * stride
          if (axis < length(dimensions)) {
            return(encode_axis(axis + 1L, index, stride * dimensions[[axis]]))
          }
          value <- if (is.list(x)) x[[index + 1L]] else x[index + 1L]
          if (is.atomic(x)) return(vec(value))
          to_js(value, depth = depth + length(dimensions), purpose = purpose)
        })
        list(t = "array", values = unname(values))
      }
      return(encode_axis(1L, 0L, 1L))
    }
    if (is.raw(x)) return(vec(x))
    if (is.factor(x) || (is.atomic(x) && is.null(attr(x, "class")))) {
      if (!is.null(names(x)) && !is.factor(x)) {
        return(list(t = "named", names = names(x), value = vec(unname(x))))
      }
      return(vec(x))
    }
    if (inherits(x, c("Date", "POSIXct"))) return(vec(x))
    # A vector a package classes as text or numbers, as glue's strings are, crosses as what it holds.
    if (is.atomic(x) && inherits(x, c("character", "numeric", "integer", "logical"))) {
      return(to_js(unclass(x), depth, purpose))
    }
    if (is.list(x) && is.null(attr(x, "class"))) {
      values <- unname(lapply(x, to_js, depth = depth + 1, purpose = purpose))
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

  is_select_mode <- function(select) {
    is.character(select) && length(select) == 1L && !is.na(select) && select %in% c("one", "many")
  }

  # A value as R prints it, so a refusal names what the author typed.
  given_text <- function(value) paste(deparse(value), collapse = " ")

  table_input <- function(data, select = NULL, key = NULL) {
    if (!isTRUE(reader$active)) {
      stop("table must be called while its cell body is running.", call. = FALSE)
    }
    refuse_face("table")
    # A key names the rows a reader picks, so it needs select too.
    if ((!is.null(select) || !is.null(key)) && !is_select_mode(select)) {
      stop(sprintf("select takes \"one\" or \"many\", not %s.", given_text(select)), call. = FALSE)
    }
    if (!is.null(key) && (!is.character(key) || length(key) != 1L || is.na(key))) {
      stop(sprintf("key names a column, as a string, not %s.", given_text(key)), call. = FALSE)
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
  value_control <- function(kind, options, lists = character(), reword = identity, chart = NULL) {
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
    if (!is.null(chart)) {
      table_bridge$chart_figure <- to_js(chart$figure)
      table_bridge$chart_rows <- to_js(chart$rows)
      table_bridge$chart_source <- to_js(chart$source)
    }
    made <- run_table_bridge("control")
    if (!is.null(made[["refusal"]])) stop(reword(made[["refusal"]]), call. = FALSE)
    count_control(label)
    record <- list(kind = kind, id = control_id, options = given)
    if (!is.null(chart)) record$source <- chart$source
    reader$value_records <- c(reader$value_records, list(record))
    if (!is.null(chart)) return(made[["value"]])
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
    if (identical(start[["kind"]], "chartPick")) return(value)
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

  # A chart's shape, in inches, as svg() and ggsave() take it. The page scales it to the figure's width.
  svg_width <- 7
  svg_height <- 4.5
  points_per_inch <- 72
  plotly_default_margin <- list(b = 40, l = 60, t = 25, r = 10)
  # Margin text where R's own devices put it: the canvas device sets it a tenth of a line lower, which
  # pushes a base plot's axis title out of a short chart.
  r_line_bias <- 0.2
  # The page's chart colors, which the lane sets as R starts.
  category_colors <- character()
  sequential_colors <- character()

  native_chart_caps <- NULL
  # @sideEffect Fixes worker-supplied limits before a notebook body can draw.
  configure_native_chart_caps <- function(mark_count, mark_lines, marks_text_length, text_length, control_label_length, pick_band_count, pick_metadata_length) {
    if (!is.null(native_chart_caps)) {
      stop("Native chart caps are already configured.", call. = FALSE)
    }
    caps <- c(mark_count, mark_lines, marks_text_length, text_length, control_label_length, pick_band_count, pick_metadata_length)
    if (length(caps) != 7L || any(!is.finite(caps)) || any(caps < 1) || any(caps != floor(caps))) {
      stop("Native chart caps must be positive integers.", call. = FALSE)
    }
    native_chart_caps <<- list(count = mark_count, lines = mark_lines, text = marks_text_length,
      line = text_length, label = control_label_length, bands = pick_band_count, metadata = pick_metadata_length)
    invisible(NULL)
  }
  read_native_chart_caps <- function() {
    if (is.null(native_chart_caps)) {
      stop("Native chart caps are not configured.", call. = FALSE)
    }
    native_chart_caps
  }

  native_axis_capture <- NULL
  # @sideEffect Keeps the classes that base graphics drops when it formats an axis.
  note_native_axis <- function(side, x) {
    found <- native_axis_capture
    if (is.null(found) || grDevices::dev.cur() != found$device || found$plots > 1) {
      return(invisible(NULL))
    }
    key <- as.character(side)
    if (is.null(found$classes[[key]])) {
      found$classes[[key]] <- class(x)[1]
    }
    invisible(NULL)
  }

  native_base_panel <- function() {
    list(usr = graphics::par("usr"), xlog = graphics::par("xlog"), ylog = graphics::par("ylog"),
      x = graphics::grconvertX(c(0, 1), "npc", "device"),
      y = graphics::grconvertY(c(0, 1), "npc", "device"))
  }

  # @sideEffect Traces Axis only while the owned plot is evaluated.
  start_native_axis_capture <- function(device) {
    found <- new.env(parent = emptyenv())
    found$device <- device
    found$panel <- NULL
    found$classes <- list()
    found$plots <- 0L
    hook <- function() {
      if (!isTRUE(plain$is_helper) && identical(plain$device, device) &&
          (found$plots > 0L || !is.null(plain$value))) {
        found$has_extra <- TRUE
      }
      if (grDevices::dev.cur() != device) {
        return(invisible(NULL))
      }
      found$plots <- found$plots + 1L
      if (found$plots == 2L) {
        found$panel <- native_base_panel()
      }
    }
    setHook("before.plot.new", hook)
    native_axis_capture <<- found
    tryCatch(
      suppressMessages(trace("Axis", tracer = quote(.typerion$note_native_axis(side, x)), print = FALSE, where = baseenv())),
      error = function(e) {
        setHook("before.plot.new", Filter(function(other) !identical(other, hook), getHook("before.plot.new")), "replace")
        native_axis_capture <<- NULL
        stop(e)
      }
    )
    found$stop <- function() {
      tryCatch({
        setHook("before.plot.new", Filter(function(other) !identical(other, hook), getHook("before.plot.new")), "replace")
        suppressMessages(untrace("Axis", where = baseenv()))
      }, finally = {
        native_axis_capture <<- NULL
      })
    }
    found
  }

  native_time_unit <- function(class_name) {
    if (identical(class_name, "Date")) 86400000 else if (class_name %in% c("POSIXct", "POSIXt")) 1000 else 1
  }

  native_axis <- function(from, title, log = FALSE, unit = 1, categories = NULL, positions = NULL) {
    list(from = from, title = title, scale = if (log) "log" else "linear", unit = unit,
      categories = categories, positions = positions)
  }

  native_calls <- function(recorded, name) {
    Filter(function(entry) tryCatch(identical(entry[[2]][[1]]$name, name), error = function(e) FALSE), recorded[[1]])
  }

  native_base_read <- function(recorded, capture) {
    panel <- if (is.null(capture$panel)) native_base_panel() else capture$panel
    titles <- native_calls(recorded, "C_title")
    title_of <- function(index, fallback) {
      words <- if (length(titles)) label_text(titles[[1]][[2]][[index + 1]]) else NULL
      if (is.null(words)) fallback else words
    }
    axes <- native_calls(recorded, "C_axis")
    read_axis <- function(side, ends, log, title) {
      class_name <- capture$classes[[as.character(side)]]
      unit <- native_time_unit(if (is.null(class_name)) "" else class_name)
      drawn <- Filter(function(entry) identical(as.integer(entry[[2]][[2]]), as.integer(side)), axes)
      labels <- if (length(drawn)) drawn[[1]][[2]][[4]] else NULL
      if (unit == 1 && is.character(labels) && length(labels)) {
        return(native_axis(ends, title, log, unit, labels, as.numeric(drawn[[1]][[2]][[3]])))
      }
      native_axis(ends, title, log, unit)
    }
    list(x = panel$x, y = panel$y, axes = list(
      x = read_axis(1, panel$usr[1:2], panel$xlog, title_of(3, "x")),
      y = read_axis(2, panel$usr[3:4], panel$ylog, title_of(4, "y"))))
  }

  # @sideEffect Reads the saved grid viewport of each ggplot panel.
  native_ggplot_read <- function(value, height) {
    if ((!inherits(value$coordinates, "CoordCartesian") || inherits(value$coordinates, "CoordFlip")) &&
        !inherits(value$coordinates, "CoordSf")) {
      stop("This chart's coordinates cannot be read as two plotted axes. Use chart without pick to draw it.", call. = FALSE)
    }
    built <- ggplot2::ggplot_build(value)
    tree <- paste(utils::capture.output(print(grid::current.vpTree())), collapse = " ")
    names <- unique(regmatches(tree, gregexpr("panel[-.0-9]*[0-9]", tree))[[1]])
    if (!length(names)) stop("This chart's drawn panels cannot be read.", call. = FALSE)
    corners <- function(name) {
      grid::seekViewport(name)
      on.exit(grid::upViewport(0), add = TRUE)
      at <- grid::deviceLoc(grid::unit(c(0, 1), "npc"), grid::unit(c(0, 1), "npc"))
      list(x = as.numeric(at$x) * points_per_inch,
        y = round(height * points_per_inch) - as.numeric(at$y) * points_per_inch)
    }
    layout <- built$layout$layout
    places <- suppressWarnings(t(vapply(strsplit(sub("^[^.]*[.]", "", names), "-"),
      function(parts) as.integer(parts[1:2]), integer(2))))
    boxes <- if (anyNA(places)) {
      list(corners(names[[1]]))
    } else {
      rows <- match(places[, 1], sort(unique(places[, 1])))
      columns <- match(places[, 2], sort(unique(places[, 2])))
      lapply(seq_len(nrow(layout)), function(index) {
        at <- which(rows == layout$ROW[[index]] & columns == layout$COL[[index]])
        if (length(at) != 1) stop("This chart's facet has no single drawn panel.", call. = FALSE)
        corners(names[[at]])
      })
    }
    if (length(boxes) != nrow(layout)) stop("This chart's facets cannot be matched to their panels.", call. = FALSE)
    panels <- lapply(seq_along(boxes), function(index) {
      panel <- boxes[[index]]
      panel$axes <- list(x = native_ggplot_axis(value, built, index, "x"),
        y = native_ggplot_axis(value, built, index, "y"))
      panel
    })
    first <- panels[[1]]
    list(x = first$x, y = first$y, axes = first$axes, by_panel = panels, built = built)
  }

  native_ggplot_axis <- function(value, built, index, channel) {
    if (inherits(value$coordinates, "CoordSf")) {
      return(native_axis(built$layout$panel_params[[index]][[paste0(channel, "_range")]], channel))
    }
    side <- built$layout$panel_params[[index]][[channel]]
    title <- label_text(built$plot$labels[[channel]])
    if (is.null(title)) title <- channel
    from <- side$continuous_range
    if (side$is_discrete()) {
      categories <- as.character(side$get_limits())
      return(native_axis(from, title, categories = categories, positions = seq_along(categories)))
    }
    scale_index <- built$layout$layout[[paste0("SCALE_", toupper(channel))]][[index]]
    scale <- built$layout[[paste0("panel_scales_", channel)]][[scale_index]]
    transform <- tryCatch(scale$get_transformation()$name,
      error = function(error) tryCatch(scale$trans$name, error = function(error) "identity"))
    if (!transform %in% c("identity", "date", "time", "log-10")) {
      stop("A chart pick supports linear, logarithmic or categorical axes. Use chart without pick to draw this transformation.", call. = FALSE)
    }
    unit <- if (inherits(scale, "ScaleContinuousDate")) native_time_unit("Date") else
      if (inherits(scale, "ScaleContinuousDatetime")) native_time_unit("POSIXct") else 1
    axis <- native_axis(from, title, log = identical(transform, "log-10"), unit = unit)
    if (length(value$layers)) {
      layer <- value$layers[[1]]
      data <- built$data[[1]]
      data <- data[data$PANEL == built$layout$layout$PANEL[[index]], , drop = FALSE]
      starts <- data[[paste0(channel, "min")]]
      ends <- data[[paste0(channel, "max")]]
      if (inherits(layer$stat, "StatBin") && !is.null(starts) && !is.null(ends) && identical(axis$scale, "linear")) {
        axis$bins <- sort(unique(c(starts, ends)))
        axis$closed <- if (identical(layer$stat_params$closed, "left")) "start" else "end"
      }
    }
    axis
  }

  # @sideEffect Temporarily focuses each drawn lattice panel to read its device coordinates.
  native_lattice_read <- function(value, height) {
    layout <- lattice::trellis.currentLayout("panel")
    places <- which(layout > 0, arr.ind = TRUE)
    places <- places[order(layout[places]), , drop = FALSE]
    read_place <- function(row, column) {
      lattice::trellis.focus("panel", column, row, highlight = FALSE)
      on.exit(lattice::trellis.unfocus(), add = TRUE)
      corners <- grid::deviceLoc(grid::unit(c(0, 1), "npc"), grid::unit(c(0, 1), "npc"))
      list(limits = lattice::current.panel.limits(),
        x = as.numeric(corners$x) * points_per_inch,
        y = round(height * points_per_inch) - as.numeric(corners$y) * points_per_inch)
    }
    panels <- lapply(seq_len(nrow(places)), function(index) read_place(places[index, 1], places[index, 2]))
    read_axis <- function(panel, channel) {
      ends <- panel$limits[[paste0(channel, "lim")]]
      stated <- value[[paste0(channel, ".limits")]]
      title <- label_text(value[[paste0(channel, "lab")]])
      if (is.null(title)) title <- channel
      if (is.character(stated)) return(native_axis(ends, title, categories = stated, positions = seq_along(stated)))
      base <- value[[paste0(channel, ".scales")]]$log
      is_log <- isTRUE(base) || (is.numeric(base) && length(base) == 1 && is.finite(base) && base > 0 && base != 1)
      if (is_log) {
        if (isTRUE(base)) base <- 10
        ends <- ends * log10(base)
      }
      native_axis(ends, title, log = is_log, unit = native_time_unit(class(stated)[1]))
    }
    panels <- lapply(panels, function(panel) {
      panel$axes <- list(x = read_axis(panel, "x"), y = read_axis(panel, "y"))
      panel
    })
    first <- panels[[1]]
    list(x = first$x, y = first$y, axes = first$axes, by_panel = panels)
  }

  native_range_map <- function(read, channels, points) {
    box_of <- function(panel) {
      box <- list(left = min(panel$x), top = min(panel$y), width = abs(diff(panel$x)), height = abs(diff(panel$y)))
      if (any(!is.finite(unlist(box))) || box$width <= 0 || box$height <= 0) {
        stop("A chart pick needs finite positive panel geometry.", call. = FALSE)
      }
      box
    }
    caps <- read_native_chart_caps()
    # Only the picked channels must match. A free y scale still shares an x pick.
    matching <- which(vapply(read$by_panel, function(panel) {
      identical(panel$axes[channels], read$axes[channels])
    }, logical(1)))
    others <- read$by_panel[setdiff(matching, 1L)]
    if (length(others) > caps$bands) stop("This chart has too many panels to pick.", call. = FALSE)
    map <- list(box = box_of(read))
    if (length(others)) map$panels <- lapply(others, box_of)
    axes <- lapply(channels, function(channel) {
      axis <- read$axes[[channel]]
      if (native_utf16_length(axis$title) > caps$label) {
        stop("A chart pick axis title exceeds the control label limit.", call. = FALSE)
      }
      map[[channel]] <<- native_svg_axis_map(axis, read[[channel]])
      values <- points[[channel]]
      if (!is.null(points$panel)) values <- values[points$panel %in% matching]
      native_pick_axis(axis, channel, values)
    })
    list(map = map, axes = unname(axes))
  }

  native_svg_axis_map <- function(axis, ends) {
    at <- function(position) ends[1] + (position - axis$from[1]) / diff(axis$from) * diff(ends)
    if (!is.null(axis$categories)) {
      caps <- read_native_chart_caps()
      if (length(axis$categories) > caps$bands ||
          sum(vapply(axis$categories, native_utf16_length, numeric(1))) > caps$metadata) {
        stop("A chart pick category axis exceeds the metadata limit.", call. = FALSE)
      }
      half <- if (length(axis$positions) > 1) min(diff(sort(axis$positions))) / 2 else 0.5
      bands <- lapply(seq_along(axis$categories), function(index) {
        list(category = axis$categories[[index]],
          start = at(axis$positions[[index]] - half), end = at(axis$positions[[index]] + half))
      })
      return(list(kind = "bands", bands = unname(bands)))
    }
    domain <- if (identical(axis$scale, "log")) 10^axis$from else axis$from
    map <- list(kind = "continuous", domain = unname(as.list(domain * axis$unit)),
      range = unname(as.list(ends)), scale = axis$scale)
    if (!is.null(axis$bins)) {
      if (length(axis$bins) > read_native_chart_caps()$metadata) {
        stop("A chart pick bin axis exceeds the metadata limit.", call. = FALSE)
      }
      map$bins <- list(edges = unname(as.list(axis$bins * axis$unit)), closed = axis$closed)
    }
    map
  }

  # A library pads a drawn grid by a hair past its data, as ggplot2's hexagons start 1e-6 below a
  # round bound. An end within a millionth of the axis from a round number is that number.
  native_clean_extent <- function(extent) {
    span <- diff(extent)
    if (!is.finite(span) || span <= 0) {
      return(extent)
    }
    snapped <- round(extent, 3 - floor(log10(span)))
    # Adding zero turns a snapped -0 into 0, which reads as zero.
    ifelse(abs(extent - snapped) <= span * 1e-6, snapped + 0, extent)
  }

  native_pick_axis <- function(axis, channel, values) {
    if (!is.null(axis$categories)) {
      return(list(channel = channel, kind = "category", title = axis$title,
        categories = unname(as.list(axis$categories)), isOrdered = FALSE))
    }
    domain <- if (identical(axis$scale, "log")) 10^axis$from else axis$from
    values <- as.numeric(values)
    values <- values[is.finite(values)]
    extent <- sort((if (length(values)) range(values) else domain) * axis$unit)
    if (axis$unit == 1) {
      extent <- native_clean_extent(extent)
      result <- list(channel = channel, kind = "number", title = axis$title, extent = unname(as.list(extent)))
      if (!is.null(axis$bins)) {
        result$extent <- unname(as.list(native_clean_extent(range(axis$bins))))
        result$bins <- list(edges = unname(as.list(axis$bins)), closed = axis$closed)
      }
      return(result)
    }
    list(channel = channel, kind = "time", title = axis$title, extent = unname(as.list(round(extent))),
      isDays = axis$unit == native_time_unit("Date"))
  }

  # @sideEffect Registers native ranges with the existing Pick transport.
  native_range_pick <- function(data) {
    normalize <- function(value) {
      if (identical(value$kind, "xy")) {
        value$x <- normalize(value$x)
        value$y <- normalize(value$y)
      } else if (identical(value$kind, "axis")) {
        if (!is.null(value$axis$extent)) value$axis$extent <- unlist(value$axis$extent, use.names = FALSE)
        if (!is.null(value$axis$categories)) value$axis$categories <- unlist(value$axis$categories, use.names = FALSE)
        if (!is.null(value$part$range)) value$part$range <- unlist(value$part$range, use.names = FALSE)
        if (!is.null(value$part$categories)) value$part$categories <- unlist(value$part$categories, use.names = FALSE)
      }
      value
    }
    pick_value(normalize(data))
  }

  native_base_points <- function(recorded, axes) {
    plotted <- native_calls(recorded, "C_plotXY")
    if (length(plotted)) return(list(x = plotted[[1]][[2]][[2]]$x, y = plotted[[1]][[2]][[2]]$y))
    bars <- native_calls(recorded, "C_rect")
    if (!length(bars)) return(NULL)
    edges <- lapply(bars[[1]][[2]][2:5], as.numeric)
    count <- max(lengths(edges))
    left <- rep_len(edges[[1]], count)
    bottom <- rep_len(edges[[2]], count)
    right <- rep_len(edges[[3]], count)
    top <- rep_len(edges[[4]], count)
    box <- list(left = pmin(left, right), top = pmax(bottom, top), right = pmax(left, right), bottom = pmin(bottom, top))
    horizontal <- if (xor(is.null(axes$x$categories), is.null(axes$y$categories))) {
      !is.null(axes$y$categories)
    } else {
      length(unique(left)) == 1 && length(unique(bottom)) > 1
    }
    if (horizontal) return(list(x = right, y = (bottom + top) / 2, box = box))
    list(x = (left + right) / 2, y = top, box = box)
  }

  native_lattice_points <- function(value, read) {
    panel <- value$panel
    bar <- identical(panel, "panel.barchart") || identical(panel, lattice::panel.barchart)
    xy <- identical(panel, "panel.xyplot") || identical(panel, lattice::panel.xyplot)
    if (!bar && !xy) return(NULL)
    args <- value$panel.args[[1]]
    common <- value$panel.args.common
    if (bar && (!is.null(common$groups) || !is.null(args$groups))) return(NULL)
    points <- list(x = as.numeric(args$x), y = as.numeric(args$y))
    for (channel in c("x", "y")) {
      base <- value[[paste0(channel, ".scales")]]$log
      if (identical(read$axes[[channel]]$scale, "log")) {
        if (isTRUE(base)) base <- 10
        points[[channel]] <- base^points[[channel]]
      }
    }
    if (!bar) return(points)
    ratio <- if (is.null(common$box.ratio)) 2 else common$box.ratio
    half <- ratio / (1 + ratio) / 2
    if (!isFALSE(common$horizontal)) {
      origin <- if (is.null(common$origin)) read$axes$x$from[1] else common$origin
      points$box <- list(left = pmin(origin, points$x), top = points$y + half, right = pmax(origin, points$x), bottom = points$y - half)
    } else {
      origin <- if (is.null(common$origin)) read$axes$y$from[1] else common$origin
      points$box <- list(left = points$x - half, top = pmax(origin, points$y), right = points$x + half, bottom = pmin(origin, points$y))
    }
    points
  }

  native_ggplot_points <- function(value, read) {
    if (!length(read$built$data) || !length(value$layers)) return(NULL)
    layer <- read$built$data[[1]]
    is_rect <- identical(class(value$layers[[1]]$geom)[[1]], "GeomRect") &&
      inherits(value$layers[[1]]$stat, "StatIdentity") &&
      all(c("xmin", "xmax", "ymin", "ymax") %in% names(layer))
    data <- NULL
    if (is_rect) {
      data <- value$layers[[1]]$data
      if (!is.data.frame(data)) data <- value$data
      if (!is.data.frame(data) || nrow(data) != nrow(layer)) return(NULL)
      # Rectangle bounds are computed positions. Their authored rows carry the meaningful values.
      layer$x <- (layer$xmin + layer$xmax) / 2
      layer$y <- (layer$ymin + layer$ymax) / 2
    }
    is_box <- inherits(value$layers[[1]]$geom, "GeomBoxplot") &&
      all(c("lower", "middle", "upper", "ymin", "ymax") %in% names(layer))
    is_violin <- inherits(value$layers[[1]]$geom, "GeomViolin")
    if (is_box) layer$y <- layer$middle
    if (is_violin && nrow(layer)) {
      # Group numbers repeat across facets, whose spans and density peaks remain independent.
      keys <- paste(layer$PANEL, layer$group)
      groups <- split(seq_len(nrow(layer)), factor(keys, levels = unique(keys)))
      low <- vapply(groups, function(indices) min(layer$y[indices]), numeric(1))
      high <- vapply(groups, function(indices) max(layer$y[indices]), numeric(1))
      width <- vapply(groups, function(indices) max(layer$violinwidth[indices]), numeric(1))
      peaks <- vapply(groups, function(indices) indices[[which.max(layer$density[indices])]], integer(1))
      layer <- layer[peaks, , drop = FALSE]
    }
    if (is.null(layer$x) || is.null(layer$y)) return(NULL)
    panels <- as.integer(layer$PANEL)
    if (anyNA(panels) || any(panels < 1 | panels > length(read$by_panel))) return(NULL)
    values <- function(channel, data) {
      unname(vapply(seq_along(data), function(index) {
        axis <- read$by_panel[[panels[[index]]]]$axes[[channel]]
        at <- as.numeric(data[[index]])
        if (identical(axis$scale, "log")) 10^at else at
      }, numeric(1)))
    }
    points <- list(x = values("x", layer$x), y = values("y", layer$y), panel = panels)
    if (is_rect) {
      points$data <- lapply(data, function(column) if (is.factor(column)) as.character(column) else column)
    }
    layout <- read$built$layout$layout
    facets <- setdiff(names(layout), c("PANEL", "ROW", "COL", "SCALE_X", "SCALE_Y", "AXIS_X", "AXIS_Y", "COORD"))
    points$facets <- stats::setNames(lapply(facets, function(name) as.character(layout[[name]][panels])), facets)
    if (is_box) {
      points$summary <- stats::setNames(lapply(layer[c("ymax", "upper", "middle", "lower", "ymin")],
        function(data) values("y", data)), paste(c("Max", "Q3", "Median", "Q1", "Min"), "of", read$axes$y$title))
      points$box <- list(left = values("x", layer$xmin), top = values("y", layer$upper),
        right = values("x", layer$xmax), bottom = values("y", layer$lower))
      return(points)
    }
    if (is_violin && nrow(layer)) {
      half <- (layer$xmax - layer$xmin) * width / 2
      points$y_span <- list(from = values("y", low), to = values("y", high))
      points$box <- list(left = values("x", layer$x - half), top = points$y_span$to,
        right = values("x", layer$x + half), bottom = points$y_span$from)
      return(points)
    }
    if (all(c("xmin", "xmax", "ymin", "ymax") %in% names(layer))) {
      points$box <- list(left = values("x", layer$xmin), top = values("y", layer$ymax),
        right = values("x", layer$xmax), bottom = values("y", layer$ymin))
      if (inherits(value$layers[[1]]$stat, "StatBin")) {
        points$spans <- list(from = values("x", layer$xmin), to = values("x", layer$xmax))
      }
    }
    points
  }

  native_utf16_length <- function(text) {
    length(iconv(text, from = "UTF-8", to = "UTF-16LE", toRaw = TRUE)[[1]]) / 2
  }

  native_bounded_error <- function(message) {
    cap <- read_native_chart_caps()$line
    if (native_utf16_length(message) <= cap) {
      return(message)
    }
    chars <- strsplit(message, "", fixed = TRUE)[[1]]
    lengths <- vapply(chars, native_utf16_length, numeric(1))
    paste0(chars[cumsum(lengths) <= cap], collapse = "")
  }

  native_legend_map <- function(value, read) {
    if (!inherits(value, "ggplot")) {
      stop("pick = 'color' reads a ggplot2 legend. Use ggplot2, or pick = 'x' or 'y' for this chart.", call. = FALSE)
    }
    for (aesthetic in c("colour", "fill")) {
      scale <- read$built$plot$scales$get_scales(aesthetic)
      if (is.null(scale) || !scale$is_discrete()) {
        next
      }
      breaks <- scale$get_breaks()
      if (!length(breaks)) {
        next
      }
      categories <- unname(as.list(as.character(breaks)))
      colors <- unname(as.list(grDevices::rgb(t(grDevices::col2rgb(scale$map(breaks))), maxColorValue = 255)))
      title <- label_text(scale$name)
      if (is.null(title)) {
        title <- label_text(read$built$plot$labels[[aesthetic]])
      }
      if (is.null(title)) {
        title <- aesthetic
      }
      map <- native_range_map(read, character(), NULL)$map
      # A distribution spans the plot's height, so crossing its x band selects the group.
      is_across <- any(vapply(value$layers, function(layer) inherits(layer$geom, c("GeomViolin", "GeomBoxplot")), logical(1)))
      map$legend <- list(categories = categories, colors = colors, extent = if (is_across) "across" else "box")
      return(list(map = map, axes = list(list(channel = "color", kind = "category", title = title,
        categories = categories, isOrdered = FALSE, colors = colors))))
    }
    stop("pick = 'color' needs named groups. Map a column with aes(fill = group) or aes(colour = group), or use pick = 'x' or 'y'.", call. = FALSE)
  }

  # Each country's pick names its data row, not its projected coordinates.
  native_map_drawn <- function(value, height) {
    if (length(value$layers) != 1L || !inherits(value$layers[[1]]$geom, "GeomSf")) {
      stop("A map pick needs one geom_sf layer with one shape per data row.", call. = FALSE)
    }
    read <- native_ggplot_read(value, height)
    if (length(read$by_panel) != 1L) stop("A map pick needs one panel.", call. = FALSE)
    layer <- read$built$data[[1]]
    data <- value$layers[[1]]$data
    if (!is.data.frame(data)) data <- value$data
    if (!inherits(data, "sf") || nrow(data) != nrow(layer)) {
      stop("A map pick needs one shape per sf data row.", call. = FALSE)
    }
    data <- sf::st_drop_geometry(data)
    caps <- read_native_chart_caps()
    if (nrow(data) > caps$count) stop("This map has too many shapes to pick.", call. = FALSE)
    params <- read$built$layout$panel_params[[1]]
    shapes <- sf::st_zm(layer$geometry)
    if (!is.null(params$crs) && !is.na(sf::st_crs(shapes))) shapes <- sf::st_transform(shapes, params$crs)
    inside <- sf::st_coordinates(suppressWarnings(sf::st_point_on_surface(sf::st_make_valid(shapes))))
    at <- list(x = (inside[, 1] - params$x_range[1]) / diff(params$x_range),
      y = (inside[, 2] - params$y_range[1]) / diff(params$y_range))
    if (nrow(inside) != nrow(data) || any(!is.finite(unlist(at)))) {
      stop("This map has shapes that cannot be projected.", call. = FALSE)
    }
    rows <- lapply(seq_len(nrow(data)), function(index) as.list(data[index, , drop = FALSE]))
    marks <- lapply(seq_along(rows), function(index) list(
      x = read$x[1] + at$x[[index]] * diff(read$x),
      y = read$y[1] + at$y[[index]] * diff(read$y),
      lines = unname(as.list(paste0(names(data), ": ", vapply(rows[[index]], as.character, character(1)))))))
    columns <- lapply(names(data), function(name) {
      column <- data[[name]]
      type <- native_column_kind(column)
      list(name = name, type = type, hasBlank = anyNA(column))
    })
    list(data = data, rows = rows, columnTypes = columns, marks = marks)
  }

  # @sideEffect Reads the drawn polar panel to place each slice's pick inside its shape.
  native_polar_drawn <- function(value, height) {
    built <- ggplot2::ggplot_build(value)
    if (length(built$data) != 1L || nrow(built$layout$layout) != 1L ||
        !all(c("xmin", "xmax", "ymin", "ymax") %in% names(built$data[[1]]))) {
      stop("A polar pick needs one bar layer in one panel. Use geom_col() with coord_polar().", call. = FALSE)
    }
    layer <- built$data[[1]]
    count <- nrow(layer)
    if (!count || count > read_native_chart_caps()$count) {
      stop("This polar chart has no readable slices within the mark limit.", call. = FALSE)
    }
    params <- built$layout$panel_params[[1]]
    at <- built$layout$coord$transform(data.frame(x = (layer$xmin + layer$xmax) / 2,
      y = (layer$ymin + layer$ymax) / 2), params)
    tree <- paste(utils::capture.output(print(grid::current.vpTree())), collapse = " ")
    panels <- unique(regmatches(tree, gregexpr("panel[-.0-9]*[0-9]", tree))[[1]])
    if (length(panels) != 1L) stop("This polar chart has no single drawn panel.", call. = FALSE)
    grid::seekViewport(panels[[1]])
    on.exit(grid::upViewport(0), add = TRUE)
    corners <- grid::deviceLoc(grid::unit(c(0, 1), "npc"), grid::unit(c(0, 1), "npc"))
    x <- as.numeric(corners$x) * points_per_inch
    y <- round(height * points_per_inch) - as.numeric(corners$y) * points_per_inch
    fill <- built$plot$scales$get_scales("fill")
    categories <- if (is.null(fill) || !fill$is_discrete()) as.character(layer$group) else
      as.character(fill$get_limits())[layer$group]
    mapping <- value$layers[[1]]$mapping$fill
    if (is.null(mapping)) mapping <- value$mapping$fill
    field <- if (is.null(mapping)) NULL else rlang::as_label(mapping)
    data <- value$layers[[1]]$data
    if (!is.data.frame(data)) data <- value$data
    found <- if (is.data.frame(data) && !is.null(field) && field %in% names(data) && nrow(data) == count)
      lapply(categories, function(category) which(as.character(data[[field]]) == category)) else list()
    if (length(found) == count && all(lengths(found) == 1L)) {
      data <- data[unlist(found), , drop = FALSE]
    } else {
      field <- label_text(built$plot$labels$fill)
      if (is.null(field)) field <- "fill"
      size <- label_text(built$plot$labels$y)
      if (is.null(size)) size <- "y"
      data <- stats::setNames(data.frame(categories, layer$ymax - layer$ymin), c(field, size))
    }
    if (anyDuplicated(names(data))) stop("This polar chart's data has duplicate column names.", call. = FALSE)
    rows <- lapply(seq_len(count), function(index) as.list(data[index, , drop = FALSE]))
    marks <- lapply(seq_len(count), function(index) list(
      x = x[1] + at$x[[index]] * diff(x), y = y[1] + at$y[[index]] * diff(y),
      lines = unname(as.list(paste0(names(data), ": ", vapply(rows[[index]], as.character, character(1)))))))
    columns <- lapply(names(data), function(name) {
      column <- data[[name]]
      type <- native_column_kind(column)
      list(name = name, type = type, hasBlank = anyNA(column))
    })
    list(data = data, rows = rows, columnTypes = columns, marks = marks, xField = field)
  }

  native_chart_drawn <- function(value, recorded, capture, height, channels = character()) {
    refusal <- "This chart's marks and data cannot be read for this plot."
    if (inherits(value, "recordedplot")) return(list(error = refusal))
    if (inherits(value, "ggplot")) {
      if (inherits(value$coordinates, "CoordSf")) {
        if (length(channels) && !all(channels %in% c("point", "points"))) {
          stop("A map picks shapes. Use pick = 'point' or 'points'.", call. = FALSE)
        }
        return(native_map_drawn(value, height))
      }
      if (inherits(value$coordinates, "CoordPolar")) {
        if (length(channels) && !all(channels %in% c("point", "points"))) {
          stop("A polar chart picks slices. Use pick = 'point' or 'points'.", call. = FALSE)
        }
        return(native_polar_drawn(value, height))
      }
      read <- native_ggplot_read(value, height)
      points <- native_ggplot_points(value, read)
    } else if (inherits(value, "trellis")) {
      read <- native_lattice_read(value, height)
      points <- native_lattice_points(value, read)
    } else {
      read <- native_base_read(recorded, capture)
      points <- native_base_points(recorded, read$axes)
    }
    result <- native_chart_data(read, points, refusal)
    if (length(channels) && !all(channels %in% c("point", "points"))) {
      range <- if (identical(channels, "color")) native_legend_map(value, read) else native_range_map(read, channels, points)
      result$pickMap <- range$map
      result$axes <- range$axes
    }
    result
  }

  native_chart_data <- function(read, points, refusal) {
    if (is.null(points)) return(list(error = refusal))
    if (length(points$x) != length(points$y)) return(list(error = refusal))
    value_titles <- if (is.null(points$summary)) read$axes$y$title else names(points$summary)
    titles <- if (is.null(points$data)) c(read$axes$x$title, value_titles, names(points$facets)) else names(points$data)
    if (any(vapply(titles, native_utf16_length, numeric(1)) > read_native_chart_caps()$line)) {
      return(list(error = "This chart's column names exceed the text limit."))
    }
    if (anyDuplicated(titles)) return(list(error = "This chart's data has duplicate column names."))
    word <- function(axis, at) {
      if (!is.null(axis$categories)) return(axis$categories[[which.min(abs(axis$positions - at))]])
      if (axis$unit == native_time_unit("Date")) return(as.Date(at, origin = "1970-01-01"))
      if (axis$unit == native_time_unit("POSIXct")) return(as.POSIXct(at, origin = "1970-01-01", tz = "UTC"))
      at
    }
    digits <- function(values) {
      values <- as.numeric(values)
      values <- values[is.finite(values)]
      if (!length(values)) return(6)
      spread <- diff(range(values))
      if (spread == 0) spread <- max(abs(values))
      if (spread == 0) return(0)
      min(6, max(0, -floor(log10(spread / 5))) + 1)
    }
    place <- function(axis, ends, at) {
      position <- if (identical(axis$scale, "log")) log10(at) else at
      ends[1] + (position - axis$from[1]) / diff(axis$from) * diff(ends)
    }
    caps <- read_native_chart_caps()
    count <- length(points$x)
    rows <- vector("list", count)
    marks <- if (count <= caps$count) vector("list", count) else NULL
    marks_error <- if (count > caps$count) "This chart has too many marks to show details." else NULL
    value_places <- if (is.null(points$summary)) digits(c(points$y, unlist(points$y_span))) else
      vapply(points$summary, digits, numeric(1))
    places <- if (is.null(points$data)) c(digits(points$x), value_places) else
      vapply(points$data, function(column) if (is.numeric(column)) digits(column) else 0, numeric(1))
    blanks <- rep(FALSE, length(titles))
    total <- 0
    for (index in seq_len(count)) {
      x <- as.numeric(points$x[[index]])
      y <- as.numeric(points$y[[index]])
      finite <- c(is.finite(x), is.finite(y))
      ends <- if (is.null(points$panel)) read else read$by_panel[[points$panel[[index]]]]
      axes <- if (is.null(ends$axes)) read$axes else ends$axes
      values <- if (is.null(points$data)) {
        list(if (finite[1]) word(axes$x, x) else NULL, if (finite[2]) word(axes$y, y) else NULL)
      } else {
        lapply(points$data, function(column) column[[index]])
      }
      if (!is.null(points$summary)) {
        values <- c(values[1], lapply(points$summary, function(column) {
          at <- column[[index]]
          if (is.finite(at)) word(axes$y, at) else NULL
        }))
      }
      if (!is.null(points$y_span)) {
        span <- c(points$y_span$from[[index]], points$y_span$to[[index]])
        said <- lapply(span, function(at) {
          item <- word(axes$y, at)
          if (is.numeric(item)) round(item, places[[2]]) else item
        })
        values[2] <- list(if (all(is.finite(span))) paste(said, collapse = " \u2013 ") else NULL)
      }
      if (!is.null(points$spans)) {
        span <- c(points$spans$from[[index]], points$spans$to[[index]])
        values[1] <- list(if (all(is.finite(span))) paste(word(axes$x, span[1]), "\u2013", word(axes$x, span[2])) else NULL)
      }
      if (is.null(points$data)) values <- c(values, lapply(points$facets, function(facet) facet[[index]]))
      blanks <- blanks | vapply(values, function(item) is.null(item) || is.na(item), logical(1))
      rows[[index]] <- stats::setNames(values, titles)
      if (!all(finite)) {
        marks_error <- "This chart has marks that cannot be projected."
        marks <- NULL
        next
      }
      if (!is.null(marks_error)) next
      said <- vapply(seq_along(values), function(i) {
        item <- values[[i]]
        if (is.null(item)) return("NA")
        if (inherits(item, "Date")) return(format(item, "%b %d, %Y"))
        if (inherits(item, "POSIXct")) return(format(item, "%Y-%m-%d %H:%M", tz = "UTC"))
        if (is.numeric(item)) return(as.character(round(item, places[[i]])))
        as.character(item)
      }, character(1))
      lines <- paste0(titles, ": ", said)
      lengths <- vapply(lines, native_utf16_length, numeric(1))
      total <- total + sum(lengths)
      if (length(lines) > caps$lines || any(lengths > caps$line) || total > caps$text) {
        marks_error <- "This chart's mark details exceed the text limit."
        marks <- NULL
        next
      }
      mark <- list(x = place(axes$x, ends$x, x), y = place(axes$y, ends$y, y), lines = unname(as.list(lines)))
      if (!is.null(points$box)) {
        box <- points$box
        corners <- c(place(axes$x, ends$x, box$left[[index]]), place(axes$y, ends$y, box$top[[index]]),
          place(axes$x, ends$x, box$right[[index]]), place(axes$y, ends$y, box$bottom[[index]]))
        mark$box <- unname(as.list(c(min(corners[c(1, 3)]), min(corners[c(2, 4)]), max(corners[c(1, 3)]), max(corners[c(2, 4)]))))
      }
      if (any(!is.finite(c(mark$x, mark$y, unlist(mark$box))))) {
        marks_error <- "This chart has marks that cannot be projected."
        marks <- NULL
        next
      }
      marks[[index]] <- mark
    }
    columns <- lapply(seq_along(titles), function(i) {
      if (!is.null(points$data)) {
        column <- points$data[[i]]
        type <- native_column_kind(column)
        return(list(name = titles[[i]], type = type, hasBlank = blanks[[i]]))
      }
      if (i > 1 + length(value_titles) || (i == 1 && !is.null(points$spans)) ||
          (i == 2 && !is.null(points$y_span))) {
        return(list(name = titles[[i]], type = "text", hasBlank = blanks[[i]]))
      }
      axis <- if (i == 1) read$axes$x else read$axes$y
      type <- "number"
      if (!is.null(axis$categories)) type <- "text"
      else if (axis$unit == native_time_unit("Date")) type <- "date"
      else if (axis$unit != 1) type <- "datetime"
      list(name = titles[[i]], type = type, hasBlank = blanks[[i]])
    })
    list(rows = unname(rows), columnTypes = unname(columns), marks = marks, marksError = marks_error)
  }

  # chart's name as an R author writes it, which each of its sentences calls it.
  chart_name <- "typerion::chart"

  shown <- new.env(parent = emptyenv())
  shown$chart <- NULL
  shown$svg <- NULL

  plain <- new.env(parent = emptyenv())
  plain$device <- NULL
  plain$is_helper <- FALSE

  # @sideEffect Opens the same SVG device for ordinary R drawing as the chart helper uses.
  start_plain_device <- function(width = svg_width, height = svg_height, ...) {
    refuse_face("chart")
    webr::eval_js("globalThis.typerionSvg.arm()")
    webr::canvas(width = round(width * points_per_inch), height = round(height * points_per_inch), bg = "transparent")
    graphics::par(ylbias = r_line_bias)
    grDevices::dev.control("enable")
    plain$device <- grDevices::dev.cur()
    plain$height <- height
    plain$capture <- start_native_axis_capture(plain$device)
    plain$value <- NULL
    invisible(NULL)
  }

  # @sideEffect Keeps the object that supplies a printed chart's data, labels and authored theme.
  prepare_plain_print <- function(value, frame) {
    if (isTRUE(plain$is_helper) || !inherits(value, c("ggplot", "trellis", "recordedplot", "htmlwidget"))) return(value)
    if (inherits(value, "htmlwidget")) {
      stop("This widget cannot draw through print(). Use typerion::chart() for a Plotly chart.", call. = FALSE)
    }
    if (is.null(plain$device) || !is.null(plain$value) || plain$capture$plots > 0L) {
      refuse_face("chart")
      start_plain_device()
    }
    plain$restore_ggplot <- use_ggplot_theme()
    plain$restore_lattice <- use_lattice_theme()
    if (inherits(value, "ggplot")) {
      value <- border_holed_regions(value)
      value$theme <- ggplot2::complete_theme(value$theme)
    }
    plain$value <- value
    plain$print_frame <- frame
    value
  }

  # @sideEffect Restores print-scoped themes without letting a nested print end the outer one's scope.
  finish_plain_print <- function(frame) {
    if (!identical(frame, plain$print_frame)) return(invisible(NULL))
    plain$print_frame <- NULL
    if (is.function(plain$restore_ggplot)) plain$restore_ggplot()
    if (is.function(plain$restore_lattice)) plain$restore_lattice()
    plain$restore_ggplot <- NULL
    plain$restore_lattice <- NULL
    invisible(NULL)
  }

  # @sideEffect Closes a cell's graphics device and restores its temporary theme, even after an error.
  stop_plain_device <- function() {
    if (is.null(plain$device)) return(invisible(NULL))
    device <- plain$device
    plain$device <- NULL
    tryCatch({
      plain$capture$stop()
      finish_plain_print(plain$print_frame)
    }, finally = {
      if (device %in% grDevices::dev.list()) grDevices::dev.off(device)
    })
    invisible(NULL)
  }

  # @sideEffect Publishes ordinary drawing through the helper's figure and chart-reader contract.
  finish_plain_plot <- function() {
    if (is.null(plain$device)) return(invisible(NULL))
    on.exit(stop_plain_device())
    if (!(plain$device %in% grDevices::dev.list())) {
      stop("The plot's graphics device was closed before its figure could be read. Leave it open, or use typerion::chart().", call. = FALSE)
    }
    grDevices::dev.set(plain$device)
    recorded <- grDevices::recordPlot()
    if (is.null(recorded[[1]])) {
      if (!is.null(plain$value)) {
        stop("The printed plot drew no figure. Use typerion::chart() with a supported base, lattice or ggplot2 plot.", call. = FALSE)
      }
      return(invisible(NULL))
    }
    drawn <- tryCatch(
      native_chart_drawn(plain$value, recorded, plain$capture, plain$height),
      error = function(error) list(error = paste0("This chart's details cannot be read: ", conditionMessage(error)))
    )
    publish_native_chart(plain$value, recorded, drawn)
  }

  # @sideEffect Installs cell-scoped capture without changing ordinary R visibility or print dispatch.
  start_plain_capture <- function() {
    previous <- options(device = start_plain_device)
    plain$is_helper <- FALSE
    plain$masks <- character()
    trace_print(baseenv())
    trace_print_masks()
    function() {
      tryCatch(stop_plain_device(), finally = {
        suppressMessages(untrace("print", where = baseenv()))
        for (name in intersect(plain$masks, search())) {
          suppressMessages(untrace("print", where = as.environment(name)))
        }
        plain$masks <- character()
        options(previous)
      })
    }
  }

  # @sideEffect Traces `print` in `where`, so a plot printed through it is drawn as the cell's chart.
  trace_print <- function(where) {
    suppressMessages(trace("print",
      tracer = quote(x <- .typerion$prepare_plain_print(x, environment())),
      exit = quote(.typerion$finish_plain_print(environment())), print = FALSE, where = where))
  }

  # An attached package's own `print`, such as the S4 generic Matrix exports, masks base's, and its
  # default method calls base's untraced original. Each one is traced too, as a package attaches.
  # @sideEffect Traces every `print` on the search path that masks base's.
  trace_print_masks <- function() {
    attached <- setdiff(grep("^package:", find("print"), value = TRUE), c("package:base", plain$masks))
    for (name in attached) {
      trace_print(as.environment(name))
      plain$masks <- c(plain$masks, name)
    }
  }

  # @sideEffect Enforces one display face across the native R view helpers.
  refuse_face <- function(asked) {
    if (!isTRUE(plain$is_helper)) finish_plain_plot()
    current <- if (!is.null(shown$chart)) "chart" else if (!is.null(shown$svg)) "svg" else
      if (isTRUE(table_bridge$active)) "table" else NULL
    if (is.null(current)) return(invisible(NULL))
    names <- c(chart = "a chart", table = "a table", svg = "an SVG")
    asked_name <- if (identical(asked, "svg")) "SVG" else asked
    which <- if (identical(current, asked)) "the second " else "the "
    stop(paste0("This cell already shows ", names[[current]], ". Put ", which, asked_name,
      " in its own cell."), call. = FALSE)
  }

  # @sideEffect Claims the current run's SVG face for the shared display renderer.
  svg_input <- function(markup) {
    if (!isTRUE(reader$active)) stop("svg must be called while its cell body is running.", call. = FALSE)
    refuse_face("svg")
    if (!is.character(markup) || length(markup) != 1L || is.na(markup) ||
        !grepl("^\\s*<svg(?:\\s|/?>)", markup, perl = TRUE)) {
      stop("svg takes the markup of an SVG document, starting with <svg>.", call. = FALSE)
    }
    shown$svg <- markup
    invisible(NULL)
  }

  # The plot is evaluated once on a graphics device, so base graphics and returned plots both work.
  chart_input <- function(plot, ..., alt = NULL, width = svg_width, height = svg_height, pick = NULL, label = NULL) {
    if (!isTRUE(reader$active)) {
      stop(paste(chart_name, "must be called while its cell body is running."), call. = FALSE)
    }
    refuse_chart_extras(as.list(substitute(list(...)))[-1])
    refuse_face("chart")
    if (!is.null(alt) && !(is.character(alt) && length(alt) == 1 && !is.na(alt))) {
      stop(paste0(chart_name, "'s alt must be one string, such as alt = \"Rainfall by month\"."), call. = FALSE)
    }
    if (!is.null(pick) && !(is.character(pick) && length(pick) == 1 && !is.na(pick) && pick %in% c("x", "y", "xy", "color", "point", "points"))) {
      stop("pick takes NULL, 'x', 'y', 'xy', 'color', 'point' or 'points'.", call. = FALSE)
    }
    if (!is.null(label) && !(is.character(label) && length(label) == 1 && !is.na(label))) {
      stop("A pick's label must be a string.", call. = FALSE)
    }
    if (is.null(pick) && !is.null(label)) stop("chart's label requires a pick.", call. = FALSE)
    # Publishing runs below the authored call, where its assignment's implicit label is no longer visible.
    if (!is.null(pick) && is.null(label) && identical(parent.frame(), reader$env) &&
        identical(sys.call(), reader$call)) {
      label <- reader$binding
    }
    channels <- if (is.null(pick)) character() else if (identical(pick, "xy")) c("x", "y") else pick
    if (!(is.numeric(width) && length(width) == 1 && width > 0 && is.numeric(height) && length(height) == 1 && height > 0)) {
      stop(paste0(chart_name, "'s width and height are inches, such as width = 7, height = 3."), call. = FALSE)
    }
    # webR's canvas device, drawing into Typerion's context, which writes the page as SVG with its words
    # as text, each measured in the font it draws in.
    webr::eval_js("globalThis.typerionSvg.arm()")
    webr::canvas(width = round(width * points_per_inch), height = round(height * points_per_inch), bg = "transparent")
    graphics::par(ylbias = r_line_bias)
    grDevices::dev.control("enable")
    device <- grDevices::dev.cur()
    restore_theme <- use_ggplot_theme()
    on.exit(restore_theme(), add = TRUE)
    is_outer_helper <- plain$is_helper
    plain$is_helper <- TRUE
    on.exit(plain$is_helper <- is_outer_helper, add = TRUE)
    restore_lattice <- function() NULL
    value <- NULL
    drawn <- NULL
    capture <- NULL
    recorded <- tryCatch({
      capture <- start_native_axis_capture(device)
      value <- withVisible(plot)$value
      if (is.list(value) && is.null(attr(value, "class")) &&
          any(c("mark", "layer", "concat", "hconcat", "vconcat", "facet", "repeat", "spec") %in% names(value)) &&
          any(c("data", "encoding") %in% names(value))) {
        if (!is.null(alt)) value$description <- alt
        table_bridge$chart_spec <- to_js(value)
        spec <- run_table_bridge("spec")
        if (!is.null(spec) && is.null(pick)) {
          shown$chart <- spec
          return(invisible(NULL))
        }
      }
      # Read once the plot is made, since a call such as lattice::barchart loads its package.
      restore_lattice <- use_lattice_theme()
      if (inherits(value, "plotly")) {
        NULL
      } else {
        if (inherits(value, "ggplot")) value <- border_holed_regions(value)
        if (inherits(value, c("ggplot", "trellis", "recordedplot"))) print(value)
        recorded <- grDevices::recordPlot()
        if (!is.null(recorded[[1]])) {
          drawn <- tryCatch(
            native_chart_drawn(value, recorded, capture, height, channels),
            error = function(error) list(error = paste0("This chart's details cannot be read: ", conditionMessage(error)))
          )
        }
        recorded
      }
    }, finally = {
      tryCatch({
        restore_lattice()
      }, finally = {
        tryCatch({
          if (!is.null(capture)) {
            capture$stop()
          }
        }, finally = grDevices::dev.off(device))
      })
    })
    if (inherits(value, "plotly")) {
      if (identical(pick, "color")) {
        stop("A Plotly pick must be 'x', 'y', 'xy', 'point' or 'points'. Use a ggplot2 chart for 'color'.", call. = FALSE)
      }
      if (is.null(pick)) {
        shown$chart <- plotly_figure(value, alt)
        return(invisible(NULL))
      }
      if (pick %in% c("x", "y", "xy")) {
        figure <- plotly_figure(value, alt)
        start <- value_control("chartPick", list(pick = pick, label = label, plotly = figure$figureJson))
        shown$chart <- figure
        return(native_range_pick(start))
      }
      chart <- plotly_pick_figure(value, alt)
      kept <- value_control("chartPick", list(pick = pick, label = label), chart = chart)
      return(native_point_pick(chart, kept, pick))
    }
    if (is.null(recorded[[1]])) {
      stop(paste0(chart_name, " takes a plot: draw one, as ", chart_name, "(plot(x, y)) does, or pass a ggplot."), call. = FALSE)
    }
    publish_native_chart(value, recorded, drawn, alt, pick, label)
  }

  # @sideEffect Publishes a drawn plot and, when requested, binds its native pick.
  publish_native_chart <- function(value, recorded, drawn, alt = NULL, pick = NULL, label = NULL) {
    is_point_pick <- !is.null(pick) && pick %in% c("point", "points")
    # Drawn on no background, with its black as the page's text color, so a chart follows the page
    # between light and dark. A ggplot whose theme paints its own background keeps its own colors on it.
    is_inked <- !(inherits(value, "ggplot") && paints_background(value))
    markup <- webr::eval_js(paste0("globalThis.typerionSvg.take(", if (is_inked) "true" else "false", ")"))
    # The chart carries its name as a Vega chart does, and reads the same to a screen reader in every
    # language.
    markup <- sub("<svg ", paste0("<svg role=\"graphics-document\" aria-roledescription=\"visualization\" ",
      chart_name_attributes(value, recorded, alt)), markup, fixed = TRUE)
    if (is_point_pick) {
      if (!is.null(drawn$error)) stop(drawn$error, call. = FALSE)
      if (!is.null(drawn$marksError)) stop(drawn$marksError, call. = FALSE)
      if (is.null(drawn$data)) {
        drawn$data <- do.call(rbind, lapply(drawn$rows, function(row) as.data.frame(row, check.names = FALSE)))
      }
      if (is.null(drawn$xField)) drawn$xField <- names(drawn$data)[[1]]
      chart <- list(figure = list(kind = "svg", markup = markup, marks = drawn$marks),
        rows = drawn$data, source = list(kind = "svg", rowCount = nrow(drawn$data), xField = drawn$xField))
      kept <- value_control("chartPick", list(pick = pick, label = label), chart = chart)
      return(native_point_pick(chart, kept, pick))
    }
    if (!is.null(drawn$error)) {
      error <- native_bounded_error(drawn$error)
      shown$chart <- list(figure = list(markup = markup, marksError = error), rows = list(error = error))
    } else {
      figure <- if (is.null(drawn$marksError)) list(markup = markup, marks = drawn$marks) else
        list(markup = markup, marksError = native_bounded_error(drawn$marksError))
      shown$chart <- list(figure = figure, rows = list(value = list(rows = drawn$rows, columnTypes = drawn$columnTypes)))
    }
    if (!is.null(pick)) {
      if (is.null(drawn$axes) || is.null(drawn$pickMap)) stop(drawn$error, call. = FALSE)
      shown$chart$figure$pickMap <- drawn$pickMap
      start <- value_control("chartPick", list(pick = pick, label = label, axes = drawn$axes), lists = "axes")
      return(native_range_pick(start))
    }
    invisible(NULL)
  }

  # @sideEffect Marks the chart as bound so the bridge publishes its captured rows and figure.
  native_point_pick <- function(chart, kept, pick) {
    shown$chart <- list(bound = TRUE)
    parts <- unlist(lapply(kept$pick, function(part) {
      if (identical(part$kind, "point")) return(list(part$point))
      if (identical(part$kind, "points")) return(part$points)
      list()
    }), recursive = FALSE)
    indices <- sort(unique(vapply(parts, function(point) as.integer(point$index) + 1L, integer(1))))
    selected <- chart$rows[indices, , drop = FALSE]
    row.names(selected) <- NULL
    if (identical(pick, "points")) return(pick_value(list(kind = "points", rows = selected)))
    x <- NULL
    if (length(indices) > 0L) {
      field <- if (identical(chart$source$kind, "svg")) chart$source$xField else {
        trace <- which(indices[[1]] <= cumsum(vapply(chart$source$traces, function(item) item$rowCount, integer(1))))[[1]]
        chart$source$traces[[trace]]$xField
      }
      if (!is.null(field)) {
        column <- selected[[field]]
        x <- if (is.list(column)) column[[1]] else column[1]
      }
    }
    keys <- if (is.null(x)) NULL else {
      word <- if (inherits(x, c("Date", "POSIXct"))) as.numeric(as.POSIXct(x, tz = "UTC")) * 1000 else x
      number <- suppressWarnings(as.numeric(word))
      list(number = number, numericWord = if (is.character(word) && !is.na(number) &&
        identical(as.character(number), word)) number else NULL, text = as.character(word))
    }
    pick_value(list(kind = "point", isPicked = length(indices) > 0L,
      row = if (length(indices) > 0L) lapply(selected, function(column) {
        if (is.list(column)) column[[1]] else column[1]
      }) else NULL, x = x), category_keys = keys)
  }

  plotly_js_version <- function() {
    file <- system.file("htmlwidgets", "lib", "plotlyjs", "plotly-latest.min.js", package = "plotly")
    if (!nzchar(file)) stop("chart can't find the plotly.js bundled with the plotly package.", call. = FALSE)
    header <- paste(readLines(file, n = 3, warn = FALSE), collapse = " ")
    version <- regmatches(header, regexpr("[0-9]+\\.[0-9]+\\.[0-9]+", header))
    if (length(version) == 0) stop("chart can't tell which plotly.js the plotly package bundles.", call. = FALSE)
    version
  }

  plotly_title <- function(title, fallback) {
    if (is.list(title)) title <- title$text
    text <- label_text(title)
    if (is.null(text)) return(fallback)
    text
  }

  plotly_link_names <- function(values, labels) {
    vapply(values, function(at) {
      if (is.numeric(at) && is.finite(at) && at == floor(at) && at >= 0 && at < length(labels)) {
        name <- labels[[at + 1L]]
        if (!is.null(name) && !is.na(name)) return(as.character(name))
      }
      as.character(at)
    }, character(1), USE.NAMES = FALSE)
  }

  plotly_rows <- function(built) {
    traces <- built$data
    template_layout <- NULL
    if (is.list(built$layout$template)) template_layout <- built$layout$template$layout
    legend <- plotly_title(built$layout$legend$title, "series")
    rows <- lapply(seq_along(traces), function(series) {
      trace <- traces[[series]]
      type <- trace$type
      if (is.null(type)) type <- "scatter"
      if (identical(type, "pie")) {
        fields <- list(Label = trace$labels, Value = trace$values)
      } else if (identical(type, "sankey")) {
        fields <- list(
          From = plotly_link_names(trace$link$source, trace$node$label),
          To = plotly_link_names(trace$link$target, trace$node$label),
          Value = trace$link$value
        )
      } else if (type %in% c("scatter", "scattergl", "scatter3d", "bar")) {
        fields <- Filter(Negate(is.null), list(x = trace$x, y = trace$y, z = trace$z))
        titles <- built$layout
        template_titles <- template_layout
        if (identical(type, "scatter3d")) {
          scene <- trace$scene
          if (is.null(scene)) scene <- "scene"
          titles <- built$layout[[scene]]
          template_titles <- template_layout[[scene]]
        }
        names(fields) <- vapply(names(fields), function(axis) {
          axis_name <- paste0(axis, "axis")
          if (!identical(type, "scatter3d")) {
            reference <- trace[[axis_name]]
            if (!is.null(reference)) axis_name <- paste0(axis_name, substring(reference, 2L))
          }
          fallback <- plotly_title(template_titles[[axis_name]]$title, axis)
          plotly_title(titles[[axis_name]]$title, fallback)
        }, character(1))
      } else {
        stop(paste("This chart's data can't be shown for the Plotly trace type", type))
      }
      fields <- Filter(Negate(is.null), fields)
      if (length(fields) == 0) return(list())
      lengths <- vapply(fields, length, integer(1))
      count <- max(lengths)
      if (count == 0) return(list())
      if (length(traces) > 1) {
        name <- trace$name
        if (is.null(name)) name <- as.character(series)
        fields <- c(stats::setNames(list(name), legend), fields)
      }
      if (anyDuplicated(names(fields)) > 0) stop("Two Plotly columns have the same name.")
      lengths <- vapply(fields, length, integer(1))
      if (any(!lengths %in% c(1L, count))) stop("Plotly trace columns have different lengths.")
      if (any(!vapply(fields, is.atomic, logical(1)))) stop("Plotly trace values aren't atomic.")
      lapply(seq_len(count), function(index) {
        lapply(fields, function(column) {
          position <- index
          if (length(column) == 1L) position <- 1L
          value <- column[position]
          if (inherits(value, "AsIs")) {
            class(value) <- setdiff(attr(value, "class"), "AsIs")
          }
          value
        })
      })
    })
    unlist(rows, recursive = FALSE, use.names = FALSE)
  }

  plotly_figure <- function(widget, alt, picking = FALSE) {
    has_colorway <- any(vapply(widget$x$layoutAttrs, function(attrs) !is.null(attrs$colorway), logical(1)))
    if (!has_colorway) widget <- plotly::layout(widget, colorway = category_colors)
    built <- plotly::plotly_build(widget)$x
    if (identical(built$layout$margin, plotly_default_margin)) built$layout$margin <- NULL
    layout <- built$layout
    # Even an empty native layout is a JSON object, rather than an array.
    if (length(layout) == 0) layout <- stats::setNames(list(), character())
    figure_json <- as.character(jsonlite::toJSON(
      list(data = built$data, layout = layout),
      auto_unbox = TRUE, force = TRUE, null = "null", na = "null", digits = NA
    ))
    paper <- built$layout$paper_bgcolor
    painted <- !is.null(paper) && !identical(paper, "transparent") && !grepl(",0\\)$", paper)
    inks <- if (painted) NULL else list(ink = plotly::toRGB("black"), grid = plotly::toRGB(faint_black))
    if (picking) {
      figure <- Filter(Negate(is.null), list(kind = "plotly", figureJson = figure_json,
        plotlyVersion = plotly_js_version(), alt = alt, inkColors = inks))
      source <- plotly_pick_rows(built)
      return(list(figure = figure, rows = source$rows, source = source$source))
    }
    rows <- tryCatch(list(value = plotly_rows(built)), error = function(e) {
      list(error = paste0("This chart's data can't be shown: ", conditionMessage(e)))
    })
    list(figureJson = figure_json, plotlyVersion = plotly_js_version(), alt = alt, inkColors = inks, rows = rows)
  }

  plotly_pick_figure <- function(widget, alt) plotly_figure(widget, alt, picking = TRUE)

  plotly_pick_rows <- function(built) {
    traces <- built$data
    template <- if (is.list(built$layout$template)) built$layout$template$layout else NULL
    legend <- plotly_title(built$layout$legend$title, "series")
    frames <- vector("list", length(traces))
    metadata <- vector("list", length(traces))
    for (series in seq_along(traces)) {
      trace <- traces[[series]]
      type <- if (is.null(trace$type)) "scatter" else trace$type
      if (identical(type, "pie")) {
        fields <- list(Label = trace$labels, Value = trace$values)
        xfield <- if (!is.null(trace$labels)) "Label" else NULL
      } else if (identical(type, "treemap")) {
        fields <- list(Label = trace$labels, Parent = trace$parents, Value = trace$values, ID = trace$ids)
        xfield <- if (!is.null(trace$labels)) "Label" else NULL
      } else if (identical(type, "choropleth")) {
        fields <- list(Location = trace$locations, Value = trace$z)
        xfield <- if (!is.null(trace$locations)) "Location" else NULL
      } else if (identical(type, "scattergeo")) {
        fields <- list(Longitude = trace$lon, Latitude = trace$lat, Location = trace$locations)
        xfield <- if (!is.null(trace$lon)) "Longitude" else if (!is.null(trace$locations)) "Location" else NULL
      } else if (type %in% c("scatter", "scattergl")) {
        fields <- Filter(Negate(is.null), list(x = trace$x, y = trace$y))
        axes <- names(fields)
        names(fields) <- vapply(axes, function(axis) {
          axis_name <- paste0(axis, "axis")
          reference <- trace[[axis_name]]
          if (!is.null(reference)) axis_name <- paste0(axis_name, substring(reference, 2L))
          plotly_title(built$layout[[axis_name]]$title, plotly_title(template[[axis_name]]$title, axis))
        }, character(1))
        xfield <- if ("x" %in% axes) names(fields)[match("x", axes)] else NULL
      } else {
        stop(paste("Point picking is not supported for Plotly trace type", type,
          ". Use typerion::chart(plot) without pick."), call. = FALSE)
      }
      fields <- Filter(Negate(is.null), fields)
      if (anyDuplicated(names(fields))) stop("Two Plotly columns have the same name.", call. = FALSE)
      lengths <- vapply(fields, length, integer(1))
      count <- if (length(lengths)) max(lengths) else 0L
      if (any(!lengths %in% c(1L, count))) stop("Plotly trace columns have different lengths.", call. = FALSE)
      if (any(!vapply(fields, is.atomic, logical(1)))) stop("Plotly trace values aren't atomic.", call. = FALSE)
      fields <- lapply(fields, function(column) rep_len(column, count))
      if (length(traces) > 1L) {
        name <- if (is.null(trace$name)) as.character(series) else trace$name
        fields <- c(stats::setNames(list(rep_len(name, count)), legend), fields)
      }
      if (anyDuplicated(names(fields))) stop("Two Plotly columns have the same name.", call. = FALSE)
      frames[[series]] <- as.data.frame(fields, check.names = FALSE, stringsAsFactors = FALSE)
      metadata[[series]] <- c(list(rowCount = as.integer(count)), if (!is.null(xfield)) list(xField = xfield))
    }
    names <- unique(unlist(lapply(frames, names), use.names = FALSE))
    counts <- vapply(frames, nrow, integer(1))
    columns <- lapply(names, function(name) {
      present <- lapply(Filter(function(frame) name %in% names(frame), frames), function(frame) unname(frame[[name]]))
      prototype <- present[[1]]
      same_type <- all(vapply(present, function(column) {
        identical(typeof(column), typeof(prototype)) && identical(attributes(column), attributes(prototype))
      }, logical(1)))
      parts <- lapply(frames, function(frame) {
        if (name %in% names(frame)) return(unname(frame[[name]]))
        prototype[rep(NA_integer_, nrow(frame))]
      })
      if (same_type) return(do.call(c, parts))
      # List columns preserve each trace's cells when the same title names different native types.
      I(unlist(lapply(parts, function(column) lapply(seq_along(column), function(index) column[index])),
        recursive = FALSE, use.names = FALSE))
    })
    rows <- structure(stats::setNames(columns, names), class = "data.frame",
      row.names = seq_len(sum(counts)))
    list(rows = rows, source = list(kind = "plotly", traces = metadata))
  }

  # Refuses what `chart` was given past its plot that isn't one of its options, which it names from its
  # own signature.
  refuse_chart_extras <- function(extras) {
    if (length(extras) == 0) return(invisible(NULL))
    given <- if (is.null(names(extras))) rep("", length(extras)) else names(extras)
    if (any(given == "")) {
      stop(paste0(chart_name, " takes the plot first, then each option by name, such as ", chart_name, "(p, alt = \"Rain by day\")."), call. = FALSE)
    }
    options <- setdiff(names(formals(chart_input)), c("plot", "..."))
    listed <- paste0(paste(utils::head(options, -1), collapse = ", "), " and ", utils::tail(options, 1))
    stop(paste0(chart_name, " has no option \"", given[1], "\". Its options are ", listed, "."), call. = FALSE)
  }

  # webR's canvas device traces a filled path only when it has a border, so a region with holes, as a filled
  # contour draws, filled with no border is filled along nothing. Each such layer is bordered in its own
  # fill, as other devices draw it unbordered. The plot is copied, so the author's own is left alone.
  border_holed_regions <- function(value) {
    value$layers <- lapply(value$layers, function(layer) {
      is_holed <- inherits(layer$geom, "GeomContourFilled") || "subgroup" %in% names(layer$mapping)
      colour <- layer$aes_params$colour
      if (!is_holed || "colour" %in% names(layer$mapping) || (!is.null(colour) && !all(is.na(colour)))) return(layer)
      bordered <- ggplot2::ggproto(NULL, layer)
      mapping <- if (is.null(layer$mapping)) ggplot2::aes() else layer$mapping
      mapping$colour <- ggplot2::aes(colour = ggplot2::after_scale(fill))$colour
      bordered$mapping <- mapping
      bordered$aes_params$colour <- NULL
      bordered
    })
    value
  }

  # A chart's name: the author's alt, a ggplot's own alt text, or the plot's title, as Shiny's renderPlot
  # names a plot. A plot of several panels joins their titles, and a plot with none is a chart.
  chart_label <- function(value, recorded, alt) {
    if (!is.null(alt)) return(alt)
    label <- if (inherits(value, "ggplot")) {
      alt_text <- tryCatch(ggplot2::get_alt_text(value), error = function(e) NULL)
      if (is.null(label_text(alt_text))) label_text(tryCatch(value$labels$title, error = function(e) NULL)) else label_text(alt_text)
    } else if (inherits(value, "trellis")) {
      label_text(value$main)
    } else {
      titles <- unlist(lapply(recorded[[1]], function(entry) tryCatch({
        call <- entry[[2]]
        if (inherits(call[[1]], "NativeSymbolInfo") && identical(call[[1]]$name, "C_title")) label_text(call[[2]])
      }, error = function(e) NULL)))
      if (length(titles) == 0) NULL else paste(unique(titles), collapse = "; ")
    }
    label
  }

  # How the SVG names its chart: by its alt or title, or else by its axes' titles, which the page reads
  # into a name as it names every chart: Chart of High by Day.
  chart_name_attributes <- function(value, recorded, alt) {
    label <- chart_label(value, recorded, alt)
    if (!is.null(label)) return(paste0("aria-label=\"", escape_attribute(label), "\" "))
    titles <- axis_titles(value, recorded)
    paste0(
      if (is.null(titles[[1]])) "" else paste0("data-axis-x=\"", escape_attribute(titles[[1]]), "\" "),
      if (is.null(titles[[2]])) "" else paste0("data-axis-y=\"", escape_attribute(titles[[2]]), "\" ")
    )
  }

  # A plot's axes' titles, across then along, or NULL for an axis with none.
  axis_titles <- function(value, recorded) {
    titles <- if (inherits(value, "ggplot")) {
      built <- tryCatch(ggplot2::ggplot_build(value)$plot$labels, error = function(e) value$labels)
      list(label_text(built$x), label_text(built$y))
    } else if (inherits(value, "trellis")) {
      list(label_text(value$xlab), label_text(value$ylab))
    } else {
      calls <- Filter(function(entry) tryCatch(identical(entry[[2]][[1]]$name, "C_title"), error = function(e) FALSE), recorded[[1]])
      if (length(calls) == 0) list(NULL, NULL) else list(label_text(calls[[1]][[2]][[4]]), label_text(calls[[1]][[2]][[5]]))
    }
    titles
  }

  # A ggplot's look on the page, under the author's: no backgrounds, so the page shows through, its
  # words in black and its grid in a faint black, which a chart draws in the page's inks, and the page's
  # chart colors. A mark that maps no color takes the first category color, as a Vega chart's does, and a
  # scale takes the page's palettes. Words and reference lines stay in black. ggplot2 takes it as the
  # default theme while chart draws, unless the author set their own with theme_set, and a geom's own
  # default from update_geom_defaults still wins.
  faint_black <- grDevices::rgb(0, 0, 0, 0.12)
  ggplot_theme <- function() {
    first <- category_colors[[1]]
    geoms <- list(
      geom.point = ggplot2::element_geom(colour = first),
      geom.path = ggplot2::element_geom(colour = first),
      geom.rect = ggplot2::element_geom(fill = first),
      geom.area = ggplot2::element_geom(fill = first),
      geom.density = ggplot2::element_geom(colour = first, fill = NA),
      geom.boxplot = ggplot2::element_geom(fill = first),
      geom.violin = ggplot2::element_geom(fill = first),
      geom.dotplot = ggplot2::element_geom(colour = first, fill = first)
    )
    # A geom reads its own element as it draws, but calc_element, which ggplotly calls on every element
    # of a theme, fails on one its element tree doesn't name.
    ggplot2::register_theme_elements(element_tree = lapply(geoms, function(geom) ggplot2::el_def(ggplot2::element_geom, "geom")))
    ggplot2::theme_grey() + do.call(ggplot2::theme, geoms) + ggplot2::theme(
      geom = ggplot2::element_geom(accent = first),
      # More categories than colors take them again from the first, as Vega's and Plotly's do.
      palette.colour.discrete = function(n) rep_len(category_colors, n),
      palette.colour.continuous = sequential_colors,
      text = ggplot2::element_text(colour = "black"),
      axis.text = ggplot2::element_text(colour = "black"),
      axis.ticks = ggplot2::element_line(colour = faint_black),
      panel.grid = ggplot2::element_line(colour = faint_black),
      plot.background = ggplot2::element_blank(),
      panel.background = ggplot2::element_blank(),
      legend.background = ggplot2::element_blank(),
      legend.key = ggplot2::element_blank(),
      strip.background = ggplot2::element_rect(fill = grDevices::rgb(0, 0, 0, 0.05), colour = NA),
      strip.text = ggplot2::element_text(colour = "black")
    )
  }

  # Whether a ggplot's theme fills its background, as theme_bw's and theme_minimal's white does. A fill
  # with no alpha paints nothing, as theme_void's transparent black in ggplot2 4.
  paints_background <- function(plot) {
    background <- tryCatch(
      ggplot2::calc_element("plot.background", ggplot2::complete_theme(plot$theme)),
      error = function(e) NULL
    )
    fill <- if (inherits(background, "element_rect")) background$fill else NULL
    !is.null(fill) && !is.na(fill) && grDevices::col2rgb(fill, alpha = TRUE)[["alpha", 1]] > 0
  }

  # Sets the default theme to Typerion's for a ggplot or a ggplotly drawn now, and returns a function that
  # puts the author's back.
  use_ggplot_theme <- function() {
    if (!isNamespaceLoaded("ggplot2") || !identical(ggplot2::theme_get(), ggplot2::theme_grey())) return(function() NULL)
    previous <- ggplot2::theme_set(ggplot_theme())
    function() ggplot2::theme_set(previous)
  }

  # ggplotly's private build omits ggplot2's theme-aware defaults. Resolve them while the scales and
  # geom expressions still distinguish defaults from authored colors, including an identical RGB.
  prepare_ggplotly <- function(plot) {
    restore <- use_ggplot_theme()
    on.exit(restore())
    theme <- ggplot2::complete_theme(plot$theme)
    built <- ggplot2::ggplot_build(plot)
    plot <- built$plot
    plot$theme <- theme
    plot$layers <- lapply(plot$layers, function(layer) {
      defaults <- layer$geom$use_defaults(NULL, theme = theme)
      aes <- layer$geom$default_aes
      for (field in intersect(c("colour", "fill"), names(defaults))) {
        aes[[field]] <- defaults[[field]]
      }
      geom <- ggplot2::ggproto(NULL, layer$geom, default_aes = aes)
      ggplot2::ggproto(NULL, layer, geom = geom)
    })
    plot
  }

  # `map_color` still has the source palette and the evaluated color values, before they become RGB.
  prepare_plotly_colors <- function(traces, stroke) {
    if (length(traces) == 0) return(traces)
    field <- if (stroke) "strokes" else "colors"
    if (!is.null(traces[[1]][[field]]) || (stroke && !is.null(traces[[1]]$colors))) return(traces)
    values <- unlist(lapply(traces, function(trace) {
      if (stroke && !is.null(trace$stroke)) return(trace$stroke)
      if (!is.null(trace$color)) return(trace$color)
      trace$z
    }))
    if (is.null(values)) return(traces)
    if (is.numeric(values)) {
      traces[[1]][[field]] <- sequential_colors
    } else {
      count <- length(unique(values))
      colors <- rep_len(category_colors, count)
      traces[[1]][[field]] <- function(x) colors[round(x * (count - 1)) + 1L]
    }
    traces
  }

  install_plotly_theme <- function(...) {
    suppressMessages(trace("gg2list",
      tracer = quote(p <- .typerion$prepare_ggplotly(p)),
      print = FALSE, where = asNamespace("plotly")))
    suppressMessages(trace("map_color",
      tracer = quote(traces <- .typerion$prepare_plotly_colors(traces, stroke)),
      print = FALSE, where = asNamespace("plotly")))
  }
  setHook(packageEvent("plotly", "onLoad"), install_plotly_theme)
  if (isNamespaceLoaded("plotly")) install_plotly_theme()

  # webR's build of curl reaches the web only through a local proxy a page never has, so its reads
  # time out. Its connection and its download, which readr and vroom read an address with, go through
  # the browser as url() and download.file() do, with their reach and their words for a failed read. A
  # call given its own handle keeps curl's, since the browser can't apply a handle's options.
  is_web_address <- function(url) {
    is.character(url) && length(url) == 1L && !is.na(url) && grepl("^https?://", url, ignore.case = TRUE)
  }
  route_curl <- function(...) {
    ns <- asNamespace("curl")
    open_with_curl <- ns$curl
    download_with_curl <- ns$curl_download
    routed <- list(
      curl = function(url = "https://hb.cran.dev/get", open = "", handle = curl::new_handle()) {
        if (missing(handle) && is_web_address(url)) return(base::url(url, open = open))
        open_with_curl(url, open, handle)
      },
      curl_download = function(url, destfile, quiet = TRUE, mode = "wb", handle = curl::new_handle()) {
        if (!missing(handle) || !is_web_address(url)) {
          return(download_with_curl(url, destfile, quiet, mode, handle))
        }
        utils::download.file(url, destfile, quiet = quiet, mode = mode)
        invisible(destfile)
      }
    )
    for (name in names(routed)) {
      unlockBinding(name, ns)
      assign(name, routed[[name]], envir = ns)
      lockBinding(name, ns)
    }
  }
  setHook(packageEvent("curl", "onLoad"), route_curl)
  if (isNamespaceLoaded("curl")) route_curl()

  # lattice's look on the page: a mark that groups nothing in the first category color, groups in the
  # category colors, and a level plot's regions along the sequential scale. lattice keeps a theme for each
  # kind of device from the first plot it draws there, which takes this as its default unless the author
  # set their own with lattice.options. Settings from trellis.par.set or a plot's par.settings still win.
  lattice_theme <- function() {
    first <- category_colors[[1]]
    list(
      plot.symbol = list(col = first),
      plot.line = list(col = first),
      plot.polygon = list(col = first),
      dot.symbol = list(col = first),
      box.rectangle = list(col = first),
      box.umbrella = list(col = first),
      superpose.symbol = list(col = category_colors, fill = category_colors),
      superpose.line = list(col = category_colors),
      superpose.polygon = list(col = category_colors),
      regions = list(col = grDevices::colorRampPalette(sequential_colors)(100))
    )
  }

  # Sets lattice's default theme to Typerion's while chart draws, and returns a function that puts the
  # author's back.
  use_lattice_theme <- function() {
    if (!isNamespaceLoaded("lattice") || !is.null(lattice::lattice.getOption("default.theme"))) return(function() NULL)
    lattice::lattice.options(default.theme = lattice_theme())
    function() lattice::lattice.options(default.theme = NULL)
  }

  # A label's words as one line, or NULL for none.
  label_text <- function(x) {
    if (is.list(x) && !is.null(x$label)) x <- x$label
    if (is.null(x) || length(x) == 0) return(NULL)
    text <- trimws(paste(as.character(x), collapse = " "))
    if (is.na(text) || !nzchar(text)) NULL else text
  }

  # Text safe inside an SVG attribute's quotes.
  escape_attribute <- function(text) {
    text <- gsub("&", "&amp;", text, fixed = TRUE)
    text <- gsub("<", "&lt;", text, fixed = TRUE)
    gsub("\"", "&quot;", text, fixed = TRUE)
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
    button = button_input, play = play_input, chart = chart_input, svg = svg_input
  ))

  file_outcome <- function(result) {
    result$fileControls <- to_js(unname(reader$records))
    # The ledger's list and record wrap the authored options, whose depth budget starts there.
    result$valueControls <- to_js(unname(reader$value_records), depth = -2)
    captured <- if (isTRUE(shown$chart$bound)) run_table_bridge("chart") else NULL
    if (!is.null(captured)) {
      result$display <- to_js(captured$display)
      result$table <- to_js(captured$table)
    }
    if (is.null(captured) && is.null(result$error) && isTRUE(table_bridge$active)) {
      result$table <- to_js(run_table_bridge("collect"))
    }
    if (is.null(result$error) && !is.null(shown$chart) && !isTRUE(shown$chart$bound)) {
      if (!is.null(shown$chart$specJson)) {
        result$vega <- to_js(shown$chart)
      } else if (!is.null(shown$chart$figureJson)) {
        result$plotly <- to_js(shown$chart)
      } else {
        result$chart <- to_js(shown$chart)
      }
    }
    if (is.null(result$error) && !is.null(shown$svg)) result$svg <- to_js(shown$svg)
    result
  }

  # How a package installs here, by the call that names it.
  install_sentence <- function(package) {
    paste0("Packages install here when a cell first uses one, as library(", package, "), at the version the ",
      "notebook pins and checked against its hash.")
  }

  # R's own installers, which would install a package unchecked, say how a package installs here
  # instead, wherever a cell calls them from.
  refuse_install <- function(...) {
    stop(install_sentence("glue"), call. = FALSE)
  }

  # The packages a running cell's code asked R to load, as a package's own requireNamespace asks for an
  # engine it suggests. A cell's source names its packages, which install before it runs, so one only
  # a package asks for is missing.
  asked <- new.env(parent = emptyenv())
  asked$names <- character()

  # @sideEffect Notes a package a running cell's code asked R to load.
  note_namespace_ask <- function(package) {
    if (is.character(package) && length(package) == 1L && !is.na(package)) {
      asked$names <- union(asked$names, package)
    }
  }

  # @sideEffect Traces loadNamespace, which library and requireNamespace call, for the running cell.
  start_namespace_asks <- function() {
    asked$names <- character()
    suppressMessages(trace("loadNamespace", tracer = quote(.typerion$note_namespace_ask(package)),
      print = FALSE, where = baseenv()))
    function() suppressMessages(untrace("loadNamespace", where = baseenv()))
  }

  # A package the cell's code asked for that isn't installed, when the error names it, as parsnip's
  # "Package install is required for kknn." does, said as how that package installs here.
  explain_unloaded <- function(condition) {
    text <- conditionMessage(condition)
    named <- Filter(function(package) {
      !nzchar(system.file(package = package)) &&
        grepl(paste0("(?<![[:alnum:]._])", gsub(".", "\\.", package, fixed = TRUE), "(?![[:alnum:]._])"),
          text, perl = TRUE)
    }, asked$names)
    if (length(named) == 0L) return(NULL)
    install_sentence(named[[1]])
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
    shown$chart <- NULL
    shown$svg <- NULL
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
        table_bridge$chart_figure <- NULL
        table_bridge$chart_rows <- NULL
        table_bridge$chart_source <- NULL
        table_bridge$chart_spec <- NULL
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
    assign(namespace, env, envir = envs)
    # The cell reads its notebook's files by their lock paths, from the folder that holds them.
    relink_data(folder)
    setwd(folder)
    restore_capture <- start_plain_capture()
    on.exit(restore_capture(), add = TRUE)
    restore_asks <- start_namespace_asks()
    on.exit(restore_asks(), add = TRUE)
    failed <- evaluate(code, env)
    if (!is.null(failed)) return(file_outcome(failed))
    failed <- tryCatch({
      finish_plain_plot()
      NULL
    }, error = function(error) list(error = describe("Error", error)))
    if (!is.null(failed)) return(file_outcome(failed))
    missing <- exports[!vapply(exports, exists, logical(1), envir = env, inherits = FALSE)]
    if (length(missing) > 0) {
      return(file_outcome(list(error = paste0("Error: ", missing[1], " is marked @export, but the cell never defines it."))))
    }
    values <- mget(exports, envir = env)
    register(namespace, values)
    file_outcome(list(
      shared = lapply(values, to_js, purpose = "shared"),
      classes = lapply(values, function(value) class(value)[1])
    ))
  }

  environment()
})
