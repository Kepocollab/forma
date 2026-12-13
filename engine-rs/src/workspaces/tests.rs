mod continuity;

use super::{WorkspaceStore, MAX_WORKSPACES};
use crate::json::Json;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static NEXT_DIR: AtomicUsize = AtomicUsize::new(0);

/// Isolated temp dir that removes itself, even when a test panics.
struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(tag: &str) -> TempDir {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|e| e.as_nanos()).unwrap_or(0);
        let slot = NEXT_DIR.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("forma-workspaces-{tag}-{}-{stamp}-{slot}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        TempDir { path }
    }
    fn store(&self) -> WorkspaceStore { WorkspaceStore::new(self.path.clone()) }
    fn path(&self) -> &Path { &self.path }
    fn file(&self) -> PathBuf { self.path.join("workspaces.json") }
}

impl Drop for TempDir {
    fn drop(&mut self) { let _ = fs::remove_dir_all(&self.path); }
}

fn body(id: &str, updated_at: u64) -> String {
    format!(r#"{{"id":"{id}","scenarioId":"savings","title":"Workspace {id}","code":"root = Surface([header])","patchCount":2,"updatedAt":{updated_at}}}"#)
}
fn parse(text: &str) -> Json { Json::parse(text).expect("valid json response") }
fn list_items(store: &WorkspaceStore) -> Vec<Json> {
    match parse(&store.list_json()).get("workspaces") {
        Some(Json::Arr(items)) => items.clone(),
        other => panic!("expected workspaces array, got {other:?}"),
    }
}
fn list_ids(store: &WorkspaceStore) -> Vec<String> {
    list_items(store).iter().filter_map(|i| i.get("id").and_then(Json::as_str).map(str::to_string)).collect()
}
fn count_of(payload: &Json) -> u64 { payload.get("count").and_then(Json::as_f64).expect("count") as u64 }
fn field<'a>(payload: &'a Json, key: &str) -> &'a Json {
    payload.get("workspace").and_then(|w| w.get(key)).unwrap_or_else(|| panic!("missing workspace.{key}"))
}
fn rejects(store: &WorkspaceStore, body: &str) { assert!(store.upsert_from_body(body).is_err(), "accepted {body}"); }

