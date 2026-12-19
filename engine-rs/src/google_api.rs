//! Live read-only Google Workspace API bridge (`/api/google/*`): Gmail, Drive, Calendar.
//! Also houses the private `0600` temp-file curl transport so tokens never appear in process argv.

use std::fs::OpenOptions;
use std::io::{self, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};

use crate::google_oauth::{self, now_secs, GoogleSession};
use crate::http;
use crate::json::{quote, Json};

const GMAIL_BASE: &str = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
const DRIVE_BASE: &str = "https://www.googleapis.com/drive/v3/files";
const CAL_BASE: &str = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

pub fn url_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 16);
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') { out.push(b as char); } else { out.push_str(&format!("%{:02X}", b)); }
    }
    out
}
pub fn url_decode(s: &str) -> String {
    let (b, mut out, mut i) = (s.as_bytes(), Vec::with_capacity(s.len()), 0);
    let hex = |c: u8| match c { b'0'..=b'9' => Some(c - b'0'), b'a'..=b'f' => Some(c - b'a' + 10), b'A'..=b'F' => Some(c - b'A' + 10), _ => None };
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() { if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) { out.push((h << 4) | l); i += 3; continue; } }
        else if b[i] == b'+' { out.push(b' '); i += 1; continue; }
        out.push(b[i]); i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}
pub fn query_param(query: Option<&str>, key: &str) -> Option<String> {
    query?.split('&').find_map(|pair| { let (k, v) = pair.split_once('=').unwrap_or((pair, "")); (url_decode(k) == key).then(|| url_decode(v)) }).filter(|v| !v.is_empty())
}

struct CurlCfg { path: PathBuf }
impl CurlCfg {
    fn create(content: &str) -> io::Result<Self> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let path = std::env::temp_dir().join(format!("forma-g-{}-{}.conf", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        let mut opts = OpenOptions::new(); opts.write(true).create_new(true);
        #[cfg(unix)] std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
        let mut f = opts.open(&path)?; let cfg = Self { path };
        f.write_all(content.as_bytes())?; f.flush()?; Ok(cfg)
    }
}
impl Drop for CurlCfg { fn drop(&mut self) { let _ = std::fs::remove_file(&self.path); } }

fn run_curl(method: &str, url: &str, cfg_text: &str, redact: Option<&str>) -> Result<(u16, String), ()> {
    let cfg = CurlCfg::create(cfg_text).map_err(|_| ())?;
    let mut cmd = Command::new("curl");
    let out = crate::process_util::hide_console(&mut cmd)
        .args(["-q", "--proto", "=https", "--max-redirs", "0", "-sS", "-w", "\n%{http_code}", "--max-time", "12", "-X", method, url, "-K"])
        .arg(&cfg.path).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).output().map_err(|_| ())?;
    drop(cfg);
    if !out.status.success() { return Err(()); }
    let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
    if let Some(sec) = redact.filter(|s| !s.is_empty()) { text = text.replace(sec, "[redacted]"); }
    let split = text.rfind('\n').ok_or(())?;
    let status = text[split + 1..].trim().parse::<u16>().unwrap_or(0);
    (status >= 100).then(|| (status, text[..split].to_string())).ok_or(())
}
pub fn curl_get(url: &str, token: &str) -> Result<(u16, String), ()> {
    let esc: String = token.chars().filter(|c| !matches!(c, '\r' | '\n')).collect::<String>().replace('\\', "\\\\").replace('"', "\\\"");
    let cfg = format!("header = \"User-Agent: forma-studio\"\nheader = \"Accept: application/json\"\nheader = \"Authorization: Bearer {esc}\"\n");
    run_curl("GET", url, &cfg, Some(token))
}
pub fn curl_post_form(url: &str, pairs: &[(&str, &str)]) -> Result<(u16, String), ()> {
    let body = pairs.iter().map(|(k, v)| format!("{}={}", url_encode(k), url_encode(v))).collect::<Vec<_>>().join("&");
    let cfg = format!("header = \"User-Agent: forma-studio\"\nheader = \"Accept: application/json\"\nheader = \"Content-Type: application/x-www-form-urlencoded\"\ndata = \"{body}\"\n");
    run_curl("POST", url, &cfg, None)
}

