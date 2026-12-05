local value = assert(loadfile('/typerion-codec.lua'))()
local public_value = {
  null=value.null, bytes=value.bytes, date=value.date, rows=value.rows
}
package.preload['typerion.value'] = function() return public_value end
local modules = {}
local pending
local next_id, occurrences = 0, {}
local absent_label = {}
local function control_identity(options)
  local label = options.label
  if label == nil then label = absent_label end
  return next_id, occurrences[label] or 0, label
end
local function commit_control(label, nth)
  next_id = next_id + 1
  occurrences[label] = nth + 1
end
local function host(operation, data)
  local ok, result = pcall(__typerion_host, operation, value.encode(data))
  if not ok then error(tostring(result), 2) end
  return value.decode(result)
end
value.configureCapabilities(function(item, key)
  if key ~= 'contains' then return nil end
  return function(first, ...)
    local id = rawget(item, '__typerion_pick')
    if first == item then return host('pickContains', {id=id, args=value.array(table.pack(...))}) end
    return host('pickContains', {id=id, args=value.array(table.pack(first, ...))})
  end
end, function(file) return file.path end)
value.configureCapabilities = nil
local live_capabilities = value.liveCapabilities
value.liveCapabilities = nil


print = function(...)
  local parts = {}
  for i = 1, select('#', ...) do parts[i] = tostring(select(i, ...)) end
  host('log', {text=table.concat(parts, '\t')})
end

io.write = function(...)
  local parts = {}
  for i = 1, select('#', ...) do parts[i] = tostring(select(i, ...)) end
  host('log', {text=table.concat(parts)})
  return io.stdout
end

package.preload['typerion.input'] = function()
  local inputs = {}
  for _, kind in ipairs({'slider', 'number', 'text', 'date', 'datetime', 'color', 'choice', 'multiselect', 'toggle', 'button', 'play'}) do
    inputs[kind] = function(options)
      options = options or {}
      local id, nth, label = control_identity(options)
      local result = host('control', {kind=kind, id=id, nth=nth, options=options})
      commit_control(label, nth)
      if result.kind == 'datetime' then return value.date(result.epochMs) end
      return result.value
    end
  end
  inputs.file = function(options)
    options = options or {}
    local id, nth, label = control_identity(options)
    local selected = host('file', {id=id, nth=nth, options=options})
    commit_control(label, nth)
    return selected
  end
  return inputs
end

local function image_source(source)
  if type(source) == 'table' and type(source.path) == 'string' then source = source.path end
  if type(source) ~= 'string' then return source end
  if source:match('^%s*<') or source:match('^data:') then return source end
  if not utf8.len(source) or source:find('\0', 1, true) then return value.bytes(source) end
  local file = assert(io.open(source, 'rb'))
  local bytes = file:read('*a')
  file:close()
  return value.bytes(bytes)
end

package.preload['typerion.view'] = function()
  return {
    chart = function(spec, options)
      options = options or {}
      if options.pick then
        local id, nth, label = control_identity(options)
        local picked = host('chart', {spec=spec, options=options, id=id, nth=nth})
        commit_control(label, nth)
        return picked
      end
      host('chart', {spec=spec, options=options})
    end,
    svg = function(markup) host('svg', {markup=markup}) end,
    image = function(source) host('image', {source=image_source(source)}) end,
    table = function(rows, options)
      local positions = host('table', {rows=rows, options=options or {}})
      if positions == nil then return nil end
      if options and options.select == 'one' then
        return positions[1] and rows[positions[1]+1] or nil
      end
      local selected = value.array()
      for _, position in ipairs(positions) do selected[#selected+1] = rows[position+1] end
      return selected
    end
  }
end

local standard_modules = {
  _G=true, package=true, coroutine=true, table=true, io=true, os=true,
  string=true, utf8=true, math=true, debug=true
}
local package_environments = setmetatable({}, {__mode='v'})
local package_owners = {}

local function package_environment(key, sources)
  local existing = package_environments[key]
  if existing then return existing end
  local loaded, loading = {}, {}
  local environment = setmetatable({}, {__index=_G})
  environment.package = setmetatable({loaded=loaded}, {__index=package})
  environment.require = function(name)
    if type(name) == 'number' then name = tostring(name) end
    if type(name) ~= 'string' then return require(name) end
    if standard_modules[name] or name == 'typerion.view' or
        name == 'typerion.input' or name == 'typerion.value' then
      local result = require(name)
      loaded[name] = result
      return result
    end
    local source = sources[name]
    if source == nil then
      error("module '" .. name .. "' not found: no pinned LuaRocks package provides it. Pin a pure-Lua rock that provides it.", 2)
    end
    if loaded[name] then return loaded[name] end
    if loading[name] then error("loop loading pinned Lua module '" .. name .. "'", 2) end
    local chunk, err = load(source, '@rock.' .. name .. '.lua', 't', environment)
    if not chunk then error(err, 0) end
    loading[name] = true
    local ok, result = pcall(chunk, name, 'rock.' .. name .. '.lua')
    loading[name] = nil
    if not ok then error(result, 0) end
    if result ~= nil then loaded[name] = result end
    if loaded[name] == nil then loaded[name] = true end
    return loaded[name]
  end
  package_environments[key] = environment
  return environment
end

local function run(request)
  next_id, occurrences = 0, {}
  local bindings = {}
  for path, input in pairs(request.inputs) do
    if input.language == 'lua' and input.modulePath ~= nil then
      local imported = modules[input.modulePath]
      if imported == nil then error("Lua module '" .. path .. "' is no longer loaded; run its cell again.", 0) end
      bindings[path] = imported
    else
      bindings[path] = input.values
    end
  end
  package.loaded['typerion.input'] = nil
  local packages = package_environment(request.packageKey, request.packageSources)
  local environment = setmetatable({package=packages.package}, {__index=_G})
  environment.require = function(name)
    local imported = bindings[name]
    if imported ~= nil then return imported end
    if type(name) == 'string' and (name:match('^cell%.') or
        (name:match('^typerion%.') and name ~= 'typerion.view' and name ~= 'typerion.input' and name ~= 'typerion.value')) then
      error("module '" .. name .. "' not found", 2)
    end
    return packages.require(name)
  end
  local chunk, err = load(request.source, '@cell.' .. request.cellName .. '.lua', 't', environment)
  if not chunk then error(err, 0) end
  local exports = chunk()
  if type(exports) ~= 'table' then error('A Lua cell must return a table of exports.', 0) end
  local values, code = {}, {}
  for name, item in pairs(exports) do
    if type(name) ~= 'string' then error('A Lua cell export name must be text.', 0) end
    if type(item) == 'function' then code[name] = 'function' else values[name] = item end
  end
  local wire = value.encode({values=values, code=code})
  pending = {path=request.modulePath, exports=exports, packages=packages}
  return wire
end

function __typerion_run(wire)
  return run(value.decode(wire))
end

function __typerion_commit()
  modules[pending.path] = pending.exports
  package_owners[pending.path] = pending.packages
  pending = nil
  return 'n'
end

function __typerion_abort()
  pending = nil
  return 'n'
end

function __typerion_live_capabilities()
  return value.encode(live_capabilities())
end

function __typerion_drop(wire)
  local path = value.decode(wire)
  modules[path] = nil
  package_owners[path] = nil
  package.loaded[path] = nil
  return 'n'
end
