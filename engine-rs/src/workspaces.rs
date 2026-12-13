//! File-backed living-workspace persistence (std only, zero crates).
//!
//! Real workspaces are kept newest-first. Only empty history is trimmed.
//! Writes use a byte budget and atomic rename, never evicting tools to make room.

mod disk;
use self::disk::{load, persist, serialize_workspaces};
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::json::Json;

pub const MAX_WORKSPACES: usize = 12;
const MAX_ID_LEN: usize = 64;
const MAX_SCENARIO_ID_LEN: usize = 64;
const MAX_TITLE_CHARS: usize = 160;
const MAX_NOTE_CHARS: usize = 240;
const MAX_CODE_BYTES: usize = 200_000;
const MAX_PROMPT_CHARS: usize = 4_000;
const INVALID: &str = "invalid_workspace";
const STORAGE: &str = "storage_unavailable";

#[derive(Debug, Clone, PartialEq)]
pub struct SavedWorkspace {
    pub id: String,
    pub scenario_id: String,
    pub title: String,
    pub code: String,
    pub state: Json,
    pub patch_count: u64,
    pub updated_at: u64,
    pub status: String,
    pub note: String,
    /// The request that produced the workspace, kept for an honest "relaunch".
    pub prompt: Option<String>,
    /// Marker of a generation that had not finished when this was saved.
    pub run: Option<Json>,
    /// Engine selected when the workspace's originating request ran, even after it finished.
    pub via_ai: Option<bool>,
}

impl SavedWorkspace {
    fn from_body(value: &Json, now: u64) -> Result<SavedWorkspace, &'static str> {
        if !matches!(value, Json::Obj(_)) {
            return Err(INVALID);
        }
        let id = text_field(value, "id")?;
        if !valid_id(id) {
            return Err(INVALID);
        }
        let scenario_id = text_field(value, "scenarioId")?;
        if scenario_id.is_empty() || scenario_id.len() > MAX_SCENARIO_ID_LEN {
            return Err(INVALID);
        }
        let title = text_field(value, "title")?;
        let title_len = title.chars().count();
        if title_len == 0 || title_len > MAX_TITLE_CHARS {
            return Err(INVALID);
        }
        let run = run_field(value)?;
        let via_ai = optional_bool(value.get("viaAi"))?;
        let code = text_field(value, "code")?;
        // An unfinished generation may not have a single renderable line yet.
        if (code.is_empty() && run.is_none()) || code.len() > MAX_CODE_BYTES {
            return Err(INVALID);
        }
        let prompt = optional_prompt(value.get("prompt"))?;
        let state = match value.get("state") {
            None | Some(Json::Null) => Json::Obj(Vec::new()),
            Some(Json::Obj(entries)) => Json::Obj(entries.clone()),
            Some(_) => return Err(INVALID),
        };
        let patch_count = match value.get("patchCount") {
            None | Some(Json::Null) => 0,
            Some(number) => whole_number(number).ok_or(INVALID)?,
        };
        let updated_at = match value.get("updatedAt") {
            None | Some(Json::Null) => now,
            Some(number) => match whole_number(number).ok_or(INVALID)? {
                0 => now,
                stamp => stamp,
            },
        };
        let status = match value.get("status") {
            None | Some(Json::Null) => "exploring".to_string(),
            Some(Json::Str(s)) if s == "exploring" || s == "locked" => s.clone(),
            Some(_) => return Err(INVALID),
        };
        let note = match value.get("note") {
            None | Some(Json::Null) => String::new(),
            Some(Json::Str(s)) => s.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MAX_NOTE_CHARS).collect(),
            Some(_) => return Err(INVALID),
        };
        Ok(SavedWorkspace {
            id: id.to_string(), scenario_id: scenario_id.to_string(), title: title.to_string(),
            code: code.to_string(), state, patch_count, updated_at, status, note, prompt, run, via_ai,
        })
    }

    fn to_json(&self) -> Json {
        let mut fields = vec![
            ("id".to_string(), Json::Str(self.id.clone())),
            ("scenarioId".to_string(), Json::Str(self.scenario_id.clone())),
            ("title".to_string(), Json::Str(self.title.clone())),
            ("code".to_string(), Json::Str(self.code.clone())),
            ("state".to_string(), self.state.clone()),
            ("patchCount".to_string(), Json::Num(self.patch_count as f64)),
            ("updatedAt".to_string(), Json::Num(self.updated_at as f64)),
            ("status".to_string(), Json::Str(self.status.clone())),
            ("note".to_string(), Json::Str(self.note.clone())),
        ];
        if let Some(prompt) = &self.prompt {
            fields.push(("prompt".to_string(), Json::Str(prompt.clone())));
        }
        if let Some(run) = &self.run {
            fields.push(("run".to_string(), run.clone()));
        }
        if let Some(via_ai) = self.via_ai {
            fields.push(("viaAi".to_string(), Json::Bool(via_ai)));
        }
        Json::Obj(fields)
    }

    fn has_work(&self) -> bool {
        let code = self.code.trim();
        let empty = code.is_empty() || (code.len() < 128 && code.chars()
            .filter(|ch| !ch.is_whitespace()).collect::<String>().trim_end_matches(';') == "root=Surface([])");
        !empty || self.id.starts_with("ws-custom-") || self.status == "locked"
            || self.run.is_some() || self.prompt.is_some() || self.via_ai.is_some()
            || !self.note.is_empty() || self.patch_count > 0
            || matches!(&self.state, Json::Obj(entries) if !entries.is_empty())
    }
}

