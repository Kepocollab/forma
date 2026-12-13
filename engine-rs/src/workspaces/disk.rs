use super::{now_millis, retain_recent, SavedWorkspace, STORAGE};
use crate::json::Json;
use std::fs;
use std::path::Path;

const STORE_FILE: &str = "workspaces.json";
const STORE_TEMP: &str = "workspaces.json.tmp";
// The old 12-entry store was at most roughly 12 MiB through the 1 MiB request cap.
const MAX_STORE_BYTES: usize = 16 * 1024 * 1024;

pub(super) fn load(dir: &Path) -> Vec<SavedWorkspace> {
    let Ok(text) = fs::read_to_string(dir.join(STORE_FILE)) else {
        return Vec::new();
    };
    let Ok(Json::Arr(rows)) = Json::parse(&text) else {
        return Vec::new();
    };
    let now = now_millis();
    let mut workspaces: Vec<SavedWorkspace> = rows.iter()
        .filter_map(|row| SavedWorkspace::from_body(row, now).ok()).collect();
    retain_recent(&mut workspaces);
    workspaces
}

/// Serialize a row at a time; don't clone all workspace state to encode a response.
pub(super) fn serialize_workspaces(workspaces: &[SavedWorkspace], limit: Option<usize>) -> Result<String, &'static str> {
    let mut payload = String::from("[");
    for (i, workspace) in workspaces.iter().enumerate() {
        let row = workspace.to_json().to_json_string();
        let comma = usize::from(i > 0);
        if limit.is_some_and(|max| payload.len() + comma + row.len() + 1 > max) {
            return Err(STORAGE);
        }
        if i > 0 { payload.push(','); }
        payload.push_str(&row);
    }
    payload.push(']');
    Ok(payload)
}

pub(super) fn persist(dir: &Path, workspaces: &[SavedWorkspace]) -> Result<(), &'static str> {
    let payload = serialize_workspaces(workspaces, Some(MAX_STORE_BYTES))?;
    fs::create_dir_all(dir).map_err(|_| STORAGE)?;
    let temp = dir.join(STORE_TEMP);
    let target = dir.join(STORE_FILE);
    fs::write(&temp, payload.as_bytes()).map_err(|_| STORAGE)?;
    fs::rename(&temp, &target).map_err(|_| STORAGE)
}
