//! Approved edits are tested through request preparation and in-memory SSE; no network.
use super::*;

const MODEL: &str = "google/gemini-4-neon-free";
const INSTRUCTION: &str = "  Reformule uniquement le titre « Indigos ».\n";
const PROGRAM: &str = "  root = Surface([head])\nhead = SurfaceHeader(\"Indigos\")\n";

fn fixture() -> LiveConfig {
    LiveConfig {
        api_key: Some(["sk", "fixture", "abcdefghijklmnopqrstuv0123456789"].join("-")),
        provider: "openui-gateway",
        base_url: "https://api.thesys.dev/v1".into(),
        default_model: MODEL.to_owned(),
        models: vec![MODEL.to_owned()],
        source: "env",
    }
}

fn status(config: &LiveConfig) -> Json { Json::parse(&config.status_json()).expect("public status") }
fn route(config: &LiveConfig) -> Json { status(config).get("reviewedRoute").cloned().expect("public route") }
fn envelope(config: &LiveConfig) -> Json {
    Json::Obj(vec![
        ("route".into(), route(config)),
        ("instruction".into(), Json::Str(INSTRUCTION.into())),
        ("program".into(), Json::Str(PROGRAM.into())),
    ])
}
fn body(approved: Json, extras: Vec<(String, Json)>) -> String {
    Json::Obj([vec![("approvedEdit".into(), approved)], extras].concat()).to_json_string()
}
fn rejection(request: &str, config: &LiveConfig) -> (u16, &'static str) {
    let (status, kind, _) = prepare(request, config).err().expect("reject before curl");
    (status, kind)
}
fn with_field(object: &Json, name: &str, value: Json) -> Json {
    let Json::Obj(fields) = object else { panic!("fixture object"); };
    let mut next = fields.clone();
    if let Some((_, field)) = next.iter_mut().find(|(key, _)| key == name) { *field = value; }
    else { next.push((name.into(), value)); }
    Json::Obj(next)
}

#[test]
fn approved_edit_status_reports_capability_without_inventing_a_route() {
    let mut config = fixture();
    let active = status(&config);
    assert_eq!(active.get("supportsApprovedEdit"), Some(&Json::Bool(true)));
    assert!(active.get("reviewedRoute").is_some());
    config.api_key = None;
    let missing = status(&config);
    assert_eq!(missing.get("supportsApprovedEdit"), Some(&Json::Bool(true)));
    assert_eq!(missing.get("available"), Some(&Json::Bool(false)));
    assert!(missing.get("reviewedRoute").is_none());
}

#[test]
fn approved_edit_only_sends_the_exact_agreed_program_and_instruction() {
    let config = fixture();
    for extras in [vec![], vec![("currentCode".into(), Json::Null), ("model".into(), Json::Null)]] {
        let (_, raw, title, scenario, strict, _) = prepare(&body(envelope(&config), extras), &config).expect("accepted edit");
        assert_eq!(strict, Some(reviewed::Kind::Edit), "the relay must verify completion");
        assert!(!title.contains("Indigos") && !scenario.contains("Indigos"), "no data in stream metadata");
        let provider = Json::parse(&raw).expect("upstream JSON");
        assert_eq!(provider.get("model").and_then(Json::as_str), Some(MODEL));
        assert_eq!(provider.get("provider").and_then(|p| p.get("allow_fallbacks")), Some(&Json::Bool(false)));
        let Some(Json::Arr(messages)) = provider.get("messages") else { panic!("messages"); };
        assert_eq!(messages.len(), 3);
        let system = messages[0].get("content").and_then(Json::as_str).expect("OpenUI");
        assert!(system.contains("ReviewDeck") && system.contains("PATCH MODE") && !system.contains("]]>openui:config"));
        assert_eq!(messages[1].get("role").and_then(Json::as_str), Some("assistant"));
        assert_eq!(messages[1].get("content").and_then(Json::as_str), Some(PROGRAM));
        assert_eq!(messages[2].get("role").and_then(Json::as_str), Some("user"));
        assert_eq!(messages[2].get("content").and_then(Json::as_str), Some(INSTRUCTION));
    }
}

#[test]
fn approved_edit_rejects_other_context_and_hybrids() {
    let config = fixture();
    for name in ["history", "liveState", "currentCode", "model", "title", "patchId", "prompt",
                 "mode", "byok", "approvedField", "approvedVariant", "reviewedRoute"] {
        let request = body(envelope(&config), vec![(name.into(), Json::Str("CANARI_NON_APPROUVE".into()))]);
        assert_eq!(rejection(&request, &config), (400, "approved_edit_invalid"), "{name}");
    }
    let duplicate = body(envelope(&config), vec![("approvedEdit".into(), envelope(&config))]);
    assert_eq!(rejection(&duplicate, &config), (400, "approved_edit_invalid"));
}

#[test]
fn approved_edit_rejects_invalid_nested_properties_and_excess_or_invisible_text() {
    let config = fixture();
    let valid = envelope(&config);
    for (name, value) in [
        ("instruction", Json::Str("  \n".into())), ("program", Json::Str("\u{200B}".into())),
        ("instruction", Json::Str("x".repeat(4001))), ("program", Json::Str("x".repeat(8001))),
        ("instruction", Json::Str("a\0b".into())), ("program", Json::Bool(true)),
        ("route", Json::Null), ("title", Json::Str("CANARI_NON_APPROUVE".into())),
    ] {
        let request = body(with_field(&valid, name, value), Vec::new());
        assert_eq!(rejection(&request, &config), (400, "approved_edit_invalid"), "{name}");
    }
}

#[test]
fn approved_edit_rejects_every_changed_route_before_curl() {
    let original = fixture();
    let approved = envelope(&original);
    for change in 0..5 {
        let mut current = fixture();
        match change {
            0 => current.api_key = Some(["sk", "fake", "123456789abcdefghijklmnopqrstxyz"].join("-")),
            1 => current.source = "session",
            2 => current.default_model = "gpt-4.1-mini".into(),
            3 => current.base_url = "https://api.thesys.dev/v1/different".into(),
            _ => current.api_key = None,
        }
        assert_eq!(rejection(&body(approved.clone(), Vec::new()), &current), (409, "reviewed_route_changed"));
    }
}

#[test]
fn approved_edit_uses_the_bounded_completion_contract_for_openui_output() {
    let config = fixture();
    let (_, _, _, _, kind, _) = prepare(&body(envelope(&config), Vec::new()), &config).expect("approved edit");
    assert!(kind.is_some());
    let delta = b"data: {\"choices\":[{\"delta\":{\"content\":\"head = SurfaceHeader(\\\"Nuancier\\\")\"},\"finish_reason\":\"stop\"}]}\n\n";
    for (bytes, success) in [
        ([delta.as_slice(), b"data: [DONE]\n\n"].concat(), true),
        (delta.to_vec(), false),
        ([b":".as_slice(), vec![b'x'; 1024 * 1024].as_slice(), b"\n\n", delta.as_slice(), b"data: [DONE]\n\n"].concat(), false),
    ] {
        let mut output = Vec::new();
        response::relay_approved_program(&mut bytes.as_slice(), &mut output).expect("in-memory stream");
        let stream = String::from_utf8(output).unwrap();
        assert_eq!(stream.contains("event: done"), success);
        assert_eq!(stream.contains("event: error"), !success);
    }
}

