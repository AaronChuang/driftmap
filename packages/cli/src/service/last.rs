//! The last extraction of each projection and revision a viewer job made, kept so a viewer opened again shows it at
//! once, marked as updating, while the job that replaces it runs. Unlike the extraction cache, an entry is found by the
//! projection and the revision a viewer asks for, whatever build or definition made it: it is only ever shown as the
//! last result, never served as a current one.

use std::{
    fs,
    path::{Path, PathBuf},
};

use anyhow::Result;
use axum::{http::StatusCode, response::Response};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use super::{
    http::{HttpError, json_response, query_value},
    state::{ServiceState, blocking_runner},
};
use crate::runtime::Runner;

/// How many last extractions are kept for a repository; the oldest go first.
const KEPT: usize = 24;

/// Where the last extraction of `projection` at the revision a viewer names `reference` is kept.
fn file(runner: &Runner, projection: &str, reference: &str) -> Result<PathBuf> {
    let directory = directory(runner)?;
    let name = format!("{:x}", Sha256::digest(format!("{projection}\0{reference}").as_bytes()));
    Ok(directory.join(format!("{}.json", &name[..32])))
}

/// This repository's last extractions.
fn directory(runner: &Runner) -> Result<PathBuf> {
    Ok(runner
        .cache_base()?
        .join("last")
        .join(crate::extraction_cache::repository_name(&runner.common_directory()?)))
}

/// Keeps `document` as the last extraction of `projection` at `reference`, written whole or not at all, and lets go of
/// the oldest beyond [`KEPT`]. A failure to keep it never fails the job.
pub(super) fn remember(runner: &Runner, projection: &str, reference: &str, document: &Value) {
    let _ = write(runner, projection, reference, document);
}

fn write(runner: &Runner, projection: &str, reference: &str, document: &Value) -> Result<()> {
    let path = file(runner, projection, reference)?;
    let directory = path.parent().map(Path::to_path_buf).unwrap_or_default();
    fs::create_dir_all(&directory)?;
    let staged = path.with_extension(format!("{}.partial", std::process::id()));
    fs::write(&staged, serde_json::to_vec(document)?)?;
    fs::rename(&staged, &path)?;
    let mut kept: Vec<(std::time::SystemTime, PathBuf)> = fs::read_dir(&directory)?
        .filter_map(Result::ok)
        .filter(|entry| entry.path().extension().is_some_and(|extension| extension == "json"))
        .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path())))
        .collect();
    kept.sort_by_key(|(modified, _)| std::cmp::Reverse(*modified));
    for (_, old) in kept.into_iter().skip(KEPT) {
        let _ = fs::remove_file(old);
    }
    Ok(())
}

/// `GET /api/last?projection=ID&ref=REVISION`: the last extraction a viewer job made of the projection at that
/// revision (`{"extraction": …}`), or 404 when there is none.
pub(super) async fn read(state: &ServiceState, query: Option<&str>) -> Result<Response, HttpError> {
    if state.document.is_some() {
        return Err(HttpError::new(StatusCode::NOT_FOUND, "A saved document has no last extractions"));
    }
    let projection = query_value(query, "projection")?.ok_or_else(|| HttpError::new(StatusCode::BAD_REQUEST, "projection is required"))?;
    let reference = query_value(query, "ref")?.ok_or_else(|| HttpError::new(StatusCode::BAD_REQUEST, "ref is required"))?;
    let document = blocking_runner(state, move |runner| {
        let path = file(&runner, &projection, &reference)?;
        Ok(fs::read(path).ok().and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok()))
    })
    .await?;
    match document {
        Some(document) => Ok(json_response(StatusCode::OK, json!({"extraction": document}))),
        None => Err(HttpError::new(StatusCode::NOT_FOUND, "No last extraction")),
    }
}
