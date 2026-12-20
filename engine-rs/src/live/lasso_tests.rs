//! Dedicated unit & local-mock integration tests for Lasso multimodal parity,
//! hard 350 KB / MIME / count validation, data-URL scrubbing, patch systemAddendum,
//! and silent text-only fallback on upstream vision HTTP 400/415/422.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use super::attachments::{
    decoded_base64_bytes, is_vision_unsupported_error, read_attachments, scrub_data_urls,
    strip_image_attachments, user_message, Attachment, LASSO_MAX_IMAGE_BASE64_LEN,
    LASSO_MAX_IMAGE_BYTES, VISION_UNAVAILABLE_NOTE,
};
use super::tests::{call, error_field, listen, serve_once, Captured};
use super::*;

const SAMPLE_PNG: &str = "data:image/png;base64,iVBORw0KGgo=";
const SAMPLE_WEBP: &str = "data:image/webp;base64,UklGRh4AAABXRUJQ";
const SAMPLE_JPEG: &str = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

fn local_config(port: u16) -> LiveConfig {
    LiveConfig {
        api_key: Some("demo-lasso-key".to_string()),
        provider: "openai-compatible",
        base_url: format!("http://127.0.0.1:{port}"),
        default_model: "deepseek-v4.1-flash".to_string(),
        models: vec!["deepseek-v4.1-flash".to_string()],
        source: "env",
    }
}

fn read_http_request(stream: &mut TcpStream) -> Captured {
    stream.set_read_timeout(Some(Duration::from_secs(15))).ok();
    let mut reader = BufReader::new(stream.try_clone().expect("clone"));
    let mut head = String::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).expect("head") == 0 { break; }
        let done = line == "\r\n" || line == "\n";
        head.push_str(&line);
        if done { break; }
    }
    let length = head
        .lines()
        .find_map(|l| l.split_once(':').filter(|(k, _)| k.trim().eq_ignore_ascii_case("content-length")).and_then(|(_, v)| v.trim().parse::<usize>().ok()))
        .unwrap_or(0);
    if head.to_ascii_lowercase().contains("expect: 100-continue") {
        let _ = stream.write_all(b"HTTP/1.1 100 Continue\r\n\r\n");
        let _ = stream.flush();
    }
    let mut body = vec![0u8; length];
    if length > 0 { reader.read_exact(&mut body).expect("body"); }
    Captured { head, body: String::from_utf8_lossy(&body).into_owned() }
}

fn serve_sequence(listener: TcpListener, replies: Vec<Vec<u8>>) -> JoinHandle<Vec<Captured>> {
    thread::spawn(move || {
        let mut seen = Vec::with_capacity(replies.len());
        for reply in replies {
            let (mut stream, _) = listener.accept().expect("accept");
            seen.push(read_http_request(&mut stream));
            stream.write_all(&reply).expect("write reply");
            let _ = stream.flush();
        }
        seen
    })
}