pub fn handle_route(
    stream: &mut TcpStream, method: &str, path: &str, query: Option<&str>, body: &str, cors_origin: Option<&str>,
) -> Option<io::Result<()>> {
    if !path.starts_with("/api/google/") { return None; }
    if method == "GET" && path == "/api/google/auth/callback" {
        return Some(write_html(stream, 200, &google_oauth::handle_auth_callback(query)));
    }
    let res = match (method, path) {
        ("GET", "/api/google/status") => Ok(google_oauth::status_json()),
        ("POST", "/api/google/auth/start") => google_oauth::handle_auth_start(body),
        ("POST", "/api/google/auth/complete") => google_oauth::handle_auth_complete(body),
        ("POST", "/api/google/disconnect") | ("DELETE", "/api/google/session") => Ok(google_oauth::handle_disconnect()),
        ("GET", "/api/google/gmail") => handle_gmail(query),
        ("GET", "/api/google/drive") => handle_drive(query),
        ("GET", "/api/google/calendar") => handle_calendar(query),
        (_, "/api/google/status" | "/api/google/auth/start" | "/api/google/auth/callback" | "/api/google/auth/complete"
            | "/api/google/disconnect" | "/api/google/session" | "/api/google/gmail"
            | "/api/google/drive" | "/api/google/calendar") => {
            return Some(http::write_json(stream, 405, r#"{"ok":false,"error":"method_not_allowed"}"#, cors_origin));
        }
        _ => return Some(http::write_json(stream, 404, r#"{"ok":false,"error":"not_found"}"#, cors_origin)),
    };
    Some(match res {
        Ok(ok_body) => http::write_json(stream, 200, &ok_body, cors_origin),
        Err((status, code)) => http::write_json(stream, status, &format!(r#"{{"ok":false,"error":{}}}"#, quote(code)), cors_origin),
    })
}

fn write_html(stream: &mut TcpStream, status: u16, body: &str) -> io::Result<()> {
    let head = format!(
        "HTTP/1.1 {status} OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes())?; stream.write_all(body.as_bytes())?; stream.flush()
}
fn jstr(v: &Json, k: &str) -> String { v.get(k).and_then(Json::as_str).unwrap_or("").to_string() }
fn account_json(sess: &GoogleSession) -> Json { Json::Obj(vec![("email".into(), Json::Str(sess.email.clone())), ("name".into(), Json::Str(sess.name.clone()))]) }
fn map_google_err(status: u16) -> (u16, &'static str) {
    match status { 401 => (401, "google_auth_expired"), 403 => (403, "google_scope_denied"), 429 => (429, "google_rate_limited"), _ => (502, "google_upstream_error") }
}
fn header_val(msg: &Json, name: &str) -> String {
    let Some(Json::Arr(headers)) = msg.get("payload").and_then(|p| p.get("headers")) else { return String::new(); };
    headers.iter().find_map(|h| h.get("name").and_then(Json::as_str).filter(|k| k.eq_ignore_ascii_case(name)).map(|_| jstr(h, "value"))).unwrap_or_default()
}
fn gmail_folder(labels: &[String]) -> &'static str {
    if labels.iter().any(|l| l == "SENT") { "sent" } else if labels.iter().any(|l| l == "DRAFT") { "drafts" }
    else if labels.iter().any(|l| l == "SPAM") { "spam" } else if labels.iter().any(|l| l == "TRASH") { "trash" }
    else if labels.iter().any(|l| l == "INBOX") { "inbox" } else { "archive" }
}
fn gmail_has_attachment(msg: &Json, labels: &[String]) -> bool {
    if labels.iter().any(|l| l == "HAS_ATTACHMENT") || header_val(msg, "Content-Type").to_ascii_lowercase().contains("multipart/mixed") { return true; }
    let Some(Json::Arr(parts)) = msg.get("payload").and_then(|p| p.get("parts")) else { return false; };
    parts.iter().any(|p| p.get("filename").and_then(Json::as_str).is_some_and(|f| !f.is_empty()))
}
fn safe_id(id: &str) -> bool { !id.is_empty() && id.len() <= 128 && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) }

fn handle_gmail(query: Option<&str>) -> Result<String, (u16, &'static str)> {
    let sess = google_oauth::valid_session()?;
    let mut url = format!("{GMAIL_BASE}?maxResults=10");
    if let Some(q) = query_param(query, "q").as_deref().map(str::trim).filter(|s| !s.is_empty()) { url.push_str(&format!("&q={}", url_encode(q))); }
    let (status, raw) = curl_get(&url, &sess.access_token).map_err(|_| (502, "google_upstream_error"))?;
    if status != 200 { return Err(map_google_err(status)); }
    let list = Json::parse(&raw).map_err(|_| (502, "google_upstream_error"))?;
    let ids: Vec<String> = match list.get("messages") {
        Some(Json::Arr(arr)) => arr.iter().filter_map(|m| m.get("id").and_then(Json::as_str)).filter(|id| safe_id(id)).take(8).map(str::to_string).collect(),
        _ => vec![],
    };
    let tok = sess.access_token.as_str();
    let fetched: Vec<Option<Json>> = std::thread::scope(|s| {
        let handles: Vec<_> = ids.iter().map(|id| s.spawn(move || {
            let u = format!("{GMAIL_BASE}/{id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Content-Type");
            let (st, body) = curl_get(&u, tok).ok()?;
            (st == 200).then(|| Json::parse(&body).ok()).flatten()
        })).collect();
        handles.into_iter().map(|h| h.join().ok().flatten()).collect()
    });
    let messages: Vec<Json> = fetched.into_iter().flatten().map(|m| {
        let labels: Vec<String> = match m.get("labelIds") { Some(Json::Arr(a)) => a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect(), _ => vec![] };
        Json::Obj(vec![
            ("id".into(), Json::Str(jstr(&m, "id"))), ("from".into(), Json::Str(header_val(&m, "From"))),
            ("subject".into(), Json::Str(header_val(&m, "Subject"))), ("snippet".into(), Json::Str(jstr(&m, "snippet"))),
            ("date".into(), Json::Str(header_val(&m, "Date"))), ("unread".into(), Json::Bool(labels.iter().any(|l| l == "UNREAD"))),
            ("folder".into(), Json::Str(gmail_folder(&labels).into())), ("hasAttachment".into(), Json::Bool(gmail_has_attachment(&m, &labels))),
        ])
    }).collect();
    Ok(Json::Obj(vec![("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("account".into(), account_json(&sess)), ("messages".into(), Json::Arr(messages))]).to_json_string())
}

fn drive_kind(mime: &str) -> &'static str {
    if mime == "application/vnd.google-apps.folder" { "folder" }
    else if mime == "application/vnd.google-apps.document" || mime.contains("wordprocessing") || mime.contains("msword") { "doc" }
    else if mime == "application/vnd.google-apps.spreadsheet" || mime.contains("spreadsheet") || mime.contains("ms-excel") { "sheet" }
    else if mime == "application/vnd.google-apps.presentation" || mime.contains("presentation") || mime.contains("powerpoint") { "slide" }
    else if mime == "application/pdf" { "pdf" } else if mime.starts_with("image/") { "image" } else { "file" }
}

fn handle_drive(query: Option<&str>) -> Result<String, (u16, &'static str)> {
    let sess = google_oauth::valid_session()?;
    let filter = match query_param(query, "q").map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        Some(q) => format!("trashed = false and name contains '{}'", q.replace('\\', "\\\\").replace('\'', "\\'")),
        None => "trashed = false".to_string(),
    };
    let fields = "files(id,name,mimeType,modifiedTime,webViewLink,owners(displayName))";
    let url = format!("{DRIVE_BASE}?pageSize=14&orderBy={}&fields={}&q={}", url_encode("modifiedTime desc"), url_encode(fields), url_encode(&filter));
    let (status, raw) = curl_get(&url, &sess.access_token).map_err(|_| (502, "google_upstream_error"))?;
    if status != 200 { return Err(map_google_err(status)); }
    let parsed = Json::parse(&raw).map_err(|_| (502, "google_upstream_error"))?;
    let files: Vec<Json> = match parsed.get("files") {
        Some(Json::Arr(arr)) => arr.iter().map(|f| {
            let owner = match f.get("owners") { Some(Json::Arr(os)) => os.first().map(|o| jstr(o, "displayName")).unwrap_or_default(), _ => String::new() };
            Json::Obj(vec![
                ("id".into(), Json::Str(jstr(f, "id"))), ("name".into(), Json::Str(jstr(f, "name"))),
                ("kind".into(), Json::Str(drive_kind(&jstr(f, "mimeType")).into())), ("modified".into(), Json::Str(jstr(f, "modifiedTime"))),
                ("url".into(), Json::Str(jstr(f, "webViewLink"))), ("owner".into(), Json::Str(owner)),
            ])
        }).collect(),
        _ => vec![],
    };
    Ok(Json::Obj(vec![("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("account".into(), account_json(&sess)), ("files".into(), Json::Arr(files))]).to_json_string())
}

fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = y - i64::from(m <= 2); let era = y.div_euclid(400); let yoe = (y - era * 400) as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 } as u64) + 2) / 5 + u64::from(d) - 1;
    era * 146097 + ((yoe * 365 + yoe / 4 - yoe / 100 + doy) as i64) - 719468
}
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719468; let era = z.div_euclid(146097); let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); let mp = (5 * doy + 2) / 153;
    let (d, m) = ((doy - (153 * mp + 2) / 5 + 1) as u32, (if mp < 10 { mp + 3 } else { mp - 9 }) as u32);
    ((yoe as i64) + era * 400 + i64::from(m <= 2), m, d)
}
fn parse_day_to_epoch_days(raw: Option<&str>) -> i64 {
    if let Some(p) = raw.map(|s| s.trim().split('-').collect::<Vec<_>>()).filter(|p| p.len() == 3) {
        if let (Ok(y), Ok(m), Ok(d)) = (p[0].parse::<i64>(), p[1].parse::<u32>(), p[2].parse::<u32>()) {
            if (1970..=2200).contains(&y) && (1..=12).contains(&m) && (1..=31).contains(&d) { return days_from_civil(y, m, d); }
        }
    }
    (now_secs() / 86_400) as i64
}
fn fmt_iso_day(days: i64, suffix: &str) -> String { let (y, m, d) = civil_from_days(days); format!("{y:04}-{m:02}-{d:02}{suffix}") }

fn handle_calendar(query: Option<&str>) -> Result<String, (u16, &'static str)> {
    let sess = google_oauth::valid_session()?;
    let center = parse_day_to_epoch_days(query_param(query, "day").as_deref());
    let (time_min, time_max) = (fmt_iso_day(center - 1, "T00:00:00Z"), fmt_iso_day(center + 6, "T23:59:59Z"));
    let url = format!("{CAL_BASE}?singleEvents=true&orderBy=startTime&maxResults=16&timeMin={}&timeMax={}", url_encode(&time_min), url_encode(&time_max));
    let (status, raw) = curl_get(&url, &sess.access_token).map_err(|_| (502, "google_upstream_error"))?;
    if status != 200 { return Err(map_google_err(status)); }
    let parsed = Json::parse(&raw).map_err(|_| (502, "google_upstream_error"))?;
    let events: Vec<Json> = match parsed.get("items") {
        Some(Json::Arr(arr)) => arr.iter().filter(|e| jstr(e, "status") != "cancelled").map(|e| {
            let (st_obj, en_obj) = (e.get("start"), e.get("end"));
            let st_dt = st_obj.map(|o| jstr(o, "dateTime")).unwrap_or_default();
            let all_day = st_dt.is_empty();
            let start = if all_day { st_obj.map(|o| jstr(o, "date")).unwrap_or_default() } else { st_dt };
            let end = if all_day { en_obj.map(|o| jstr(o, "date")).unwrap_or_default() } else { en_obj.map(|o| jstr(o, "dateTime")).unwrap_or_default() };
            Json::Obj(vec![
                ("id".into(), Json::Str(jstr(e, "id"))), ("title".into(), Json::Str(jstr(e, "summary"))),
                ("start".into(), Json::Str(start)), ("end".into(), Json::Str(end)), ("allDay".into(), Json::Bool(all_day)),
                ("location".into(), Json::Str(jstr(e, "location"))), ("htmlLink".into(), Json::Str(jstr(e, "htmlLink"))),
            ])
        }).collect(),
        _ => vec![],
    };
    Ok(Json::Obj(vec![("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("account".into(), account_json(&sess)), ("events".into(), Json::Arr(events))]).to_json_string())
}
