//! History/Undo-Redo, atomic disk persistence, and live TCP HTTP + CORS tests.

use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use super::super::dispatcher::{dispatch, dispatch_batch, redo, undo};
use super::super::model::*;
use super::super::{handle_action, handle_get, handle_redo, handle_undo, peek_query, EntityStore};
use crate::http;
use crate::json::Json;

static NEXT_DIR: AtomicUsize = AtomicUsize::new(0);

struct TempDir(PathBuf);
impl TempDir {
    fn new(tag: &str) -> Self {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|e| e.as_nanos()).unwrap_or(0);
        let slot = NEXT_DIR.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("forma-entities-{tag}-{}-{stamp}-{slot}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        Self(path)
    }
    fn store(&self) -> EntityStore { EntityStore::new(self.0.clone()) }
}
impl Drop for TempDir {
    fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
}

#[test]
fn history_caps_at_40_batch_is_single_undo_and_errors_rollback() {
    let mut st = WorkspaceEntities::default();
    for i in 1..=45 {
        assert!(dispatch(&mut st, EntityAction::CreateTask { id: Some(format!("t{i}")), title: format!("Task {i}"), patch: TaskPatch::default() }).ok);
    }
    assert_eq!(st.history.len(), MAX_HISTORY);

    // Atomic batch: single undo entry
    let batch = dispatch_batch(&mut st, vec![
        EntityAction::CreateTask { id: Some("b1".into()), title: "Batch 1".into(), patch: TaskPatch::default() },
        EntityAction::CreateTask { id: Some("b2".into()), title: "Batch 2".into(), patch: TaskPatch::default() },
    ]);
    assert!(batch.ok);
    assert_eq!(st.graph.entities.tasks.len(), 47);
    assert!(undo(&mut st).mutated);
    assert_eq!(st.graph.entities.tasks.len(), 45);
    assert!(redo(&mut st).mutated);
    assert_eq!(st.graph.entities.tasks.len(), 47);

    // Failed action mid-batch rolls back entire batch
    let fail = dispatch_batch(&mut st, vec![
        EntityAction::CreateTask { id: Some("b3".into()), title: "Batch 3".into(), patch: TaskPatch::default() },
        EntityAction::DeleteTaskPermanent { task_id: "b1".into(), confirmed: false },
    ]);
    assert!(!fail.ok);
    assert_eq!(st.graph.entities.tasks.len(), 47);
}

