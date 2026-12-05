---@class TyperionChartOptions
---@field pick? 'x'|'y'|'xy'|'color'|'point'|'points'
---@field label? string
---@field alt? string
local ChartOptions = {}
---@class TyperionPick
---@field isPicked? boolean
---@field x? any
---@field y? any
---@field row? any
---@field rows? table[]
---@field range? any[]
---@field categories? any[]
---@field contains fun(...: any): boolean
local Pick = {}
---@class TyperionTableOptions
---@field select? 'one'|'many'
---@field key? string
local TableOptions = {}
local view = {}

---Shows a Vega-Lite chart and returns a pick when requested.
---@param spec table
---@param options? TyperionChartOptions
---@return TyperionPick|nil
function view.chart(spec, options) end

---Shows SVG markup.
---@param markup string
function view.svg(markup) end

---Shows an image from native bytes, a data URL, SVG markup or a file.
---@param source string|TyperionValueBytes|TyperionFile
function view.image(source) end

---Shows rows and returns the selected row or rows.
---@generic T
---@param rows T[]
---@param options? TyperionTableOptions
---@return T|T[]|nil
function view.table(rows, options) end
return view
