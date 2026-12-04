---@class TyperionSliderOptions<T>
---@field min number
---@field max number
---@field value T
---@field step? number
---@field unit? string
---@field label? string
---@field scale? 'linear'|'log'
---@field reverse? boolean
local SliderOptions = {}
---@class TyperionNumberOptions
---@field value number
---@field min? number
---@field max? number
---@field step? number
---@field unit? string
---@field label? string
local NumberOptions = {}
---@class TyperionTextOptions
---@field value string
---@field lines? integer
---@field placeholder? string
---@field label? string
local TextOptions = {}
---@class TyperionDateOptions
---@field value string|TyperionValueDate|table
---@field min? string|TyperionValueDate
---@field max? string|TyperionValueDate
---@field label? string
local DateOptions = {}
---@class TyperionDateTimeOptions
---@field value string|TyperionValueDate
---@field timeZone? string
---@field label? string
local DateTimeOptions = {}
---@class TyperionColorOptions
---@field value string
---@field label? string
local ColorOptions = {}
---@class TyperionFileOptions
---@field accept? string[]
---@field label? string
local FileOptions = {}
---@class TyperionSingleFileOptions: TyperionFileOptions
---@field multiple? false
local SingleFileOptions = {}
---@class TyperionMultipleFileOptions: TyperionFileOptions
---@field multiple true
local MultipleFileOptions = {}
---@class TyperionFile
---@field path string
---@field size number
---@field type string
---@field name string
local File = {}
---@class TyperionPlayOptions
---@field duration? number
---@field loop? boolean
---@field autoplay? boolean
---@field label? string
local PlayOptions = {}
---@class TyperionChoiceItem
---@field value string
---@field label string
---@field icon? 'play'|'pause'|'restart'
local ChoiceItem = {}
---@class TyperionChoiceOptions
---@field options (string|TyperionChoiceItem)[]
---@field value string
---@field label? string
local ChoiceOptions = {}
---@class TyperionMultiselectOptions
---@field options (string|TyperionChoiceItem)[]
---@field value string[]
---@field label? string
local MultiselectOptions = {}
---@class TyperionToggleOptions
---@field value boolean
---@field label? string
local ToggleOptions = {}
---@class TyperionButtonOptions
---@field label string
local ButtonOptions = {}
local input = {}

---Returns the current slider value.
---@generic T: number|number[]
---@param options TyperionSliderOptions<T>
---@return T
function input.slider(options) end
---Returns the current numeric value.
---@param options TyperionNumberOptions
---@return number
function input.number(options) end
---Returns the current text.
---@param options TyperionTextOptions
---@return string
function input.text(options) end
---Returns the current day or range of days.
---@param options TyperionDateOptions
---@return TyperionValueDate|TyperionValueDate[]
function input.date(options) end
---Returns the current date and time.
---@param options TyperionDateTimeOptions
---@return TyperionValueDate
function input.datetime(options) end
---Returns the selected color.
---@param options TyperionColorOptions
---@return string
function input.color(options) end
---Returns a selected file or files, or nil before a selection.
---@overload fun(options: TyperionMultipleFileOptions): TyperionFile[]
---@overload fun(options?: TyperionSingleFileOptions): TyperionFile?
function input.file(options) end
---Returns elapsed seconds.
---@param options? TyperionPlayOptions
---@return number
function input.play(options) end
---Returns the selected choice.
---@param options TyperionChoiceOptions
---@return string
function input.choice(options) end
---Returns the selected choices.
---@param options TyperionMultiselectOptions
---@return string[]
function input.multiselect(options) end
---Returns whether the switch is on.
---@param options TyperionToggleOptions
---@return boolean
function input.toggle(options) end
---Returns the number of button presses.
---@param options TyperionButtonOptions
---@return integer
function input.button(options) end
return input
