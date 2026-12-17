use super::FieldType::*;
use super::{DataRule, field};

pub(super) const TYPE: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "entities",
    kinds: Some(&["type"]),
    fields: &[
        field("typeKind", String, false),
        field("namespace", NullableString, false),
        field("signature", String, false),
        field("project", String, false),
        field("stub", Boolean, false),
        field("assembly", String, false),
        field("annotations", Strings, false),
        field("routes", Strings, false),
    ],
};

pub(super) const MEMBER: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "entities",
    kinds: Some(&["member"]),
    fields: &[
        field("memberKind", Enum(&["field", "property", "event", "constructor", "method"]), false),
        field("signature", String, false),
        field("type", String, false),
        field("returns", String, false),
        field("sourceHash", String, false),
        field("branches", Number, false),
        field("entry", Enum(&["http", "background", "ui", "grpc"]), false),
        field("triggers", Strings, false),
        field("route", String, false),
        field("httpMethod", String, false),
        field("rpc", String, false),
        field("reads", Strings, false),
        field("annotations", Strings, false),
        field("stub", Boolean, false),
        field("assembly", String, false),
    ],
};

pub(super) const SQL: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "entities",
    kinds: Some(&["sql"]),
    fields: &[
        field("api", String, false),
        field("text", NullableString, false),
        field("tables", Strings, false),
        field("via", NullableString, false),
    ],
};

pub(super) const EXTERNAL: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "entities",
    kinds: Some(&["external"]),
    fields: &[
        field("category", Enum(&["http", "mail", "package", "grpc"]), false),
        field("method", NullableString, false),
        field("target", NullableString, false),
        field("assembly", NullableString, false),
        field("via", String, false),
    ],
};

pub(super) const SERVICE: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "entities",
    kinds: Some(&["service"]),
    fields: &[
        field("name", String, false),
        field("source", Strings, false),
        field("directory", String, false),
        field("image", String, false),
        field("ports", Strings, false),
    ],
};

pub(super) const CALLS: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "relationships",
    kinds: Some(&["calls"]),
    fields: &[field("order", Number, false)],
};

pub(super) const ASSIGNS: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "relationships",
    kinds: Some(&["assigns"]),
    fields: &[field("in", String, false)],
};

pub(super) const SETS: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "relationships",
    kinds: Some(&["sets"]),
    fields: &[field("value", String, false)],
};

pub(super) const PERSISTS: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "relationships",
    kinds: Some(&["persists"]),
    fields: &[field("operation", String, false)],
};

pub(super) const HOLDS: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "relationships",
    kinds: Some(&["holds"]),
    fields: &[field("member", String, false)],
};

pub(super) const REQUESTS: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "relationships",
    kinds: Some(&["requests"]),
    fields: &[field("external", String, false), field("candidate", Boolean, false)],
};

pub(super) const CONNECTS: DataRule = DataRule {
    schema: "architecture/v0",
    vocabulary: Some("code-model/v0"),
    collection: "relationships",
    kinds: Some(&["connects"]),
    fields: &[field("protocols", Strings, false), field("via", Strings, false)],
};
