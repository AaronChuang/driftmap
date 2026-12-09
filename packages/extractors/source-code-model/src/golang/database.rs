//! SQL through `database/sql` and sqlx, and GORM's queries and writes, with the tables GORM reads an own struct as:
//! its `TableName`, else its name in snake case and plural.

use super::flow::Flow;
use super::index::Index;
use super::ir::Expr;
use super::text::known;
use super::types::{Place, Ty, Typed, Types};

/// The table of the own struct an expression holds or points to (`&user`, `&[]Article{}`).
pub fn table_of(types: &Types<'_, '_>, place: &Place<'_>, expr: &Expr) -> Option<String> {
    let own = match types.typed(place, expr) {
        Typed::Value(Ty::Own(ty)) => ty,
        Typed::Value(Ty::Slice(element)) => match *element {
            Ty::Own(ty) => ty,
            _ => return None,
        },
        _ => return None,
    };
    Some(table(types.index, own))
}

/// A GORM model's table: what its `TableName` method returns, else its name in snake case and plural.
pub fn table(index: &Index<'_>, ty: usize) -> String {
    if let Some(super::index::Method::Body(info)) = index.method(ty, "TableName") {
        let returned = info.function.body.iter().find_map(first_text);
        if let Some(name) = returned {
            return name;
        }
    }
    plural(&snake(&index.types[ty].decl.name))
}

/// The first string literal in an expression: what `return "users"` returns.
fn first_text(expr: &Expr) -> Option<String> {
    match expr {
        Expr::Text(text) => Some(text.clone()),
        other => other.children().into_iter().find_map(first_text),
    }
}

fn snake(name: &str) -> String {
    let mut out = String::new();
    let chars: Vec<char> = name.chars().collect();
    for (at, c) in chars.iter().enumerate() {
        if c.is_uppercase() {
            let after_lower = at > 0 && chars[at - 1].is_lowercase();
            let before_lower = at > 0 && chars.get(at + 1).is_some_and(|n| n.is_lowercase()) && chars[at - 1].is_uppercase();
            if after_lower || before_lower {
                out.push('_');
            }
            out.extend(c.to_lowercase());
        } else {
            out.push(*c);
        }
    }
    out
}

fn plural(name: &str) -> String {
    if let Some(stem) = name.strip_suffix('y')
        && !stem.ends_with(['a', 'e', 'i', 'o', 'u'])
    {
        return format!("{stem}ies");
    }
    if name.ends_with(['s', 'x']) || name.ends_with("ch") || name.ends_with("sh") {
        return format!("{name}es");
    }
    format!("{name}s")
}

/// GORM's methods that read rows, and those that write the entity they are given.
const GORM_READS: &[&str] = &[
    "Find",
    "First",
    "Last",
    "Take",
    "Scan",
    "Count",
    "Pluck",
    "FirstOrInit",
    "FirstOrCreate",
    "Rows",
    "Row",
];

const GORM_WRITES: &[&str] = &["Create", "Save", "Delete", "Updates", "Update", "UpdateColumn", "UpdateColumns"];

/// A GORM chain after one more method: `Model(&User{})` and `Table("users")` name its table.
pub(super) fn gorm_chain(types: &Types<'_, '_>, place: &Place<'_>, table: &str, name: &str, arguments: &[Expr]) -> Typed {
    let table = match name {
        "Model" => arguments
            .first()
            .and_then(|a| table_of(types, place, a))
            .unwrap_or_else(|| table.to_owned()),
        "Table" => arguments
            .first()
            .and_then(|a| known(types, place, a))
            .unwrap_or_else(|| table.to_owned()),
        _ => table.to_owned(),
    };
    Typed::Spec(format!("gorm:{table}"))
}

/// `db.QueryContext(ctx, "SELECT …")`, sqlx's `db.Get(&dest, "SELECT …")`
pub(super) fn sql(flow: &mut Flow<'_, '_>, method: &str, arguments: &[Expr], sqlx: bool) {
    let base = method.trim_end_matches("Context");
    let skip = usize::from(base != method);
    let at = match base {
        "Query" | "QueryRow" | "Exec" | "Prepare" | "Queryx" | "QueryRowx" | "MustExec" | "NamedExec" | "NamedQuery" | "Preparex"
        | "PrepareNamed" => skip,
        "Get" | "Select" if sqlx => skip + 1,
        _ => return,
    };
    let text = arguments.get(at).and_then(|a| flow.known(a));
    let api = if sqlx { "sqlx" } else { "database/sql" };
    flow.statement(api, text.as_deref());
}

pub(super) fn gorm(flow: &mut Flow<'_, '_>, table: &str, method: &str, arguments: &[Expr]) {
    if GORM_READS.contains(&method) {
        let table = if table.is_empty() {
            arguments.first().and_then(|a| flow.table_of(a)).unwrap_or_default()
        } else {
            table.to_owned()
        };
        let tables: Vec<String> = if table.is_empty() { Vec::new() } else { vec![table.clone()] };
        let label = if table.is_empty() {
            "select".to_owned()
        } else {
            format!("select {table}")
        };
        flow.query("gorm", &label, tables);
    } else if GORM_WRITES.contains(&method) {
        let entity = arguments.first().and_then(|a| flow.own_type(a));
        if let Some(entity) = entity {
            flow.persists(entity, &method.to_ascii_lowercase());
        } else if !table.is_empty() {
            flow.query("gorm", &format!("{} {table}", method.to_ascii_lowercase()), vec![table.to_owned()]);
        }
    } else if matches!(method, "Raw" | "Exec") {
        let text = arguments.first().and_then(|a| flow.known(a));
        flow.statement("gorm", text.as_deref());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_model_is_named_as_gorm_names_its_table() {
        assert_eq!(plural(&snake("UserModel")), "user_models");
        assert_eq!(plural(&snake("ArticleUserModel")), "article_user_models");
        assert_eq!(plural(&snake("Category")), "categories");
        assert_eq!(plural(&snake("HTTPLog")), "http_logs");
    }
}