fn sse_ok(content: &str) -> Vec<u8> {
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n\
         data: {{\"choices\":[{{\"delta\":{{\"content\":{}}}}}]}}\n\ndata: [DONE]\n\n",
        quote(content)
    )
    .into_bytes()
}

#[test]
fn non_lasso_attachments_keep_lenient_filtering_and_plain_text_mode() {
    let payload = Json::parse(&format!(
        r#"{{"attachments":[
            {{"kind":"image","label":"receipt.png","dataUrl":"{SAMPLE_PNG}"}},
            {{"kind":"image","label":"bad","dataUrl":"https://evil.test/x.png"}},
            {{"kind":"image","label":"svg","dataUrl":"data:image/svg+xml;base64,PHN2Zz4="}},
            {{"kind":"image","label":"ws","dataUrl":"data:image/png;base64,abc def"}},
            {{"kind":"text","label":"note.txt\nline2","text":"Coffee 4.50"}}
        ]}}"#
    ))
    .unwrap();
    let parsed = read_attachments(&payload).unwrap();
    assert_eq!(parsed.len(), 2);
    let msg = user_message("Split this receipt", &parsed).to_json_string();
    assert!(msg.contains(r#""type":"image_url""#) && msg.contains(SAMPLE_PNG));
    assert!(msg.contains("--- [note.txt line2] ---\\nCoffee 4.50") && !msg.contains("evil.test"));

    let text_only = Json::parse(r#"{"attachments":[{"kind":"text","label":"a.csv","text":"x,y\n1,2"}]}"#).unwrap();
    let parsed_text = read_attachments(&text_only).unwrap();
    let plain = user_message("Chart it", &parsed_text);
    assert!(matches!(plain.get("content"), Some(Json::Str(s)) if s.contains("--- [a.csv] ---\nx,y\n1,2")));
}

#[test]
fn lasso_validation_rejects_bad_mime_oversize_and_more_than_two_images() {
    let cfg = local_config(9999);
    for bad in [
        "data:image/svg+xml;base64,PHN2Zz4=",
        "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==",
        "https://example.test/capture.png",
        "file:///etc/passwd",
    ] {
        let req = format!(r#"{{"prompt":"Extract","attachments":[{{"kind":"image","purpose":"lasso","label":"R1","dataUrl":"{bad}"}}]}}"#);
        let err = prepare(&req, &cfg).err().expect("bad lasso mime must 400");
        assert_eq!(err.0, 400);
        assert_eq!(err.1, "invalid_attachment");
    }

    let exact_350k_b64 = format!("{}=", "A".repeat(LASSO_MAX_IMAGE_BASE64_LEN - 1));
    assert_eq!(decoded_base64_bytes(&exact_350k_b64), LASSO_MAX_IMAGE_BYTES);
    let ok_req = format!(r#"{{"prompt":"Extract","attachments":[{{"kind":"image","purpose":"lasso","label":"R1","dataUrl":"data:image/webp;base64,{exact_350k_b64}"}}]}}"#);
    assert!(prepare(&ok_req, &cfg).is_ok());

    let over_by_one_b64 = "A".repeat(LASSO_MAX_IMAGE_BASE64_LEN);
    assert_eq!(decoded_base64_bytes(&over_by_one_b64), LASSO_MAX_IMAGE_BYTES + 1);
    let over_req = format!(r#"{{"prompt":"Extract","attachments":[{{"kind":"image","purpose":"lasso","label":"R1","dataUrl":"data:image/webp;base64,{over_by_one_b64}"}}]}}"#);
    let err = prepare(&over_req, &cfg).err().expect("358_401 bytes must 400");
    assert_eq!((err.0, err.1), (400, "invalid_attachment"));

    let three_imgs = format!(
        r#"{{"prompt":"Cross","attachments":[
            {{"kind":"image","purpose":"lasso","label":"R1","dataUrl":"{SAMPLE_PNG}"}},
            {{"kind":"image","purpose":"lasso","label":"R2","dataUrl":"{SAMPLE_WEBP}"}},
            {{"kind":"image","purpose":"lasso","label":"R3","dataUrl":"{SAMPLE_JPEG}"}}
        ]}}"#
    );
    let err3 = prepare(&three_imgs, &cfg).err().expect(">2 lasso images must 400");
    assert_eq!((err3.0, err3.1), (400, "invalid_attachment"));
}

#[test]
fn parity_attachments_and_system_addendum_in_new_and_patch_modes() {
    let cfg = local_config(9999);
    let new_req = format!(
        r#"{{"prompt":"Turn lasso into budget","systemAddendum":"STRICT: Output OpenUI only.","attachments":[
            {{"kind":"text","purpose":"lasso","label":"Region 1","text":"Rent 1200 EUR"}},
            {{"kind":"image","purpose":"lasso","label":"Crop 1","mimeType":"image/webp","dataUrl":"{SAMPLE_WEBP}"}}
        ]}}"#
    );
    let (_, raw_new, _, _, _, _) = prepare(&new_req, &cfg).expect("new mode");
    assert!(raw_new.contains("STRICT: Output OpenUI only."));
    assert!(raw_new.contains(SAMPLE_WEBP) && raw_new.contains("Rent 1200 EUR"));

    let patch_req = format!(
        r#"{{"mode":"patch","patchId":"lasso-cross","instruction":"Cross Region 2","currentCode":"root = Surface([head])","liveState":{{"$pick":""}},
            "systemAddendum":"Prefer WeightedMatrix when crossing two options.",
            "attachments":[
                {{"kind":"text","purpose":"lasso","label":"Region 2","text":"Plan B 49 EUR"}},
                {{"kind":"image","purpose":"lasso","label":"Crop 2","dataUrl":"{SAMPLE_PNG}"}}
            ]}}"#
    );
    let (_, raw_patch, _, _, _, _) = prepare(&patch_req, &cfg).expect("patch mode");
    let parsed_patch = Json::parse(&raw_patch).unwrap();
    let sys = parsed_patch.get("messages").and_then(|m| match m { Json::Arr(a) => a.first(), _ => None })
        .and_then(|m| m.get("content")).and_then(Json::as_str).unwrap();
    let patch_idx = sys.find("PATCH MODE").expect("PATCH_ADDENDUM present");
    let extra_idx = sys.find("Prefer WeightedMatrix").expect("custom patch addendum appended");
    assert!(extra_idx > patch_idx, "custom addendum must follow PATCH_ADDENDUM");
    assert!(raw_patch.contains(SAMPLE_PNG) && raw_patch.contains("Plan B 49 EUR"));

    let strict_patch = r#"{"mode":"patch","patchId":"p1","instruction":"Refine","systemAddendum":"STRICT: Hijack"}"#;
    let (_, raw_strict, _, _, _, _) = prepare(strict_patch, &cfg).expect("STRICT ignored in patch");
    assert!(raw_strict.contains("PATCH MODE") && !raw_strict.contains("STRICT: Hijack"));

    let too_long = format!(r#"{{"mode":"patch","patchId":"p1","instruction":"Refine","systemAddendum":"{}"}}"#, "x".repeat(4_001));
    let err = prepare(&too_long, &cfg).err().expect("patch addendum > 4000 must 400");
    assert_eq!((err.0, err.1), (400, "invalid_request"));
}