fn retain_recent(workspaces: &mut Vec<SavedWorkspace>) {
    workspaces.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    let protected = workspaces.iter().filter(|workspace| workspace.has_work()).count();
    let mut empty_slots = MAX_WORKSPACES.saturating_sub(protected).max(1);
    workspaces.retain(|workspace| workspace.has_work() || if empty_slots > 0 {
        empty_slots -= 1;
        true
    } else {
        false
    });
}

/// Thread-safe, file-backed store shared by every HTTP worker thread.
pub struct WorkspaceStore {
    dir: PathBuf,
    workspaces: Mutex<Vec<SavedWorkspace>>,
}

impl WorkspaceStore {
    /// Load `<dir>/workspaces.json`; missing or corrupt files start empty.
    pub fn new(dir: PathBuf) -> WorkspaceStore {
        let workspaces = load(&dir);
        WorkspaceStore {
            dir,
            workspaces: Mutex::new(workspaces),
        }
    }

    pub fn list_json(&self) -> String {
        let workspaces = self.lock();
        match serialize_workspaces(&workspaces, None) {
            Ok(rows) => format!(r#"{{"ok":true,"workspaces":{rows}}}"#),
            Err(_) => r#"{"ok":false,"error":"storage_unavailable"}"#.to_string(),
        }
    }

    pub fn upsert_from_body(&self, body: &str) -> Result<String, &'static str> {
        let now = now_millis();
        let parsed = Json::parse(body).map_err(|_| INVALID)?;
        if optional_bool(parsed.get("localOnly"))? == Some(true) {
            return Err(INVALID);
        }
        let workspace = SavedWorkspace::from_body(&parsed, now)?;

        let mut workspaces = self.lock();
        let snapshot = workspaces.clone();
        match workspaces.iter().position(|item| item.id == workspace.id) {
            Some(index) => workspaces[index] = workspace.clone(),
            None => workspaces.push(workspace.clone()),
        }
        retain_recent(&mut workspaces);
        if let Err(error) = persist(&self.dir, &workspaces) {
            *workspaces = snapshot;
            return Err(error);
        }
        Ok(Json::Obj(vec![
            ("ok".to_string(), Json::Bool(true)),
            ("workspace".to_string(), workspace.to_json()),
            ("count".to_string(), Json::Num(workspaces.len() as f64)),
        ])
        .to_json_string())
    }

    pub fn delete(&self, id: &str) -> Result<String, &'static str> {
        if !valid_id(id) {
            return Err(INVALID);
        }
        let mut workspaces = self.lock();
        let snapshot = workspaces.clone();
        let before = workspaces.len();
        workspaces.retain(|item| item.id != id);
        let removed = workspaces.len() != before;
        if removed {
            if let Err(error) = persist(&self.dir, &workspaces) {
                *workspaces = snapshot;
                return Err(error);
            }
        }
        Ok(Json::Obj(vec![
            ("ok".to_string(), Json::Bool(true)),
            ("removed".to_string(), Json::Bool(removed)),
            ("count".to_string(), Json::Num(workspaces.len() as f64)),
        ])
        .to_json_string())
    }

    fn lock(&self) -> MutexGuard<'_, Vec<SavedWorkspace>> {
        self.workspaces
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn text_field<'a>(value: &'a Json, key: &str) -> Result<&'a str, &'static str> {
    value.get(key).and_then(Json::as_str).ok_or(INVALID)
}

fn whole_number(value: &Json) -> Option<u64> {
    match value {
        Json::Num(number) if number.is_finite() && *number >= 0.0 && number.fract() == 0.0 => {
            Some(*number as u64)
        }
        _ => None,
    }
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_ID_LEN
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis().min(u128::from(u64::MAX)) as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests;

fn optional_prompt(value: Option<&Json>) -> Result<Option<String>, &'static str> {
    match value {
        None | Some(Json::Null) => Ok(None),
        Some(Json::Str(s)) if s.chars().count() <= MAX_PROMPT_CHARS => {
            Ok((!s.trim().is_empty()).then(|| s.clone()))
        }
        Some(_) => Err(INVALID),
    }
}

fn optional_bool(value: Option<&Json>) -> Result<Option<bool>, &'static str> {
    match value {
        None | Some(Json::Null) => Ok(None),
        Some(Json::Bool(flag)) => Ok(Some(*flag)),
        Some(_) => Err(INVALID),
    }
}

/// A pending request must carry its kind, start time, and optional engine.
fn run_field(value: &Json) -> Result<Option<Json>, &'static str> {
    let run = match value.get("run") {
        None | Some(Json::Null) => return Ok(None),
        Some(run @ Json::Obj(_)) => run,
        Some(_) => return Err(INVALID),
    };
    let prompt = optional_prompt(run.get("prompt"))?.ok_or(INVALID)?;
    let kind = match run.get("kind") {
        Some(Json::Str(kind)) if kind == "create" || kind == "refine" => kind.clone(),
        _ => return Err(INVALID),
    };
    let started_at = run.get("startedAt").and_then(whole_number).ok_or(INVALID)?;
    let mut fields = vec![
        ("prompt".to_string(), Json::Str(prompt)),
        ("kind".to_string(), Json::Str(kind)),
        ("startedAt".to_string(), Json::Num(started_at as f64)),
    ];
    if let Some(via_ai) = optional_bool(run.get("viaAi"))? {
        fields.push(("viaAi".to_string(), Json::Bool(via_ai)));
    }
    Ok(Some(Json::Obj(fields)))
}
