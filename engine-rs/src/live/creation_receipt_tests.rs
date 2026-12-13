//! Synthetic env and in-memory SSE only. No credentials, curl or browser.
use super::*;

const DIRECT_MODEL: &str = "gpt-4.1-mini";
const GATEWAY_MODEL: &str = "google/gemini-4-neon-free";
const PROMPT: &str = "  Crée un guide fictif illustré.\n";

fn fixture(gateway: bool) -> LiveConfig {
    let (provider, base_url, default_model) = if gateway {
        ("openui-gateway", "https://api.thesys.dev/v1", GATEWAY_MODEL)
    } else { ("openai-compatible", "https://api.openai.com/v1", DIRECT_MODEL) };
    LiveConfig { provider, base_url: base_url.into(), default_model: default_model.into(),
        models: vec![default_model.into(), "gpt-4.1".into()], source: "env",
        api_key: Some(["sk", "fixture", "abcdefghijklmnopqrstuv0123456789"].join("-")) }
}
fn route(config: &LiveConfig) -> Json {
    Json::parse(&config.status_json()).unwrap().get("reviewedRoute").cloned().expect("eligible test route")
}
fn body(route: Json, extra: Option<(&str, Json)>) -> String {
    let mut props = vec![
        ("approvedCreation".into(), Json::Obj(vec![("route".into(), route),("prompt".into(), Json::Str(PROMPT.into()))])),
        ("currentCode".into(), Json::Null),
        ("model".into(), Json::Null),
    ];
    if let Some((key,value)) = extra {
        if let Some((_, field)) = props.iter_mut().find(|(name,_)| name == key) { *field = value; }
        else { props.push((key.into(),value)); }
    }
    Json::Obj(props).to_json_string()
}

#[test]
fn creation_receipt_capability_for_an_unconfigured_engine() {
    let mut cfg = fixture(true);
    cfg.api_key = None;
    let public = Json::parse(&cfg.status_json()).unwrap();
    assert_eq!(public.get("supportsCreationRevision"), Some(&Json::Bool(true)));
    assert!(public.get("reviewedRoute").is_none());
}

#[test]
fn creation_receipt_binds_exact_effective_route_and_preserves_creation_prompt() {
    for gateway in [false,true] {
        let cfg = fixture(gateway);
        let pinned = route(&cfg);
        let (_, raw, _, _, kind, receipt) = prepare(&body(pinned.clone(), None), &cfg).expect("approved creation");
        assert_eq!(receipt.as_deref(), pinned.get("revision").and_then(Json::as_str));
        assert_eq!(kind, Some(reviewed::Kind::Creation));
        let outgoing = Json::parse(&raw).expect("provider request");
        assert_eq!(outgoing.get("model").and_then(Json::as_str), Some(cfg.default_model.as_str()));
        assert_eq!(outgoing.get("provider").and_then(|value| value.get("allow_fallbacks")), if gateway {Some(&Json::Bool(false))} else {None});
        let Some(Json::Arr(messages)) = outgoing.get("messages") else { panic!("messages"); };
        assert_eq!(messages.len(),2);
        assert_eq!(messages[0].get("content").and_then(Json::as_str).unwrap().starts_with("]]>openui:config"), gateway);
        assert_eq!(messages[1].get("content").and_then(Json::as_str), Some(PROMPT));
    }
}

#[test]
fn creation_receipt_never_attests_ordinary_requests_and_rejects_context() {
    let cfg = fixture(true);
    let (_,raw,_,_,kind,receipt) = prepare(r#"{"prompt":"normal fixture","currentCode":null,"model":null}"#, &cfg).unwrap();
    assert!(kind.is_none() && receipt.is_none());
    assert!(Json::parse(&raw).unwrap().get("provider").is_none());
    for name in ["byok","history","liveState","currentCode","model","title","mode","patchId","prompt",
                 "approvedVariant","approvedField","approvedEdit","instruction","scenarioId"] {
        let error = prepare(&body(route(&cfg),Some((name,Json::Str("CANARI-FICTIF".into())))), &cfg).err().expect("reject");
        assert_eq!((error.0,error.1),(409,"reviewed_route_changed"),"{name}");
    }
    let duplicate = body(route(&cfg),None).replace("\"currentCode\":null","\"currentCode\":null,\"currentC\\u006fde\":null");
    assert_eq!(prepare(&duplicate,&cfg).err().map(|e|e.0),Some(409));
}

#[test]
fn creation_receipt_rejects_config_changes_before_contacting_a_model() {
    let cfg = fixture(true);
    let request = body(route(&cfg),None);
    for change in 0..5 {
        let mut current=fixture(true);
        match change {
            0=>current.api_key=Some(["sk","fixture","zyxwvutsrqponmlkjihgfedcba012345"].join("-")),
            1=>current.base_url.push_str("/elsewhere"),
            2=>current.source="session",
            3=>current.default_model="gpt-4.1".into(),
            _=>current.api_key=None,
        }
        let error=prepare(&request,&current).err().expect("reject");
        assert_eq!((error.0,error.1),(409,"reviewed_route_changed"));
    }
}

#[test]
fn creation_receipt_header_has_only_the_verified_revision_and_can_be_omitted() {
    let cfg=fixture(false);
    let token=route(&cfg);
    let value=token.get("revision").and_then(Json::as_str).unwrap();
    let head=http::sse_head(None,Some(value));
    assert!(head.contains(&format!("X-Forma-Creation-Revision: {value}\r\n")));
    assert!(!head.contains(PROMPT) && !head.contains(cfg.api_key.as_deref().unwrap()));
    assert!(!http::sse_head(None,None).contains("X-Forma-Creation-Revision"));
}