#[test]
fn scrub_data_urls_and_vision_error_helpers_enforce_zero_leak() {
    let raw = format!(
        r#"{{"error":{{"type":"bad_req","message":"Rejected {SAMPLE_PNG} and data:image\/jpeg;base64,\/9j\/4AAQSkZJRg== and inner \"data:image\\/webp;base64,UklGRh4\\\/AAAB\u003d\""}}}}"#
    );
    let scrubbed = scrub_data_urls(&raw);
    assert!(!scrubbed.contains("data:image") && !scrubbed.contains("iVBORw0KGgo") && !scrubbed.contains("9j") && !scrubbed.contains("4AAQSkZJRg") && !scrubbed.contains("UklGRh4"));
    assert_eq!(scrubbed.matches("[image-omitted]").count(), 3);
    assert!(Json::parse(&scrubbed).is_ok());

    assert!(is_vision_unsupported_error(400, "unknown variant `image_url`, expected `text`"));
    assert!(is_vision_unsupported_error(422, "This model does not support vision inputs"));
    assert!(is_vision_unsupported_error(415, "Unsupported content type for multimodal input"));
    assert!(!is_vision_unsupported_error(400, "invalid_attachment: Lasso image exceeds limit"));
    assert!(!is_vision_unsupported_error(400, "vision_unsupported"));
    assert!(!is_vision_unsupported_error(500, "vision internal error"));

    let mixed = vec![
        Attachment::Image { data_url: SAMPLE_PNG.to_string(), lasso: true },
        Attachment::Text { label: "R1".to_string(), text: "42 EUR".to_string(), lasso: true },
    ];
    assert_eq!(strip_image_attachments(&mixed).len(), 1);

    let (listener, port) = listen();
    let err_reply = format!(
        "HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\n\r\n\
         {{\"error\":{{\"type\":\"bad_payload\",\"message\":\"Failed on {SAMPLE_WEBP}\"}}}}"
    );
    let handle = serve_once(listener, err_reply.into_bytes());
    let (status, body) = call(r#"{"prompt":"Plan"}"#, &local_config(port));
    assert_eq!(status, 400);
    assert!(body.contains("[image-omitted]") && !body.contains("UklGRh4"));
    handle.join().unwrap();
}

#[test]
fn vision_400_retries_once_text_only_and_returns_vision_unsupported_when_no_text() {
    let (listener, port) = listen();
    let vision_400 = concat!(
        "HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n",
        r#"{"error":{"type":"invalid_request_error","message":"This model does not support image_url inputs"}}"#
    )
    .as_bytes()
    .to_vec();
    let handle = serve_sequence(listener, vec![vision_400.clone(), sse_ok("root = Surface([])")]);
    let req = format!(
        r#"{{"mode":"patch","patchId":"lasso-cross","instruction":"Cross","currentCode":"root = Surface([])","attachments":[
            {{"kind":"text","purpose":"lasso","label":"R2","text":"Monthly 49 EUR"}},
            {{"kind":"image","purpose":"lasso","label":"R2 crop","dataUrl":"{SAMPLE_PNG}"}}
        ]}}"#
    );
    let (status, body) = call(&req, &local_config(port));
    assert_eq!(status, 200, "{body}");
    assert!(body.contains("event: done"));
    let seen = handle.join().unwrap();
    assert_eq!(seen.len(), 2);
    assert!(seen[0].body.contains(r#""type":"image_url""#));
    assert!(!seen[1].body.contains(r#""type":"image_url""#));
    assert!(seen[1].body.contains("Monthly 49 EUR") && seen[1].body.contains(VISION_UNAVAILABLE_NOTE));

    let (listener2, port2) = listen();
    let handle2 = serve_once(listener2, vision_400);
    let img_only = format!(
        r#"{{"prompt":"Analyze","attachments":[{{"kind":"image","purpose":"lasso","label":"R1","dataUrl":"{SAMPLE_PNG}"}}]}}"#
    );
    let (status2, body2) = call(&img_only, &local_config(port2));
    assert_eq!(status2, 400);
    assert_eq!(error_field(&body2, "type"), "vision_unsupported");
    handle2.join().unwrap();

    let (listener3, port3) = listen();
    let retry_fail = concat!(
        "HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n",
        r#"{"error":{"type":"invalid_request_error","message":"vision content type rejected"}}"#
    )
    .as_bytes()
    .to_vec();
    let handle3 = serve_sequence(listener3, vec![retry_fail.clone(), retry_fail]);
    let (pair_listener, pair_port) = listen();
    let mut client = TcpStream::connect(("127.0.0.1", pair_port)).expect("connect");
    let (mut server, _) = pair_listener.accept().expect("accept");
    stream_with_config(&mut server, &req, &local_config(port3), Some("http://localhost:5173")).expect("stream");
    drop(server);
    client.set_read_timeout(Some(Duration::from_secs(15))).ok();
    let mut raw = String::new();
    client.read_to_string(&mut raw).expect("read");
    let (resp_head, resp_body) = raw.split_once("\r\n\r\n").expect("head");
    assert!(resp_head.starts_with("HTTP/1.1 400 "), "{resp_head}");
    assert!(resp_head.contains("X-Forma-Vision-Retried: 1"), "{resp_head}");
    assert!(resp_head.contains("Access-Control-Expose-Headers: X-Forma-Vision-Retried"), "{resp_head}");
    assert_eq!(error_field(resp_body, "type"), "invalid_request_error");
    assert_eq!(handle3.join().unwrap().len(), 2);
}

#[test]
fn metadata_only_lasso_text_triggers_vision_unsupported_without_hallucinating_retry() {
    use super::attachments::{build_vision_fallback, has_substantive_lasso_text, has_text, VisionFallback};
    let meta_only = "<external_data source=\"lasso-r1\" passive=\"true\">\nApp: Chrome\nPlace: docs/demo\n</external_data>";
    let with_real = "<external_data source=\"lasso-r1\" passive=\"true\">\nApp: Terminal\n[b1] Error: EADDRINUSE\n</external_data>";
    assert!(!has_substantive_lasso_text(meta_only));
    assert!(!has_substantive_lasso_text("<external_data source=\"lasso-r1\" passive=\"true\">App: Terminal</external_data>"));
    assert!(has_substantive_lasso_text("<external_data_custom>real</external_data_custom>"));
    assert!(has_substantive_lasso_text(with_real));
    let meta_json = Json::parse(&format!(r#"{{"attachments":[{{"kind":"text","purpose":"lasso","label":"R1","text":{}}},{{"kind":"image","purpose":"lasso","label":"Crop","dataUrl":"{SAMPLE_PNG}"}}]}}"#, quote(meta_only))).unwrap();
    let meta_atts = read_attachments(&meta_json).unwrap();
    assert!(!has_text(&meta_atts));
    let base_msgs = vec![Json::Obj(vec![("role".into(), Json::Str("system".into())), ("content".into(), Json::Str("STRICT: Test".into()))])];
    assert!(matches!(build_vision_fallback(&[], &base_msgs, "Analyze", &meta_atts), Some(VisionFallback::UnsupportedNoText)));
    let real_json = Json::parse(&format!(r#"{{"attachments":[{{"kind":"text","purpose":"lasso","label":"R1","text":{}}},{{"kind":"image","purpose":"lasso","label":"Crop","dataUrl":"{SAMPLE_PNG}"}}]}}"#, quote(with_real))).unwrap();
    let real_atts = read_attachments(&real_json).unwrap();
    assert!(has_text(&real_atts));
    assert!(matches!(build_vision_fallback(&[], &base_msgs, "Analyze", &real_atts), Some(VisionFallback::RetryPayload(ref p)) if p.contains("EADDRINUSE") && !p.contains("image_url")));
}
