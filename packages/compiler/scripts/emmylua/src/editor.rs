use emmylua_code_analysis::{
    collect_callable_overload_groups, humanize_type, EmmyLuaAnalysis, LuaFunctionType, LuaSemanticDeclId,
    LuaType, RenderLevel, SemanticDeclLevel, SemanticModel,
};
use emmylua_parser::{LuaAstNode, LuaCallExpr, LuaNameExpr, LuaSyntaxToken, LuaTokenKind};
use rowan::{NodeOrToken, TextSize};
use serde_json::{json, Value};

pub(super) fn documentation(model: &SemanticModel<'_>, owner: Option<&LuaSemanticDeclId>, typ: &LuaType) -> Option<String> {
    let db = model.get_db();
    let mut parts = Vec::new();
    if let Some(description) = owner.and_then(|owner| db.get_property_index().get_property(owner))
        .and_then(|property| property.description()) {
        parts.push(description.clone());
    }
    if let LuaType::Signature(id) = typ {
        if let Some(signature) = db.get_signature_index().get(id) {
            for index in 0..signature.params.len() {
                if let Some(param) = signature.param_docs.get(&index) {
                    if let Some(description) = &param.description {
                        parts.push(format!("`{}`: {}", param.name, description));
                    }
                }
            }
            for result in &signature.return_docs {
                if let Some(description) = &result.description {
                    parts.push(description.clone());
                }
            }
        }
    }
    if parts.is_empty() { None } else { Some(parts.join("\n\n")) }
}

pub(super) fn auto_imports(analysis: &EmmyLuaAnalysis, model: &SemanticModel<'_>, token: &LuaSyntaxToken, modules: &[String]) -> Vec<Value> {
    if token.parent().and_then(LuaNameExpr::cast).is_none() { return Vec::new(); }
    let db = model.get_db();
    let Some(scope) = db.get_decl_index().get_decl_tree(&model.get_file_id()) else { return Vec::new(); };
    let at = token.text_range().start();
    if scope.find_local_decl("require", at).is_some() || scope.find_local_decl("_ENV", at).is_some() {
        return Vec::new();
    }
    modules.iter().flat_map(|name| {
        let Some(module) = db.get_module_index().find_module(name) else { return Vec::new(); };
        let Some(typ) = &module.export_type else { return Vec::new(); };
        let Some(owner) = analysis.compilation.get_semantic_model(module.file_id) else { return Vec::new(); };
        owner.get_member_infos(typ).unwrap_or_default().iter().filter_map(|member| {
            let field = member.key.get_name()?;
            if scope.find_local_decl(&field, at).is_some() || db.get_global_index().is_exist_global_decl(&field) {
                return None;
            }
            Some(json!({"name": field, "module": name,
                "type": humanize_type(db, &member.typ, RenderLevel::Detailed),
                "documentation": documentation(&owner, member.property_owner_id.as_ref(), &member.typ)}))
        }).collect::<Vec<_>>()
    }).collect()
}

pub(super) fn signature_help(model: &SemanticModel<'_>, at: TextSize, source: &str) -> Option<Value> {
    let at = TextSize::new(source.get(..u32::from(at) as usize)?.trim_end().len() as u32);
    let call = model.get_root().syntax().descendants().filter_map(LuaCallExpr::cast)
        .filter(|call| {
            let Some(args) = call.get_args_list() else { return false; };
            if args.is_single_arg_no_parens() || args.get_range().start() >= at || args.get_range().end() < at {
                return false;
            }
            !args.syntax().children_with_tokens().filter_map(NodeOrToken::into_token)
                .any(|token| token.kind() == LuaTokenKind::TkRightParen.into() && token.text_range().end() <= at)
        })
        .min_by_key(|call| call.get_range().len())?;
    let args = call.get_args_list()?;
    let active = args.syntax().children_with_tokens().filter_map(NodeOrToken::into_token)
        .filter(|token| token.kind() == LuaTokenKind::TkComma.into() && token.text_range().end() <= at).count();
    let prefix = call.get_prefix_expr()?;
    let typ = model.infer_expr(prefix.clone()).ok()?;
    let owner = model.find_decl(NodeOrToken::Node(prefix.syntax().clone()), SemanticDeclLevel::NoTrace);
    let docs = documentation(model, owner.as_ref(), &typ);
    let selected = model.infer_call_expr_func(call.clone(), Some(active + 1));
    let mut groups = Vec::new();
    let _ = collect_callable_overload_groups(model.get_db(), &typ, &mut groups);
    let mut functions = Vec::new();
    if let Some(function) = selected { functions.push(function); }
    for function in groups.into_iter().flatten() {
        if !functions.contains(&function) { functions.push(function); }
    }
    let name = prefix.syntax().text().to_string();
    let signatures: Vec<Value> = functions.iter().map(|function| {
        signature(model, function, &name, call.is_colon_call(), active, docs.as_deref())
    }).collect();
    if signatures.is_empty() { return None; }
    Some(json!({"signatures": signatures, "activeSignature": 0}))
}

fn signature(model: &SemanticModel<'_>, function: &LuaFunctionType, name: &str, is_colon_call: bool, active: usize, docs: Option<&str>) -> Value {
    let mut label = format!("{}(", name);
    let mut cursor = name.encode_utf16().count() + 1;
    let mut parameters = Vec::new();
    if function.is_colon_define() && !is_colon_call {
        label.push_str("self");
        parameters.push(json!({"from": cursor, "to": cursor + 4}));
        cursor += 4;
    }
    for (index, (name, typ)) in function.get_params().iter().enumerate() {
        if index == 0 && is_colon_call && !function.is_colon_define() { continue; }
        if !parameters.is_empty() { label.push_str(", "); cursor += 2; }
        let from = cursor;
        label.push_str(name);
        cursor += name.encode_utf16().count();
        if let Some(typ) = typ {
            let rendered = humanize_type(model.get_db(), typ, RenderLevel::Detailed);
            label.push_str(": ");
            label.push_str(&rendered);
            cursor += 2 + rendered.encode_utf16().count();
        }
        parameters.push(json!({"from": from, "to": cursor}));
    }
    label.push_str("): ");
    label.push_str(&humanize_type(model.get_db(), function.get_ret(), RenderLevel::Detailed));
    let mut result = json!({"label": label, "parameters": parameters});
    if let Some(docs) = docs { result["documentation"] = json!(docs); }
    if !parameters.is_empty() { result["activeParameter"] = json!(active.min(parameters.len() - 1)); }
    result
}
