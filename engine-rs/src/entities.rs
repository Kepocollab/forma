//! Thread-safe, file-backed Shared Entity Store and HTTP endpoints (std only).

mod actions;
pub mod codec;
pub mod dispatcher;
pub mod model;
#[cfg(test)]
mod tests;

use std::collections::BTreeMap;
use std::io;
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

use actions::{parse_action, INVALID_ACTION};
use codec::{graph_to_json, load_store, persist_store, STORAGE_ERR};
use model::{valid_id, ActionResult, EntityAction, WorkspaceEntities};

use crate::http;
use crate::json::{quote, Json};

const INVALID_WORKSPACE: &str = "invalid_workspace";
const INVALID_JSON: &str = "invalid_json";

pub struct EntityStore {
    dir: PathBuf,
    workspaces: Mutex<BTreeMap<String, WorkspaceEntities>>,
}

impl EntityStore {
    pub fn new(dir: PathBuf) -> Self {
        let workspaces = load_store(&dir);
        Self { dir, workspaces: Mutex::new(workspaces) }
    }

    pub fn get_json(&self, workspace_id: &str) -> Result<String, &'static str> {
        if !valid_id(workspace_id) { return Err(INVALID_WORKSPACE); }
        let map = self.lock();
        let ws = map.get(workspace_id);
        let graph = ws.map(|w| graph_to_json(&w.graph)).unwrap_or_else(|| graph_to_json(&Default::default()));
        let (can_undo, can_redo) = ws.map_or((false, false), |w| (!w.history.is_empty(), !w.redo_stack.is_empty()));
        Ok(Json::Obj(vec![
            ("ok".into(), Json::Bool(true)),
            ("workspaceId".into(), Json::Str(workspace_id.into())),
            ("graph".into(), graph),
            ("canUndo".into(), Json::Bool(can_undo)),
            ("canRedo".into(), Json::Bool(can_redo)),
        ]).to_json_string())
    }

    pub fn dispatch_body(&self, body: &str) -> Result<String, &'static str> {
        let payload = Json::parse(body).map_err(|_| INVALID_JSON)?;
        if !matches!(payload, Json::Obj(_)) { return Err(INVALID_JSON); }
        let ws_id = extract_workspace_id(&payload)?;
        let actions = extract_actions(&payload)?;
        let mut map = self.lock();
        let prev_entry = map.get(&ws_id).cloned();
        let res = {
            let entry = map.entry(ws_id.clone()).or_default();
            dispatcher::dispatch_batch(entry, actions)
        };
        if res.ok && res.mutated {
            if let Err(err) = persist_store(&self.dir, &map) {
                restore_entry(&mut map, &ws_id, prev_entry);
                return Err(err);
            }
        } else if prev_entry.is_none() && !res.mutated {
            map.remove(&ws_id);
        }
        let ws = map.get(&ws_id);
        Ok(action_response_json(&res, ws))
    }

    pub fn step_body(&self, body: &str, is_undo: bool) -> Result<String, &'static str> {
        let ws_id = if body.trim().is_empty() {
            "default".to_string()
        } else {
            let payload = Json::parse(body).map_err(|_| INVALID_JSON)?;
            if !matches!(payload, Json::Obj(_)) { return Err(INVALID_JSON); }
            extract_workspace_id(&payload)?
        };
        let mut map = self.lock();
        let prev_entry = map.get(&ws_id).cloned();
        let res = if let Some(entry) = map.get_mut(&ws_id) {
            if is_undo { dispatcher::undo(entry) } else { dispatcher::redo(entry) }
        } else {
            ActionResult { warnings: vec![if is_undo { "Nothing to undo" } else { "Nothing to redo" }.into()], ..ActionResult::ok(false) }
        };
        if res.ok && res.mutated {
            if let Err(err) = persist_store(&self.dir, &map) {
                restore_entry(&mut map, &ws_id, prev_entry);
                return Err(err);
            }
        }
        Ok(action_response_json(&res, map.get(&ws_id)))
    }

    fn lock(&self) -> MutexGuard<'_, BTreeMap<String, WorkspaceEntities>> {
        self.workspaces.lock().unwrap_or_else(|p| p.into_inner())
    }
}

fn restore_entry(map: &mut BTreeMap<String, WorkspaceEntities>, ws_id: &str, prev: Option<WorkspaceEntities>) {
    match prev { Some(e) => { map.insert(ws_id.to_string(), e); } None => { map.remove(ws_id); } }
}

