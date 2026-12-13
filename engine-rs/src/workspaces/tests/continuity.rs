use super::{list_ids, list_items, TempDir};
use crate::json::Json;

#[test]
fn restores_the_engine_for_an_interrupted_run() {
    let dir = TempDir::new("run-engine");
    let store = dir.store();
    for (id, via_ai) in [("instant", false), ("live", true)] {
        let origin = !via_ai;
        let body = format!(
            r#"{{"id":"{id}","scenarioId":"custom","title":"Durée","code":"","run":{{"prompt":"Combien de jours ?","kind":"create","startedAt":42,"viaAi":{via_ai}}},"viaAi":{origin},"updatedAt":7}}"#
        );
        store.upsert_from_body(&body).expect("save interrupted run");
    }

    let restored = list_items(&dir.store());
    for (id, via_ai) in [("instant", false), ("live", true)] {
        let workspace = restored.iter().find(|row| row.get("id").and_then(Json::as_str) == Some(id))
            .expect("workspace survived restart");
        assert_eq!(workspace.get("run").and_then(|run| run.get("viaAi")), Some(&Json::Bool(via_ai)));
        assert_eq!(workspace.get("viaAi"), Some(&Json::Bool(!via_ai)));
    }
}

#[test]
fn keeps_fourteen_tools_and_the_fifteenth_request_after_restart() {
    let dir = TempDir::new("keep-tools");
    let store = dir.store();
    for step in 1..=14 {
        let body = format!(
            r#"{{"id":"ws-custom-{step}","scenarioId":"custom","title":"Durée {step}","code":"root = Surface([measure])\n$days = 4\nmeasure = DayMeasure(\"Durée\", $days, 30, \"fr\")","state":{{"$days":{step}}},"note":"Conserver","patchCount":1,"updatedAt":{step}}}"#
        );
        store.upsert_from_body(&body).expect("save tool");
    }
    store.upsert_from_body(r#"{"id":"ws-custom-15","scenarioId":"custom","title":"Préparation","code":"","run":{"prompt":"Dessine une durée","kind":"create","startedAt":15},"updatedAt":15}"#)
        .expect("save pending request");

    let expected: Vec<String> = (1..=15).rev().map(|step| format!("ws-custom-{step}")).collect();
    assert_eq!(list_ids(&store), expected);
    let reopened = dir.store();
    assert_eq!(list_ids(&reopened), expected);
    let restored = list_items(&reopened);
    assert_eq!(restored[0].get("run").and_then(|run| run.get("prompt")).and_then(Json::as_str), Some("Dessine une durée"));
    assert_eq!(restored[14].get("state").and_then(|state| state.get("$days")).and_then(Json::as_f64), Some(1.0));
    assert_eq!(restored[14].get("note").and_then(Json::as_str), Some("Conserver"));
}

#[test]
fn rejects_local_only_payloads_without_persisting_their_fields() {
    let dir = TempDir::new("local-only");
    let store = dir.store();
    let local = r#"{"id":"local","scenarioId":"custom","title":"Durée","localOnly":true,"code":"root = Surface([])","state":{"$private":"canary-local-source"}}"#;
    assert_eq!(store.upsert_from_body(local), Err("invalid_workspace"));
    assert!(list_ids(&store).is_empty());
    assert!(!dir.file().exists());
}

#[test]
fn rejects_growth_past_the_file_budget_without_dropping_existing_tools() {
    let dir = TempDir::new("full-store");
    let chunk = "x".repeat(1024 * 1024 - 4096);
    let rows: Vec<String> = (1..=16).map(|id| format!(
        r#"{{"id":"ws-custom-{id}","scenarioId":"custom","title":"Durée","code":"root = Surface([measure])","state":{{"$samples":"{chunk}"}},"updatedAt":{id}}}"#
    )).collect();
    let original = format!("[{}]", rows.join(","));
    drop(rows);
    std::fs::create_dir_all(dir.path()).expect("store directory");
    std::fs::write(dir.file(), &original).expect("existing valid workspaces");
    let store = dir.store();
    let addition = "y".repeat(128 * 1024);
    let new_tool = format!(
        r#"{{"id":"ws-custom-17","scenarioId":"custom","title":"Nouveau","code":"root = Surface([measure])","state":{{"$samples":"{addition}"}},"updatedAt":17}}"#
    );

    assert_eq!(store.upsert_from_body(&new_tool), Err("storage_unavailable"));
    let existing = list_ids(&store);
    assert_eq!(existing.len(), 16);
    assert!(existing.iter().any(|id| id == "ws-custom-1"));
    assert!(!existing.iter().any(|id| id == "ws-custom-17"));
    assert!(std::fs::read_to_string(dir.file()).expect("store retained") == original);
}
