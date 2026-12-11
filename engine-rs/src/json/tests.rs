use super::{quote, Json};

#[test]
fn parses_request_shaped_objects() {
    let json = Json::parse(r#"{"scenarioId":"savings","delayMs":18,"prompt":"Finance"}"#)
        .expect("valid json");
    assert_eq!(json.get("scenarioId").and_then(Json::as_str), Some("savings"));
    assert_eq!(json.get("delayMs").and_then(Json::as_f64), Some(18.0));
    assert_eq!(json.get("missing"), None);
}

#[test]
fn parses_nested_arrays_and_literals() {
    let json = Json::parse(r#"{"a":[1,2.5,true,false,null,{"b":"c"}]}"#).expect("valid json");
    let items = match json.get("a") {
        Some(Json::Arr(items)) => items,
        other => panic!("expected array, got {other:?}"),
    };
    assert_eq!(items.len(), 6);
    assert_eq!(items[1], Json::Num(2.5));
    assert_eq!(items[5].get("b").and_then(Json::as_str), Some("c"));
}

#[test]
fn decodes_escapes_and_unicode() {
    let json = Json::parse(r#""quote \" slash \\ newline \n tab \t caf\u00e9 \ud83d\ude00""#)
        .expect("valid json");
    assert_eq!(
        json.as_str(),
        Some("quote \" slash \\ newline \n tab \t café 😀")
    );
}

#[test]
fn rejects_malformed_input() {
    assert!(Json::parse("").is_err());
    assert!(Json::parse("{").is_err());
    assert!(Json::parse(r#"{"a":1}"#).is_ok());
    assert!(Json::parse(r#"{"a":1} trailing"#).is_err());
    assert!(Json::parse("[1,]").is_err());
    assert!(Json::parse("\"unterminated").is_err());
    assert!(Json::parse(r#"{"a" 1}"#).is_err());
}

#[test]
fn quotes_round_trip_through_parser() {
    let raw = "line \"one\"\\two\nthree\tfour";
    let encoded = quote(raw);
    let decoded = Json::parse(&encoded).expect("valid quoted string");
    assert_eq!(decoded.as_str(), Some(raw));
}

#[test]
fn duplicate_keys_keep_the_last_value() {
    let json = Json::parse(r#"{"delayMs":18,"delayMs":4}"#).expect("valid json");
    assert_eq!(json.get("delayMs").and_then(Json::as_f64), Some(4.0));
}