#[test]
fn json_serializer_covers_every_shape() {
    assert_eq!(Json::Null.to_json_string(), "null");
    assert_eq!(Json::Bool(true).to_json_string(), "true");
    assert_eq!(Json::Bool(false).to_json_string(), "false");
    assert_eq!(Json::Num(42.0).to_json_string(), "42");
    assert_eq!(Json::Num(-7.0).to_json_string(), "-7");
    assert_eq!(Json::Num(2.5).to_json_string(), "2.5");
    assert_eq!(Json::Num(f64::NAN).to_json_string(), "null");
    assert_eq!(Json::Num(f64::INFINITY).to_json_string(), "null");
    assert_eq!(Json::Num(f64::NEG_INFINITY).to_json_string(), "null");
    assert_eq!(Json::Str("a\"b\n".to_string()).to_json_string(), r#""a\"b\n""#);

    let nested = parse(r#"{"$focus":22,"$form":{"name":"Ada","ok":true},"$list":[null,1.5]}"#);
    let encoded = nested.to_json_string();
    assert_eq!(
        encoded,
        r#"{"$focus":22,"$form":{"name":"Ada","ok":true},"$list":[null,1.5]}"#
    );
    assert_eq!(Json::parse(&encoded).expect("round trip"), nested);
}

#[test]
fn upsert_round_trips_nested_state_and_persists() {
    let dir = TempDir::new("state");
    let store = dir.store();
    let state = r#"{"$focus":22,"$rate":1.5,"$flag":false,"$note":"maker \"mornings\"","$form":{"name":"Ada","hours":7.25,"nested":{"ok":true}},"$list":[1,2,3]}"#;
    let body = format!(
        r#"{{"id":"ws_state","scenarioId":"savings","title":"State shapes","code":"root = Surface([header])","state":{state},"patchCount":4,"updatedAt":1700000000000}}"#
    );
    let response = parse(&store.upsert_from_body(&body).expect("upsert"));
    assert_eq!(count_of(&response), 1);
    assert_eq!(field(&response, "patchCount").as_f64(), Some(4.0));
    assert_eq!(
        field(&response, "updatedAt").as_f64(),
        Some(1_700_000_000_000.0)
    );
    assert_eq!(field(&response, "state"), &parse(state));
    assert_eq!(list_ids(&dir.store()), vec!["ws_state".to_string()]);
}

#[test]
fn defaults_apply_for_missing_state_and_timestamps() {
    let dir = TempDir::new("defaults");
    let store = dir.store();
    let minimal = r#"{"id":"ws_min","scenarioId":"laptop","title":"Minimal","code":"root = Surface([])"}"#;
    let response = parse(&store.upsert_from_body(minimal).expect("upsert"));
    assert_eq!(field(&response, "state"), &Json::Obj(Vec::new()));
    assert_eq!(field(&response, "patchCount").as_f64(), Some(0.0));
    let stamp = field(&response, "updatedAt").as_f64().expect("updatedAt") as u64;
    assert!(stamp > 1_600_000_000_000);

    let null_state = r#"{"id":"ws_null","scenarioId":"sprint","title":"Null state","code":"root","state":null,"updatedAt":0}"#;
    let response = parse(&store.upsert_from_body(null_state).expect("null state"));
    assert_eq!(field(&response, "state"), &Json::Obj(Vec::new()));
    assert_eq!(count_of(&response), 2);
}

#[test]
fn upsert_replaces_same_id_and_sorts_newest_first() {
    let dir = TempDir::new("sort");
    let store = dir.store();
    store.upsert_from_body(&body("alpha", 100)).expect("alpha");
    store.upsert_from_body(&body("beta", 300)).expect("beta");
    store.upsert_from_body(&body("gamma", 200)).expect("gamma");
    assert_eq!(list_ids(&store), vec!["beta", "gamma", "alpha"]);

    let updated = r#"{"id":"alpha","scenarioId":"sprint","title":"Alpha v2","code":"root = Surface([])","state":{},"patchCount":9,"updatedAt":400}"#;
    let response = parse(&store.upsert_from_body(updated).expect("update"));
    assert_eq!(count_of(&response), 3);
    assert_eq!(list_ids(&store), vec!["alpha", "beta", "gamma"]);
    let items = list_items(&store);
    let alpha = items
        .iter()
        .find(|item| item.get("id").and_then(Json::as_str) == Some("alpha"))
        .expect("alpha present");
    assert_eq!(alpha.get("title").and_then(Json::as_str), Some("Alpha v2"));
    assert_eq!(alpha.get("patchCount").and_then(Json::as_f64), Some(9.0));
}

#[test]
fn caps_only_the_empty_history_and_evicts_its_oldest_entry() {
    let dir = TempDir::new("cap");
    let store = dir.store();
    for step in 1..=MAX_WORKSPACES + 1 {
        let id = format!("w{step}");
        let empty = format!(
            r#"{{"id":"{id}","scenarioId":"savings","title":"Exemple","code":"root = Surface([])","updatedAt":{step}}}"#
        );
        store.upsert_from_body(&empty).expect("save empty history");
    }
    let ids = list_ids(&store);
    assert_eq!(ids.len(), MAX_WORKSPACES);
    assert_eq!(ids.first().map(String::as_str), Some("w13"));
    assert_eq!(ids.last().map(String::as_str), Some("w2"));
    assert!(!ids.iter().any(|id| id == "w1"));
    assert_eq!(parse(&store.list_json()).get("ok"), Some(&Json::Bool(true)));
}

#[test]
fn atomic_write_survives_a_fresh_store_reload() {
    let dir = TempDir::new("reload");
    let store = dir.store();
    store.upsert_from_body(&body("one", 10)).expect("one");
    store.upsert_from_body(&body("two", 20)).expect("two");
    assert!(dir.file().exists());
    assert!(!dir.path().join("workspaces.json.tmp").exists());

    let reloaded = dir.store();
    assert_eq!(list_ids(&reloaded), vec!["two", "one"]);
    let text = fs::read_to_string(dir.file()).expect("store readable");
    assert!(text.starts_with('['));
}

#[test]
fn delete_removes_existing_ids_and_reports_missing() {
    let dir = TempDir::new("delete");
    let store = dir.store();
    store.upsert_from_body(&body("keep", 10)).expect("keep");
    store.upsert_from_body(&body("drop", 20)).expect("drop");

    let response = parse(&store.delete("drop").expect("delete existing"));
    assert_eq!(response.get("removed"), Some(&Json::Bool(true)));
    assert_eq!(count_of(&response), 1);
    assert_eq!(list_ids(&store), vec!["keep"]);

    let again = parse(&store.delete("drop").expect("delete missing"));
    assert_eq!(again.get("removed"), Some(&Json::Bool(false)));
    assert_eq!(count_of(&again), 1);
    assert_eq!(list_ids(&dir.store()), vec!["keep"]);
}

#[test]
fn rejects_invalid_bodies_ids_and_states() {
    let dir = TempDir::new("invalid");
    let store = dir.store();
    rejects(&store, "not json");
    rejects(&store, "[]");
    rejects(&store, r#"{"scenarioId":"sprint","title":"x","code":"root"}"#);
    rejects(&store, r#"{"id":"bad id","scenarioId":"sprint","title":"x","code":"root"}"#);
    rejects(&store, r#"{"id":"ok","scenarioId":"sprint","title":"x","code":"root","state":[]}"#);
    rejects(&store, r#"{"id":"ok","scenarioId":"sprint","title":"x","code":"root","patchCount":-1}"#);

    let long_id = format!(
        r#"{{"id":"{}","scenarioId":"sprint","title":"x","code":"root"}}"#,
        "a".repeat(65)
    );
    rejects(&store, &long_id);
    let huge_code = format!(
        r#"{{"id":"ok","scenarioId":"sprint","title":"x","code":"{}"}}"#,
        "x".repeat(200_001)
    );
    rejects(&store, &huge_code);

    assert!(store.delete("").is_err());
    assert!(store.delete("has space").is_err());
    assert!(store.delete("../../escape").is_err());
    assert_eq!(list_ids(&store), Vec::<String>::new());
}

#[test]
fn corrupt_store_files_recover_to_an_empty_list() {
    let dir = TempDir::new("corrupt");
    fs::create_dir_all(dir.path()).expect("create store dir");
    fs::write(dir.file(), "{ this is not json").expect("write corrupt file");
    let store = dir.store();
    assert_eq!(list_ids(&store), Vec::<String>::new());
    store.upsert_from_body(&body("fresh", 1)).expect("recover");
    assert_eq!(list_ids(&store), vec!["fresh"]);

    fs::write(dir.file(), r#"{"ok":true}"#).expect("write non-array");
    assert_eq!(list_ids(&dir.store()), Vec::<String>::new());

    fs::write(
        dir.file(),
        r#"[{"id":"good","scenarioId":"sprint","title":"Good","code":"root","updatedAt":5},42]"#,
    )
    .expect("write mixed array");
    assert_eq!(list_ids(&dir.store()), vec!["good"]);
}

#[test]
fn status_persists_defaults_and_validates() {
    let dir = TempDir::new("status");
    let store = dir.store();
    let base = r#"{"id":"ws_status","scenarioId":"savings","title":"Status","code":"root"}"#;
    let response = parse(&store.upsert_from_body(base).expect("default status"));
    assert_eq!(field(&response, "status").as_str(), Some("exploring"));
    let locked = r#"{"id":"ws_status","scenarioId":"savings","title":"Status","code":"root","status":"locked","updatedAt":200}"#;
    let response = parse(&store.upsert_from_body(locked).expect("locked status"));
    assert_eq!(field(&response, "status").as_str(), Some("locked"));
    let reloaded = list_items(&dir.store());
    assert_eq!(reloaded[0].get("status").and_then(Json::as_str), Some("locked"));
    let invalid = r#"{"id":"ws_status","scenarioId":"savings","title":"Status","code":"root","status":"archived"}"#;
    assert_eq!(store.upsert_from_body(invalid), Err("invalid_workspace"));
}

#[test]
fn note_persists_clips_and_defaults_empty() {
    let dir = TempDir::new("note");
    let store = dir.store();
    let noted = r#"{"id":"ws_note","scenarioId":"savings","title":"Note","code":"root","note":"  Hold   until\nrates drop  "}"#;
    let response = parse(&store.upsert_from_body(noted).expect("note upsert"));
    assert_eq!(field(&response, "note").as_str(), Some("Hold until rates drop"));
    assert_eq!(list_items(&dir.store())[0].get("note").and_then(Json::as_str), Some("Hold until rates drop"));
    let long = format!(r#"{{"id":"ws_note","scenarioId":"savings","title":"Long","code":"root","note":"{}"}}"#, "x".repeat(300));
    let clipped = parse(&store.upsert_from_body(&long).expect("long note"));
    assert_eq!(field(&clipped, "note").as_str().map(str::len), Some(240));
    assert_eq!(store.upsert_from_body(r#"{"id":"ws_note","scenarioId":"savings","title":"Bad","code":"root","note":42}"#), Err("invalid_workspace"));
}

#[test]
fn keeps_the_unfinished_run_marker_and_its_prompt_across_a_restart() {
    let dir = TempDir::new("run-marker");
    let placeholder = r#"{"id":"ws-run","scenarioId":"custom","title":"Storyboard","code":"","prompt":"Prépare un storyboard","run":{"prompt":"Prépare un storyboard","kind":"create","startedAt":42},"updatedAt":7}"#;
    dir.store().upsert_from_body(placeholder).expect("an empty program is accepted while a run is pending");
    let items = list_items(&dir.store());
    let saved = items.first().expect("saved");
    assert_eq!(saved.get("prompt").and_then(Json::as_str), Some("Prépare un storyboard"));
    let run = saved.get("run").expect("run marker");
    assert_eq!(run.get("kind").and_then(Json::as_str), Some("create"));
    assert_eq!(run.get("startedAt").and_then(Json::as_f64), Some(42.0));
}

#[test]
fn refuses_an_empty_program_without_a_run_or_a_malformed_run() {
    let dir = TempDir::new("run-refuse");
    let store = dir.store();
    rejects(&store, r#"{"id":"a","scenarioId":"custom","title":"A","code":""}"#);
    rejects(&store, r#"{"id":"a","scenarioId":"custom","title":"A","code":"","run":{"prompt":"p","kind":"delete","startedAt":1}}"#);
    rejects(&store, r#"{"id":"a","scenarioId":"custom","title":"A","code":"x","run":"yes"}"#);
}
