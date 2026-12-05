mod editor;

use std::{path::PathBuf, sync::Arc};
use emmylua_code_analysis::{
    EmmyLuaAnalysis, Emmyrc, EmmyrcLuaVersion, FileId, LuaMemberKey, LuaSemanticDeclId,
    LuaType, RenderLevel, SemanticDeclLevel, SemanticModel, WorkspaceId,
    file_path_to_uri, humanize_type, load_resource_from_include_dir,
};
use emmylua_parser::{LuaAstNode, LuaAstToken, LuaExpr, LuaIndexExpr, LuaIndexKey, LuaSyntaxToken, LuaTableExpr, LuaTableField, LuaTokenKind};
use rowan::{NodeOrToken, TextRange, TextSize};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console, js_name = error)]
    fn log_error(text: &str);
}

#[wasm_bindgen(start)]
pub fn start() {
    std::panic::set_hook(Box::new(|info| log_error(&info.to_string())));
}

#[derive(Deserialize)]
struct Cell { name: String, source: String }

#[derive(Deserialize)]
struct Query { name: String, cell: String, offset: u32, new_name: String, #[serde(default)] feature: Option<String>, #[serde(default)] imports: Vec<String> }

#[derive(Deserialize)]
struct Request {
    cells: Vec<Cell>,
    queries: Vec<Query>,
    #[serde(default)]
    stubs: Vec<Cell>,
}

fn type_graph(model: &SemanticModel<'_>, typ: &LuaType, active: &mut Vec<LuaType>) -> Value {
    if active.len() >= 64 || active.contains(typ) {
        return json!({"kind": "unknown"});
    }
    active.push(typ.clone());
    let result = type_graph_inner(model, typ, active);
    active.pop();
    result
}

fn type_graph_inner(model: &SemanticModel<'_>, typ: &LuaType, active: &mut Vec<LuaType>) -> Value {
    let kind = match typ {
        LuaType::Nil => "nil",
        LuaType::Boolean | LuaType::BooleanConst(_) | LuaType::DocBooleanConst(_) => "boolean",
        LuaType::String | LuaType::StringConst(_) | LuaType::DocStringConst(_) => "string",
        LuaType::Number => "numeric",
        LuaType::FloatConst(_) => "number",
        LuaType::Integer => "integer",
        LuaType::IntegerConst(n) | LuaType::DocIntegerConst(n) => {
            if n.unsigned_abs() > 9_007_199_254_740_991 { "bigint" } else { "number" }
        }
        LuaType::Function | LuaType::DocFunction(_) | LuaType::Signature(_) => "function",
        LuaType::Array(array) => return json!({"kind": "array", "element": type_graph(model, array.get_base(), active)}),
        LuaType::Tuple(tuple) => return json!({"kind": "array", "element": {"kind": "union", "members": tuple.get_types().iter().map(|member| type_graph(model, member, active)).collect::<Vec<_>>()}}),
        LuaType::Union(union) => return json!({"kind": "union", "members": union.into_vec().iter().map(|member| type_graph(model, member, active)).collect::<Vec<_>>()}),
        LuaType::MultiLineUnion(union) => return type_graph(model, &union.to_union(), active),
        LuaType::Ref(id) | LuaType::Def(id) => {
            if let Some(decl) = model.get_db().get_type_index().get_type_decl(id) {
                let trusted_file = id.get_name() == "TyperionFile" && !decl.get_locations().is_empty() &&
                    decl.get_locations().iter().all(|location|
                        model.get_db().get_vfs().get_uri(&location.file_id).is_some_and(|uri| uri.as_str() == "file:///workspace/typerion/input.lua"));
                if trusted_file {
                    return json!({"kind": "codec", "name": "file"});
                }
                let trusted = !decl.get_locations().is_empty() && decl.get_locations().iter().all(|location|
                    model.get_db().get_vfs().get_uri(&location.file_id).is_some_and(|uri| uri.as_str() == "file:///workspace/typerion/value.lua"));
                if trusted {
                    let codec = match id.get_name() {
                        "LuaArrayNull" => Some("null"),
                        "TyperionValueDate" => Some("date"),
                        "LuaCalendarDate" => Some("calendar"),
                        "TyperionValueBytes" => Some("bytes"),
                        "TyperionValueRows" => Some("rows"),
                        _ => None,
                    };
                    if let Some(name) = codec {
                        return json!({"kind": "codec", "name": name});
                    }
                }
                if let Some(origin) = decl.get_alias_origin(model.get_db(), None) {
                    return type_graph(model, &origin, active);
                }
            }
            return record_graph(model, typ, active);
        }
        LuaType::TableConst(_) | LuaType::Object(_) | LuaType::Generic(_) => return record_graph(model, typ, active),
        _ => "unknown",
    };
    json!({"kind": kind})
}

fn record_graph(model: &SemanticModel<'_>, typ: &LuaType, active: &mut Vec<LuaType>) -> Value {
    let Some(mut members) = model.get_member_infos(typ) else {
        return json!({"kind": "unknown"});
    };
    members.sort_by(|a, b| a.key.cmp(&b.key));
    if !members.is_empty() && members.iter().all(|member| matches!(&member.key, LuaMemberKey::Integer(index) if *index > 0)) {
        return json!({"kind": "array", "element": {"kind": "union", "members": members.iter().map(|member| type_graph(model, &member.typ, active)).collect::<Vec<_>>()}});
    }
    if members.iter().any(|member| !matches!(member.key, LuaMemberKey::Name(_))) {
        return json!({"kind": "unknown"});
    }
    let fields: Vec<Value> = members.iter().filter_map(|member| {
        let LuaMemberKey::Name(name) = &member.key else { return None; };
        Some(json!({"name": name.as_str(), "type": type_graph(model, &member.typ, active), "optional": member.typ.is_nullable()}))
    }).collect();
    json!({"kind": "record", "fields": fields})
}

fn is_record(typ: &LuaType) -> bool {
    matches!(typ, LuaType::TableConst(_) | LuaType::Ref(_) | LuaType::Def(_) | LuaType::Object(_) | LuaType::Instance(_))
}

fn typescript(model: &SemanticModel<'_>, typ: &LuaType, depth: usize) -> Option<String> {
    let scalar = match typ {
        LuaType::Nil => Some("null"),
        LuaType::Boolean | LuaType::BooleanConst(_) | LuaType::DocBooleanConst(_) => Some("boolean"),
        LuaType::String | LuaType::StringConst(_) | LuaType::DocStringConst(_) => Some("string"),
        LuaType::Integer | LuaType::Number | LuaType::FloatConst(_) => Some("number"),
        LuaType::IntegerConst(n) | LuaType::DocIntegerConst(n) => {
            return Some(if n.unsigned_abs() > 9_007_199_254_740_991 { "bigint" } else { "number" }.into());
        }
        LuaType::Function | LuaType::DocFunction(_) | LuaType::Signature(_) => return None,
        _ => None,
    };
    if let Some(scalar) = scalar { return Some(scalar.into()); }
    if depth == 0 || !is_record(typ) { return Some("unknown".into()); }
    let mut members = model.get_member_infos(typ)?;
    members.sort_by(|a, b| a.key.cmp(&b.key));
    let fields: Option<Vec<String>> = members.iter().map(|member| {
        let LuaMemberKey::Name(name) = &member.key else { return None; };
        let typ = typescript(model, &member.typ, depth - 1)?;
        Some(format!("{}: {}", name, typ))
    }).collect();
    Some(format!("{{{}}}", fields?.join("; ")))
}

fn describe_type(model: &SemanticModel<'_>, typ: &LuaType, depth: usize) -> Value {
    let fields: serde_json::Map<String, Value> = if depth > 0 && is_record(typ) {
        model.get_member_infos(typ).unwrap_or_default().into_iter().map(|member| {
            let name = match member.key {
                LuaMemberKey::Name(name) => name.to_string(),
                LuaMemberKey::Integer(index) => index.to_string(),
                key => format!("{key:?}"),
            };
            (name, describe_type(model, &member.typ, depth - 1))
        }).collect()
    } else { Default::default() };
    json!({"display": humanize_type(model.get_db(), typ, RenderLevel::Detailed),
           "typescript": typescript(model, typ, 8), "fields": fields})
}

fn file_id(analysis: &EmmyLuaAnalysis, name: &str) -> FileId {
    let path = PathBuf::from(format!("/workspace/cell/{name}.lua"));
    let uri = file_path_to_uri(&path).expect("absolute virtual URI");
    analysis.get_file_id(&uri).expect("indexed cell")
}

fn location(analysis: &EmmyLuaAnalysis, id: FileId, range: TextRange) -> Value {
    json!({"uri": analysis.get_uri(id).unwrap().as_str(),
           "from": u32::from(range.start()), "to": u32::from(range.end())})
}

fn names(model: &SemanticModel<'_>) -> impl Iterator<Item = LuaSyntaxToken> {
    model.get_root().syntax().descendants_with_tokens().filter_map(NodeOrToken::into_token)
        .filter(|token| token.kind() == LuaTokenKind::TkName.into())
}

fn definition(analysis: &EmmyLuaAnalysis, decl: &LuaSemanticDeclId, name: &str) -> Option<Value> {
    let db = analysis.compilation.get_db();
    let (id, range) = match decl {
        LuaSemanticDeclId::LuaDecl(id) => (id.file_id, db.get_decl_index().get_decl(id)?.get_range()),
        LuaSemanticDeclId::Member(id) => (id.file_id, db.get_member_index().get_member(id)?.get_range()),
        _ => return None,
    };
    let model = analysis.compilation.get_semantic_model(id)?;
    let token = names(&model).find(|token| range.contains_range(token.text_range()) && token.text() == name)
        .or_else(|| model.get_root().syntax().descendants_with_tokens().filter_map(NodeOrToken::into_token)
            .find(|token| range.contains_range(token.text_range())
                && string_key(&model, token).is_some_and(|(key, owner)| key == name && &owner == decl)))?;
    Some(location(analysis, id, token.text_range()))
}

fn canonical_decl(model: &SemanticModel<'_>, decl: LuaSemanticDeclId) -> LuaSemanticDeclId {
    let LuaSemanticDeclId::Member(id) = decl else { return decl; };
    if id.file_id != model.get_file_id() { return decl; }
    let contextual_type = id.get_syntax_id().to_node_from_root(model.get_root().syntax())
        .and_then(LuaTableField::cast)
        .and_then(|field| field.get_parent::<LuaTableExpr>())
        .and_then(|table| model.infer_table_should_be(table));
    if !matches!(contextual_type, Some(LuaType::Ref(_) | LuaType::Def(_) | LuaType::Generic(_))) {
        return decl;
    }
    match model.get_member_origin_owner(id) {
        Some(origin @ LuaSemanticDeclId::Member(_)) => origin,
        _ => decl,
    }
}
// String keys resolve through their enclosing member node, not through the string literal.
fn string_key(model: &SemanticModel<'_>, token: &LuaSyntaxToken) -> Option<(String, LuaSemanticDeclId)> {
    for node in token.parent_ancestors() {
        let key = if let Some(index) = LuaIndexExpr::cast(node.clone()) {
            index.get_index_key()
        } else if let Some(field) = LuaTableField::cast(node.clone()) {
            field.get_field_key()
        } else {
            continue;
        };
        let Some(LuaIndexKey::String(string)) = key else { continue; };
        if string.syntax() != token { continue; }
        let name = string.get_value();
        let decl = model.find_decl(NodeOrToken::Node(node), SemanticDeclLevel::NoTrace)?;
        return Some((name, canonical_decl(model, decl)));
    }
    None
}

// An unresolved owner may alias the target, so it must be treated as unsafe.
fn may_own_member(model: &SemanticModel<'_>, typ: Option<LuaType>, decl: &LuaSemanticDeclId) -> bool {
    let Some(typ) = typ else { return true; };
    if matches!(typ, LuaType::Unknown | LuaType::Any) { return true; }
    let Some(members) = model.get_member_infos(&typ) else { return true; };
    members.into_iter().any(|member| member.property_owner_id
        .map(|owner| canonical_decl(model, owner) == *decl).unwrap_or(true))
}

fn computed_keys(
    analysis: &EmmyLuaAnalysis,
    model: &SemanticModel<'_>,
    id: FileId,
    decl: &LuaSemanticDeclId,
    name: &str,
) -> (Vec<Value>, bool) {
    let mut places = Vec::new();
    let mut unsafe_key = false;
    for node in model.get_root().syntax().descendants() {
        let (key, owner_type) = if let Some(index) = LuaIndexExpr::cast(node.clone()) {
            (index.get_index_key(), index.get_prefix_expr().and_then(|expr| model.infer_expr(expr).ok()))
        } else if let Some(field) = LuaTableField::cast(node.clone()) {
            let owner = field.get_parent::<LuaTableExpr>()
                .and_then(|table| model.infer_expr(LuaExpr::TableExpr(table)).ok());
            (field.get_field_key(), owner)
        } else {
            continue;
        };
        let Some(LuaIndexKey::Expr(expr)) = key else { continue; };
        let resolved = model.get_member_key(&LuaIndexKey::Expr(expr.clone()));
        if matches!(&resolved, Some(LuaMemberKey::Name(key)) if key.as_str() != name)
            || matches!(&resolved, Some(LuaMemberKey::Integer(_))) {
            continue;
        }
        let owner = model.find_decl(NodeOrToken::Node(node), SemanticDeclLevel::NoTrace)
            .map(|owner| canonical_decl(model, owner));
        if owner.as_ref() != Some(decl) && !may_own_member(model, owner_type, decl) {
            continue;
        }
        // Only an immutable local can be replaced without changing evaluation or later values.
        let local = if matches!(&expr, LuaExpr::NameExpr(_)) {
            match model.find_decl(NodeOrToken::Node(expr.syntax().clone()), SemanticDeclLevel::NoTrace) {
                Some(LuaSemanticDeclId::LuaDecl(key_id)) => {
                    let db = model.get_db();
                    db.get_decl_index().get_decl(&key_id).is_some_and(|key| key.is_local() && !key.is_param())
                        && db.get_reference_index().get_decl_references(&id, &key_id)
                            .is_some_and(|references| !references.mutable)
                }
                _ => false,
            }
        } else { false };
        if matches!(&resolved, Some(LuaMemberKey::Name(key)) if key.as_str() == name)
            && owner.as_ref() == Some(decl) && local {
            places.push(location(analysis, id, expr.syntax().text_range()));
        } else {
            unsafe_key = true;
        }
    }
    (places, unsafe_key)
}


fn query(analysis: &EmmyLuaAnalysis, cells: &[Cell], query: &Query) -> Value {
    let id = file_id(analysis, &query.cell);
    let model = analysis.compilation.get_semantic_model(id).unwrap();
    let at = TextSize::new(query.offset);
    if query.feature.as_deref() == Some("signatureHelp") {
        let help = cells.iter().find(|cell| cell.name == query.cell)
            .and_then(|cell| editor::signature_help(&model, at, &cell.source));
        return json!({"name": query.name, "signatureHelp": help});
    }
    let token = if query.feature.as_deref() == Some("complete") {
        model.get_root().syntax().token_at_offset(at).left_biased()
            .filter(|token| token.kind() == LuaTokenKind::TkName.into() || token.kind() == LuaTokenKind::TkDot.into())
            .or_else(|| model.get_root().syntax().token_at_offset(at).right_biased())
    } else {
        model.get_root().syntax().token_at_offset(at).right_biased()
    };
    let Some(token) = token else { return json!({"name": query.name, "error": "no token"}); };
    let info = model.get_semantic_info(NodeOrToken::Token(token.clone()));
    let string_target = string_key(&model, &token);
    let selected_name = string_target.as_ref().map(|(name, _)| name.as_str()).unwrap_or(token.text());
    let decl = string_target.as_ref().map(|(_, decl)| decl.clone()).or_else(|| {
        model.find_decl(NodeOrToken::Token(token.clone()), SemanticDeclLevel::NoTrace)
            .map(|decl| canonical_decl(&model, decl))
    });
    let hover = info.as_ref().map(|info| describe_type(&model, &info.typ, 2));
    let prefix = token.parent_ancestors().find_map(LuaIndexExpr::cast)
        .and_then(|index| index.get_prefix_expr()).and_then(|prefix| model.infer_expr(prefix).ok());
    let complete_type = prefix.as_ref().or_else(|| info.as_ref().map(|info| &info.typ));
    let completion: Vec<Value> = complete_type.and_then(|typ| model.get_member_infos(typ))
        .unwrap_or_default().iter().filter_map(|member| {
            let name = member.key.get_name()?;
            Some(json!({"name": name, "type": humanize_type(model.get_db(), &member.typ, RenderLevel::Detailed),
                "documentation": editor::documentation(&model, member.property_owner_id.as_ref(), &member.typ)}))
        }).collect();
    let auto_imports = if query.feature.as_deref() == Some("complete") {
        editor::auto_imports(analysis, &model, &token, &query.imports)
    } else { Vec::new() };
    let target = decl.as_ref().and_then(|decl| definition(analysis, decl, selected_name));
    let mut references = Vec::new();
    let mut quoted = Vec::new();
    let mut dynamic_keys = false;
    if let Some(decl) = &decl {
        for cell in cells {
            let other_id = file_id(analysis, &cell.name);
            let other = analysis.compilation.get_semantic_model(other_id).unwrap();
            if matches!(decl, LuaSemanticDeclId::Member(_)) {
                let (computed, unsafe_key) = computed_keys(analysis, &other, other_id, decl, selected_name);
                dynamic_keys |= unsafe_key;
                for place in computed {
                    references.push(place.clone());
                    quoted.push(place);
                }
            }
            for candidate in names(&other).filter(|candidate| candidate.text() == selected_name) {
                let candidate_decl = other.find_decl(NodeOrToken::Token(candidate.clone()), SemanticDeclLevel::NoTrace)
                    .map(|decl| canonical_decl(&other, decl));
                if candidate_decl.as_ref() == Some(decl) {
                    references.push(location(analysis, other_id, candidate.text_range()));
                }
            }
            for candidate in other.get_root().syntax().descendants_with_tokens().filter_map(NodeOrToken::into_token) {
                if let Some((name, candidate_decl)) = string_key(&other, &candidate) {
                    if name == selected_name && &candidate_decl == decl {
                        let place = location(analysis, other_id, candidate.text_range());
                        references.push(place.clone());
                        quoted.push(place);
                    }
                }
            }
        }
    }
    if let Some(target) = &target {
        if !references.contains(target) { references.push(target.clone()); }
    }
    let edits: Vec<Value> = references.iter().map(|reference| {
        let mut edit = reference.clone();
        edit["insert"] = if quoted.contains(reference) {
            json!(format!("\"{}\"", query.new_name))
        } else {
            json!(query.new_name)
        };
        edit
    }).collect();
    json!({"name": query.name, "token": selected_name, "token_range": location(analysis, id, token.text_range()), "decl": format!("{decl:?}"),
           "hover": hover, "completion": completion, "autoImports": auto_imports, "definition": target,
           "references": references, "rename": edits,
           "member": matches!(decl, Some(LuaSemanticDeclId::Member(_))), "dynamic_keys": dynamic_keys})
}

#[wasm_bindgen]
pub fn analyze_cells(input: &str) -> Result<String, JsValue> {
    let request: Request = serde_json::from_str(input).map_err(|error| JsValue::from_str(&error.to_string()))?;
    let mut analysis = EmmyLuaAnalysis::new();
    let mut config = Emmyrc::default();
    config.runtime.version = EmmyrcLuaVersion::Lua54;
    analysis.update_config(Arc::new(config));
    analysis.add_main_workspace(PathBuf::from("/workspace"));
    analysis.compilation.get_db_mut().get_module_index_mut().add_workspace_root(PathBuf::from("/std"), WorkspaceId::STD);
    let std_files = load_resource_from_include_dir().into_iter()
        .filter(|file| file.path.starts_with("std/") && file.path.ends_with(".lua"))
        .map(|file| (PathBuf::from(format!("/{}", file.path)), Some(file.content)))
        .collect();
    analysis.update_files_by_path(std_files);
    let value_module = r#"
---@class LuaArrayNull
local Null = {}
---@class TyperionValueDate
---@field value number
local Date = {}
---@class LuaCalendarDate
---@field value number
local CalendarDate = {}
---@class TyperionValueBytes
---@field value string
local Bytes = {}
---@class TyperionValueRows
---@field value table
---@field columns? table
local Rows = {}
local value = {}
---@type LuaArrayNull
value.null = Null
---@param milliseconds number
---@return TyperionValueDate
function value.date(milliseconds) end
---@param bytes string
---@return TyperionValueBytes
function value.bytes(bytes) end
---@param rows table
---@param columnTypes? table
---@return TyperionValueRows
function value.rows(rows, columnTypes) end
return value
"#;
    analysis.update_files_by_path(vec![
        (PathBuf::from("/workspace/typerion/value.lua"), Some(value_module.into())),
        (PathBuf::from("/workspace/typerion/input.lua"), Some(include_str!("input.lua").into())),
        (PathBuf::from("/workspace/typerion/view.lua"), Some(include_str!("view.lua").into())),
    ]);
    let files = request.stubs.iter().map(|stub| (
        PathBuf::from(format!("/workspace/{}.lua", stub.name.replace('.', "/"))), Some(stub.source.clone())
    )).chain(request.cells.iter().map(|cell| (
        PathBuf::from(format!("/workspace/cell/{}.lua", cell.name)), Some(cell.source.clone())
    ))).collect();
    analysis.update_files_by_path(files);
    let results: Vec<Value> = request.cells.iter().map(|cell| {
        let id = file_id(&analysis, &cell.name);
        let model = analysis.compilation.get_semantic_model(id).expect("semantic model");
        let export_type = model.get_module().and_then(|module| module.export_type.as_ref());
        let exports = export_type.map(|typ| describe_type(&model, typ, 3));
        let declarations: Vec<String> = export_type.and_then(|typ| model.get_member_infos(typ)).unwrap_or_default()
            .iter().filter_map(|member| {
                let name = member.key.get_name()?;
                let typ = typescript(&model, &member.typ, 8)?;
                Some(format!("export declare const {name}: {typ};"))
            }).collect();
        let diagnostics = analysis.diagnose_file(id, CancellationToken::new());
        json!({"name": cell.name, "exports": exports, "diagnostics": diagnostics,
               "typeGraph": export_type.map(|typ| type_graph(&model, typ, &mut Vec::new())),
               "declarations": declarations.join("\n")})
    }).collect();
    let queries: Vec<Value> = request.queries.iter().map(|q| query(&analysis, &request.cells, q)).collect();
    serde_json::to_string(&json!({"cells": results, "queries": queries}))
        .map_err(|error| JsValue::from_str(&error.to_string()))
}