#[test]
fn atomic_disk_persistence_survives_reload_and_excludes_history() {
    let dir = TempDir::new("persist");
    let store = dir.store();
    let res = Json::parse(&store.dispatch_body(r#"{"workspaceId":"ws-1","action":{"type":"create_task","id":"t1","title":"Ship Forma","estimated_minutes":45}}"#).unwrap()).unwrap();
    assert_eq!(res.get("ok"), Some(&Json::Bool(true)));
    assert_eq!(res.get("canUndo"), Some(&Json::Bool(true)));
    assert_eq!(res.get("canRedo"), Some(&Json::Bool(false)));

    let file = dir.0.join("entities.json");
    let raw = fs::read_to_string(&file).unwrap();
    assert!(!raw.contains("history") && !raw.contains("redo"));
    assert!(!dir.0.join("entities.json.tmp").exists());

    // Reload fresh store from disk
    let reloaded = dir.store();
    let got = Json::parse(&reloaded.get_json("ws-1").unwrap()).unwrap();
    assert_eq!(got.get("workspaceId").and_then(Json::as_str), Some("ws-1"));
    assert_eq!(got.get("canUndo"), Some(&Json::Bool(false)));
    let title = got.get("graph").and_then(|g| g.get("entities")).and_then(|e| e.get("tasks"))
        .and_then(|t| match t { Json::Arr(a) => a.first(), _ => None })
        .and_then(|t| t.get("title")).and_then(Json::as_str);
    assert_eq!(title, Some("Ship Forma"));
}

#[test]
fn corrupt_entities_file_recovers_cleanly() {
    let dir = TempDir::new("corrupt");
    fs::create_dir_all(&dir.0).unwrap();
    fs::write(dir.0.join("entities.json"), "{bad json").unwrap();
    let store = dir.store();
    let got = Json::parse(&store.get_json("ws-x").unwrap()).unwrap();
    assert_eq!(got.get("ok"), Some(&Json::Bool(true)));
}

fn send_http(port: u16, req: &str) -> String {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
    stream.write_all(req.as_bytes()).unwrap();
    let mut buf = String::new();
    stream.read_to_string(&mut buf).unwrap();
    buf
}

#[test]
fn http_endpoints_query_undo_redo_and_loopback_cors() {
    let dir = TempDir::new("http");
    let store = Arc::new(dir.store());
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    let srv_store = Arc::clone(&store);
    let handle = std::thread::spawn(move || {
        for _ in 0..5 {
            let (mut stream, _) = listener.accept().unwrap();
            let query = peek_query(&stream);
            let req = http::read_request(&stream).unwrap();
            let cors = req.origin.as_deref().filter(|o| http::is_local_origin(o));
            match (req.method.as_str(), req.path.as_str()) {
                ("GET", "/api/entities") => handle_get(&mut stream, &srv_store, query.as_deref(), cors).unwrap(),
                ("POST", "/api/entities/action") => handle_action(&mut stream, &srv_store, &req.body, cors).unwrap(),
                ("POST", "/api/entities/undo") => handle_undo(&mut stream, &srv_store, &req.body, cors).unwrap(),
                ("POST", "/api/entities/redo") => handle_redo(&mut stream, &srv_store, &req.body, cors).unwrap(),
                _ => http::write_json(&mut stream, 404, "{}", cors).unwrap(),
            }
        }
    });

    // 1. POST batch action from loopback origin
    let body = r#"{"workspaceId":"ws-demo","actions":[{"type":"create_task","id":"t1","title":"Plan"},{"type":"schedule_task","id":"b1","task_id":"t1","date":"2026-12-14","start_min":540}]}"#;
    let r1 = send_http(port, &format!("POST /api/entities/action HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: http://localhost:5173\r\nContent-Length: {}\r\n\r\n{body}", body.len()));
    assert!(r1.contains("200 OK") && r1.contains("Access-Control-Allow-Origin: http://localhost:5173"));
    let (_, b1) = r1.split_once("\r\n\r\n").unwrap();
    let j1 = Json::parse(b1).unwrap();
    assert_eq!(j1.get("canUndo"), Some(&Json::Bool(true)));

    // 2. GET with ?workspace=ws-demo and foreign origin (must NOT echo CORS)
    let r2 = send_http(port, "GET /api/entities?workspace=ws-demo HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: https://evil.com\r\n\r\n");
    assert!(r2.contains("200 OK") && !r2.contains("Access-Control-Allow-Origin"));
    let (_, b2) = r2.split_once("\r\n\r\n").unwrap();
    assert_eq!(Json::parse(b2).unwrap().get("workspaceId").and_then(Json::as_str), Some("ws-demo"));

    // 3. POST undo & redo
    let ubody = r#"{"workspaceId":"ws-demo"}"#;
    let r3 = send_http(port, &format!("POST /api/entities/undo HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: {}\r\n\r\n{ubody}", ubody.len()));
    let j3 = Json::parse(r3.split_once("\r\n\r\n").unwrap().1).unwrap();
    assert_eq!(j3.get("canUndo"), Some(&Json::Bool(false)));
    assert_eq!(j3.get("canRedo"), Some(&Json::Bool(true)));

    let r4 = send_http(port, &format!("POST /api/entities/redo HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: {}\r\n\r\n{ubody}", ubody.len()));
    let j4 = Json::parse(r4.split_once("\r\n\r\n").unwrap().1).unwrap();
    assert_eq!(j4.get("canUndo"), Some(&Json::Bool(true)));
    assert_eq!(j4.get("canRedo"), Some(&Json::Bool(false)));

    // 4. Invalid workspace ID rejected with 400
    let r5 = send_http(port, "GET /api/entities?workspace=../../etc HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
    assert!(r5.contains("400 Bad Request") && r5.contains("invalid_workspace"));

    handle.join().unwrap();
}

#[test]
fn action_parser_accepts_camel_case_and_codec_round_trips_full_graph() {
    let dir = TempDir::new("codec-full");
    let store = dir.store();
    let batch = r##"{"workspaceId":"ws-c","actions":[
        {"type":"createTask","id":"t1","title":"Audit","estimatedMinutes":45,"emoji":"🔍"},
        {"type":"createNotebookPage","id":"p1","title":"Notes"},
        {"type":"addNotebookItem","id":"i1","pageId":"p1","kind":"task_ref","text":"Audit","entityId":"t1"},
        {"type":"upsertLayoutCard","id":"card1","kind":"notebook","size":"XL","order":0},
        {"type":"updateNotebookVisuals","paperStyle":"dotted","coverColor":"#000"},
        {"type":"updateCalendarVisuals","view":"month","density":"compact","categoryColors":{"ops":"#fff"}}
    ]}"##;
    let res = Json::parse(&store.dispatch_body(batch).unwrap()).unwrap();
    assert_eq!(res.get("ok"), Some(&Json::Bool(true)));

    let reloaded = dir.store();
    let g1 = super::super::codec::graph_from_json(Json::parse(&store.get_json("ws-c").unwrap()).unwrap().get("graph").unwrap()).unwrap();
    let g2 = super::super::codec::graph_from_json(Json::parse(&reloaded.get_json("ws-c").unwrap()).unwrap().get("graph").unwrap()).unwrap();
    assert_eq!(g1, g2);
    assert_eq!(g2.entities.notebook_pages[0].items[0].kind, NotebookItemKind::TaskRef);
    assert_eq!(g2.visuals.notebook.paper_style, PaperStyle::Dotted);
    assert_eq!(g2.visuals.calendar.view, CalendarView::Month);
    assert_eq!(g2.visuals.layout[0].size, LayoutSize::Xl);
}
