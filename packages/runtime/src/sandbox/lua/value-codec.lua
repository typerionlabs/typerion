local M = {}
local null_mt, date_mt, calendar_mt, bytes_mt = {}, {}, {}, {}
local rows_mt = {__jsontype='array'}
local row_columns = setmetatable({}, {__mode='k'})
local pick_mt, file_mt = {__jsontype='object'}, {__jsontype='object'}
local object_mt = {__jsontype='object'}
local capability_values = setmetatable({}, {__mode='v'})
function M.configureCapabilities(pick_index, file_tostring)
  pick_mt.__index = pick_index
  file_mt.__tostring = file_tostring
end
local MAX_DATE_MILLISECONDS = 8640000000000000
null_mt.__tostring = function() return 'null' end
M.null = setmetatable({}, null_mt)
function M.array(value) return setmetatable(value or {}, {__jsontype='array'}) end
function M.liveCapabilities()
  collectgarbage('collect')
  local live = M.array()
  for id in pairs(capability_values) do live[#live+1] = id end
  return live
end
function M.date(milliseconds) return setmetatable({value=milliseconds}, date_mt) end
function M.bytes(value) return setmetatable({value=value}, bytes_mt) end
function M.rows(rows, columns)
  if columns ~= nil and next(columns) == nil then M.array(columns) end
  row_columns[rows] = columns
  return setmetatable(rows, rows_mt)
end
local function hex(s) return (s:gsub('.', function(c) return string.format('%02x', string.byte(c)) end)) end
local function unhex(s) return (s:gsub('..', function(c) return string.char(tonumber(c,16)) end)) end
-- Raised in place of a message for a value only Lua can hold, so an export can stay Lua's.
local lua_only_mt = {}
-- A wire read through the raw string API carries a string's own bytes under an upper-case tag. Hex keeps
-- a wire that wasmoon converts, such as a host call's, plain ASCII.
local function sized_wire(tag, s, form)
  if form == 'raw' then return tag:upper() .. #s .. ':' .. s end
  return tag .. #s .. ':' .. hex(s)
end
local function encode_at(value, root, form)
  local out, holding = {}, {}
  local function put(s) out[#out+1] = s end
  local function sized(tag, s) put(sized_wire(tag, s, form)) end
  local function fail(path, reason, remedy) error(path .. ': ' .. reason .. '; ' .. remedy,0) end
  local function keep_in_lua(path, kind, remedy)
    error(setmetatable({path=path, kind=kind, remedy=remedy}, lua_only_mt), 0)
  end
  local function enc(v, depth, path, context)
    if depth > 100 then fail(path,'Value nesting exceeds 100','flatten the data') end
    local kind = type(v)
    if v == nil then put('n'); return end
    if rawequal(v,M.null) then
      if context ~= 'array' then
        fail(path,'null stand-in is only valid in array slots','use nil to omit a record field')
      end
      put('n'); return
    end
    if kind == 'boolean' then put(v and 't' or 'f'); return end
    if kind == 'number' then
      if math.type(v) == 'integer' then put('i' .. tostring(v) .. ';')
      else put('d' .. hex(string.pack('>d',v))) end
      return
    end
    if kind == 'string' then
      sized(utf8.len(v) and 's' or 'b',v); return
    end
    if kind ~= 'table' then keep_in_lua(path,kind,'keep it Lua-only; export plain data instead') end
    if holding[v] then keep_in_lua(path,'cyclic table','export an acyclic snapshot') end
    holding[v] = true
    local mt = getmetatable(v)
    local is_rows = mt == rows_mt
    local columns = is_rows and row_columns[v] or nil
    if is_rows then
      put('r')
    end
    if mt == pick_mt then put('p'); mt = object_mt
    elseif mt == file_mt then put('q'); mt = object_mt end
    if mt == date_mt or mt == calendar_mt then
      local ms=v.value
      if type(ms)~='number' then fail(path,'date milliseconds must be a number','use value.date(epochMilliseconds)') end
      if ms~=ms or math.abs(ms)>MAX_DATE_MILLISECONDS then put('n')
      else put(mt == calendar_mt and 'c' or 'z'); enc(ms,depth+1,path..'.milliseconds') end
    elseif mt == bytes_mt then
      if type(v.value)~='string' then fail(path,'binary payload must be a string','use value.bytes(rawString)') end
      sized('b',v.value)
    elseif mt ~= nil and mt.__jsontype ~= 'array' and mt.__jsontype ~= 'object' then
      keep_in_lua(path,'custom metatable','export a plain table')
    else
      local shape = mt and mt.__jsontype
      local packed = shape == 'array' and rawget(v,'n') or nil
      if packed ~= nil and (type(packed) ~= 'number' or math.type(packed) ~= 'integer' or packed<0) then
        fail(path,'invalid packed length','set n to a nonnegative integer')
      end
      local count, max, numeric = 0, 0, true
      for k in next,v do
        if not (packed ~= nil and k == 'n') then
          count=count+1
          if type(k) ~= 'number' or math.type(k) ~= 'integer' or k < 1 then numeric=false
          else max=math.max(max,k) end
        end
      end
      if shape == 'array' and (not numeric or (packed and max>packed)) then
        fail(path,'invalid explicit array','keep positive integer keys only and n at least the largest index')
      end
      if numeric and shape ~= 'object' and (count > 0 or shape == 'array') then
        local n=packed or max
        put('a' .. n .. ':')
        for i=1,n do enc(rawget(v,i),depth+1,path..'['..i..']','array') end
      else
        put('o' .. count .. ':')
        -- Lua's hash order changes between runs, so keys go in sorted order and a record's columns stay put.
        local keys = {}
        for k in next,v do
          if type(k) ~= 'string' then fail(path,'Value record keys must be strings (mixed array/record table)','separate the array and record into named fields') end
          if not utf8.len(k) then fail(path,'invalid UTF-8 record key','use UTF-8 names and keep binary data in value.bytes') end
          keys[#keys+1] = k
        end
        table.sort(keys)
        for _,k in ipairs(keys) do
          sized('s',k); enc(rawget(v,k),depth+1,path..'['..string.format('%q',k)..']')
        end
      end
    end
    if is_rows then enc(columns,depth+1,path..'.columnTypes') end
    holding[v] = nil
  end
  enc(value,0,root)
  return table.concat(out)
end
function M.encode(value)
  local ok, result = pcall(encode_at, value, '$')
  if ok then return result end
  if getmetatable(result) == lua_only_mt then
    error(result.path .. ': Value cannot cross languages: ' .. result.kind .. '; ' .. result.remedy, 0)
  end
  error(result, 0)
end
-- Each export that only Lua can hold, such as a function or a table with methods, is left for Lua
-- cells and named in `code` by its Lua type. Other languages refuse it when they import it.
function M.encodeExports(exports)
  local parts, code = {}, {}
  for name, item in pairs(exports) do
    if type(name) ~= 'string' then error('A Lua cell export name must be text.', 0) end
    local ok, result = pcall(encode_at, item, '$["values"][' .. string.format('%q', name) .. ']', 'raw')
    if ok then parts[#parts+1] = sized_wire('s', name, 'raw') .. result
    elseif getmetatable(result) == lua_only_mt then code[name] = type(item)
    else error(result, 0) end
  end
  return 'o2:' .. sized_wire('s', 'values', 'raw') .. 'o' .. #parts .. ':' .. table.concat(parts) ..
    sized_wire('s', 'code', 'raw') .. M.encode(code)
end
function M.decode(wire)
  local p=1
  local function take(n)
    if p+n-1 > #wire then error('Truncated Value wire') end
    local s=wire:sub(p,p+n-1); p=p+n; return s
  end
  local function count(delimiter)
    local stop=wire:find(delimiter,p,true)
    if not stop then error('Invalid Value wire') end
    local s=wire:sub(p,stop-1); p=stop+1; return s
  end
  local function dec(depth, context)
    if depth > 100 then error('Value nesting exceeds 100') end
    local tag=take(1)
    if tag=='p' or tag=='q' then
      local item=dec(depth+1)
      if type(item)~='table' or getmetatable(item)~=nil then error('Invalid capability transport') end
      local id=rawget(item,tag=='p' and '__typerion_pick' or '__typerion_file')
      if type(id)~='string' then error('Invalid capability transport') end
      local key=tag..id
      local existing=capability_values[key]
      if existing~=nil then return existing end
      setmetatable(item,tag=='p' and pick_mt or file_mt)
      capability_values[key]=item
      return item
    end
    if tag=='n' then
      if context == 'array' then return M.null end
      return nil
    end
    if tag=='t' then return true end
    if tag=='f' then return false end
    if tag=='i' then
      local s=count(';'); local n=tonumber(s)
      if not n or math.type(n)~='integer' then error('Integer outside Lua signed 64-bit range: '..s) end
      return n
    end
    if tag=='d' then return (string.unpack('>d',unhex(take(16)))) end
    if tag=='s' or tag=='b' then
      local s=unhex(take(tonumber(count(':'))*2))
      if tag=='b' then return M.bytes(s) end
      return s
    end
    if tag=='z' then return M.date(dec(depth+1)) end
    if tag=='c' then return setmetatable({value=dec(depth+1)}, calendar_mt) end
    if tag=='r' then local rows=dec(depth+1); return M.rows(rows,dec(depth+1)) end
    if tag=='a' or tag=='o' then
      local n=tonumber(count(':')); local v={}
      if tag=='a' then
        M.array(v); v.n=n
        for i=1,n do v[i]=dec(depth+1,'array') end
      else
        for _=1,n do
          local k=dec(depth+1)
          local item=dec(depth+1)
          v[k]=item
        end
      end
      return v
    end
    error('Invalid Value wire tag: '..tag)
  end
  local value=dec(0)
  if p~=#wire+1 then error('Trailing Value wire') end
  return value
end
return M