fn action_response_json(res: &ActionResult, ws: Option<&WorkspaceEntities>) -> String {
    let graph = ws.map(|w| graph_to_json(&w.graph)).unwrap_or_else(|| graph_to_json(&Default::default()));
    let (can_undo, can_redo) = ws.map_or((false, false), |w| (!w.history.is_empty(), !w.redo_stack.is_empty()));
    let str_arr = |v: &[String]| Json::Arr(v.iter().map(|s| Json::Str(s.clone())).collect());
    Json::Obj(vec![
        ("ok".into(), Json::Bool(res.ok)),
        ("graph".into(), graph),
        ("conflicts".into(), str_arr(&res.conflicts)),
        ("warnings".into(), str_arr(&res.warnings)),
        ("createdIds".into(), str_arr(&res.created_ids)),
        ("canUndo".into(), Json::Bool(can_undo)),
        ("canRedo".into(), Json::Bool(can_redo)),
    ]).to_json_string()
}

fn extract_workspace_id(payload: &Json) -> Result<String, &'static str> {
    match payload.get("workspaceId").or_else(|| payload.get("workspace")) {
        None | Some(Json::Null) => Ok("default".into()),
        Some(Json::Str(id)) if valid_id(id) => Ok(id.clone()),
        Some(_) => Err(INVALID_WORKSPACE),
    }
}

fn extract_actions(payload: &Json) -> Result<Vec<EntityAction>, &'static str> {
    if let Some(arr) = payload.get("actions") {
        let Json::Arr(items) = arr else { return Err(INVALID_ACTION); };
        return items.iter().map(parse_action).collect();
    }
    if let Some(single) = payload.get("action") {
        return Ok(vec![parse_action(single)?]);
    }
    Err(INVALID_ACTION)
}

pub fn workspace_from_query(query: Option<&str>) -> Result<String, &'static str> {
    let Some(q) = query else { return Ok("default".into()); };
    for seg in q.split('&').filter(|s| !s.is_empty()) {
        let (k, v) = seg.split_once('=').unwrap_or((seg, ""));
        if k == "workspace" {
            let decoded = percent_decode(v);
            return if valid_id(&decoded) { Ok(decoded) } else { Err(INVALID_WORKSPACE) };
        }
    }
    Ok("default".into())
}

fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let (mut out, mut i) = (Vec::with_capacity(bytes.len()), 0);
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (hex(bytes[i + 1]), hex(bytes[i + 2])) {
                out.push((h << 4) | l); i += 3; continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' '); i += 1; continue;
        }
        out.push(bytes[i]); i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex(b: u8) -> Option<u8> {
    match b { b'0'..=b'9' => Some(b - b'0'), b'a'..=b'f' => Some(b - b'a' + 10), b'A'..=b'F' => Some(b - b'A' + 10), _ => None }
}

pub fn handle_get(stream: &mut TcpStream, store: &EntityStore, query: Option<&str>, cors_origin: Option<&str>) -> io::Result<()> {
    let res = workspace_from_query(query).and_then(|id| store.get_json(&id));
    respond(stream, res, cors_origin)
}

pub fn handle_action(stream: &mut TcpStream, store: &EntityStore, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    respond(stream, store.dispatch_body(body), cors_origin)
}

pub fn handle_undo(stream: &mut TcpStream, store: &EntityStore, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    respond(stream, store.step_body(body, true), cors_origin)
}

pub fn handle_redo(stream: &mut TcpStream, store: &EntityStore, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    respond(stream, store.step_body(body, false), cors_origin)
}

fn respond(stream: &mut TcpStream, result: Result<String, &'static str>, cors_origin: Option<&str>) -> io::Result<()> {
    match result {
        Ok(body) => http::write_json(stream, 200, &body, cors_origin),
        Err(code) => {
            let status = if code == STORAGE_ERR { 503 } else { 400 };
            http::write_json(stream, status, &format!(r#"{{"ok":false,"error":{}}}"#, quote(code)), cors_origin)
        }
    }
}

/// Peek the HTTP/1.1 request line without consuming bytes so `http::read_request`
/// stays intact while endpoints can inspect `?query` parameters.
pub fn peek_query(stream: &TcpStream) -> Option<String> {
    let mut buf = [0u8; 8192];
    for attempt in 0..8 {
        let n = stream.peek(&mut buf).ok()?;
        if n == 0 { return None; }
        if let Some(pos) = buf[..n].iter().position(|&b| b == b'\n') {
            let line = std::str::from_utf8(&buf[..pos]).ok()?;
            let target = line.split_whitespace().nth(1)?;
            return target.split_once('?').map(|(_, q)| q.to_string());
        }
        if n == buf.len() { break; }
        if attempt < 7 { std::thread::sleep(std::time::Duration::from_millis(1)); }
    }
    None
}
