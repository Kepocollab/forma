//! Approved variants use synthetic routes and only test code before any network.
use super::*;

const KEY_A: &str = concat!("sk-", "fixture-a-a2695c58dea14ef703f522d24a7495d1");
const KEY_B: &str = concat!("sk-", "fixture-b-9142a057968ebcfc2837e8435dcd9935");
const MODEL: &str = "google/gemini-4-neon-free";
const PROMPT: &str = "  Variante fictive : reformule la fiche d’inventaire.\n\n| Indigo | 6 mL |\n";

fn fixture() -> LiveConfig {
    LiveConfig {
        api_key: Some(KEY_A.to_owned()),
        provider: "openui-gateway",
        base_url: "https://api.thesys.dev/v1".into(),
        default_model: MODEL.into(),
        models: vec![MODEL.into()],
        source: "env",
    }
}

fn status(config: &LiveConfig) -> Json { Json::parse(&config.status_json()).expect("public status") }

fn route(config: &LiveConfig) -> Json {
    status(config).get("reviewedRoute").cloned().expect("the existing reviewed route is available")
}

fn body(route: Json, extra: Option<(&str, Json)>) -> String {
    let mut fields = vec![
        ("approvedVariant".to_owned(), Json::Obj(vec![("route".to_owned(), route), ("prompt".to_owned(), Json::Str(PROMPT.to_owned()))])),
        ("currentCode".to_owned(), Json::Null),
        ("model".to_owned(), Json::Null),
    ];
    if let Some((key, value)) = extra {
        if let Some(field) = fields.iter_mut().find(|(name, _)| name == key) { field.1 = value; }
        else { fields.push((key.to_owned(), value)); }
    }
    Json::Obj(fields).to_json_string()
}

#[test]
fn approved_variant_status_affirms_capability_without_requiring_a_configured_route() {
    let configured = fixture();
    assert_eq!(status(&configured).get("supportsApprovedVariant"), Some(&Json::Bool(true)));
    let mut unavailable = fixture();
    unavailable.api_key = None;
    let value = status(&unavailable);
    assert_eq!(value.get("available"), Some(&Json::Bool(false)));
    assert_eq!(value.get("supportsApprovedVariant"), Some(&Json::Bool(true)));
    assert!(value.get("reviewedRoute").is_none());
}

#[test]
fn approved_variant_creates_a_full_openui_program_from_only_the_approved_text() {
    let config = fixture();
    let (_, raw, title, _, strict, _) = prepare(&body(route(&config), None), &config).expect("approved variant");
    let outbound = Json::parse(&raw).expect("provider request");
    assert_eq!(outbound.get("model").and_then(Json::as_str), Some(MODEL));
    assert_eq!(outbound.get("provider").and_then(|policy| policy.get("allow_fallbacks")), Some(&Json::Bool(false)));
    assert_eq!(strict, Some(reviewed::Kind::Variant), "require verified stream completion");
    assert!(!title.contains("Indigo"), "Do not repeat an excerpt in response metadata");
    let Some(Json::Arr(messages)) = outbound.get("messages") else { panic!("messages"); };
    assert_eq!(messages.len(), 2);
    let system = messages[0].get("content").and_then(Json::as_str).expect("OpenUI system");
    assert!(system.contains("ReviewDeck"));
    assert!(!system.starts_with("]]>openui:config\n"));
    assert_eq!(messages[1].get("content").and_then(Json::as_str), Some(PROMPT));
}

#[test]
fn approved_variant_refuses_changed_credentials_source_model_or_endpoint_before_curl() {
    let original = fixture();
    let approved = route(&original);
    for change in 0..5 {
        let mut selected = fixture();
        match change {
            0 => selected.api_key = Some(KEY_B.to_owned()),
            1 => selected.source = "session",
            2 => selected.base_url = "https://api.thesys.dev/v1/other".to_owned(),
            3 => selected.default_model = "openai/gpt-4.1-mini".to_owned(),
            _ => selected.api_key = None,
        }
        let (code, kind, _) = prepare(&body(approved.clone(), None), &selected).err().expect("no provider call");
        assert_eq!((code, kind), (409, "reviewed_route_changed"));
    }
}

#[test]
fn approved_variant_refuses_other_context_or_mixed_request_modes() {
    let config = fixture();
    let approved = route(&config);
    for (field, extra) in [
        ("currentCode", Json::Str("CANARI_CODE_NON_APPROUVE".into())),
        ("liveState", Json::Obj(vec![("hidden".into(), Json::Str("CANARI_ETAT_NON_APPROUVE".into()))])),
        ("history", Json::Arr(Vec::new())),
        ("byok", Json::Obj(vec![("apiKey".into(), Json::Str("fixture-browser-only".into()))])),
        ("reviewedRoute", approved.clone()),
        ("model", Json::Str(MODEL.into())),
        ("mode", Json::Str("patch".into())),
        ("approvedVariant", Json::Null),
        ("prompt", Json::Str(" ".into())),
        ("prompt", Json::Str("x".repeat(16001))),
    ] {
        let (code, _, _) = prepare(&body(approved.clone(), Some((field, extra))), &config).err().expect("no provider call");
        assert_eq!(code, 400);
    }
}

#[test]
fn approved_variant_does_not_change_the_ordinary_gateway() {
    let config = fixture();
    let (_, raw, _, _, strict, _) = prepare(r#"{"prompt":"Application ordinaire fictive."}"#, &config).expect("ordinary live");
    let outbound = Json::parse(&raw).expect("provider request");
    let Some(Json::Arr(messages)) = outbound.get("messages") else { panic!("messages"); };
    assert!(messages[0].get("content").and_then(Json::as_str).is_some_and(|text| text.starts_with("]]>openui:config\n")));
    assert_eq!(strict, None);
}

