//! Google OAuth 2.0 (Authorization Code + PKCE S256) and RAM-only session store.

use std::collections::hash_map::RandomState;
use std::fs::File;
use std::hash::{BuildHasher, Hasher};
use std::io::Read;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::env_config::dotenv_get;
use crate::google_api::{curl_get, curl_post_form, query_param, url_encode};
use crate::json::{quote, Json};

const DEFAULT_ORIGIN: &str = "http://127.0.0.1:5179";
const ENGINE_ORIGIN: &str = "http://127.0.0.1:4319";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const USERINFO_URL: &str = "https://www.googleapis.com/oauth2/v2/userinfo";
const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const PENDING_TTL_SECS: u64 = 900;
const SERVICES: [&str; 3] = ["gmail", "drive", "calendar"];

#[derive(Clone)]
pub struct GoogleSession {
    pub access_token: String, pub refresh_token: Option<String>, pub expires_at: u64,
    pub email: String, pub name: String, pub picture: String, pub scopes: Vec<String>,
}
struct PendingOAuth { state: String, code_verifier: String, redirect_uri: String, services: Vec<String>, created_at: u64 }

fn session_store() -> &'static Mutex<Option<GoogleSession>> { static S: OnceLock<Mutex<Option<GoogleSession>>> = OnceLock::new(); S.get_or_init(|| Mutex::new(None)) }
fn pending_store() -> &'static Mutex<Option<PendingOAuth>> { static P: OnceLock<Mutex<Option<PendingOAuth>>> = OnceLock::new(); P.get_or_init(|| Mutex::new(None)) }
pub fn now_secs() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

fn env_var(key: &str) -> Option<String> {
    if let Ok(raw) = std::env::var(key) { if !raw.trim().is_empty() { return Some(raw.trim().to_string()); } }
    dotenv_get(key)
}
pub fn client_id() -> Option<String> { env_var("FORMA_GOOGLE_CLIENT_ID") }
fn client_secret() -> Option<String> { env_var("FORMA_GOOGLE_CLIENT_SECRET") }
pub fn is_valid_client_id(raw: &str) -> bool {
    let s = raw.trim();
    s.len() >= 37 && s.len() <= 180 && s.ends_with(".apps.googleusercontent.com")
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
}

pub fn normalize_services(raw: &[String]) -> Vec<String> {
    let out: Vec<String> = SERVICES.iter().filter(|s| raw.iter().any(|r| r == *s)).map(|s| s.to_string()).collect();
    if out.is_empty() { SERVICES.iter().map(|s| s.to_string()).collect() } else { out }
}
pub fn services_to_scope_string(services: &[String]) -> String {
    let mut scopes = vec!["openid", "email", "profile"];
    for s in services {
        if s == "gmail" { scopes.push("https://www.googleapis.com/auth/gmail.readonly"); }
        else if s == "drive" { scopes.push("https://www.googleapis.com/auth/drive.metadata.readonly"); }
        else if s == "calendar" { scopes.push("https://www.googleapis.com/auth/calendar.readonly"); }
    }
    scopes.join(" ")
}
pub fn parse_granted_scopes(scope_str: &str, fallback: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    if scope_str.contains("gmail.readonly") { out.push("gmail".into()); }
    if scope_str.contains("drive.metadata.readonly") || scope_str.contains("drive.readonly") { out.push("drive".into()); }
    if scope_str.contains("calendar.readonly") { out.push("calendar".into()); }
    if out.is_empty() { fallback.to_vec() } else { out }
}
pub fn validate_origin(raw: &str) -> Option<String> {
    let s = raw.trim().trim_end_matches('/');
    if s.is_empty() || s.len() > 200 || s.bytes().any(|b| b <= 0x20 || b == b'@' || b == b'?' || b == b'#') { return None; }
    let (https, rest) = if let Some(r) = s.strip_prefix("https://") { (true, r) } else if let Some(r) = s.strip_prefix("http://") { (false, r) } else { return None; };
    if rest.is_empty() || rest.contains('/') { return None; }
    let (host, port) = match rest.rsplit_once(':') { Some((h, p)) => (h, Some(p)), None => (rest, None) };
    if let Some(p) = port { if p.is_empty() || p.parse::<u16>().ok().filter(|n| *n > 0).is_none() { return None; } }
    if (!https && host != "127.0.0.1" && host != "localhost") || host.is_empty() || !host.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-')) { return None; }
    Some(s.to_string())
}

pub fn sha256(data: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
        0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
        0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
        0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
    ];
    let mut h: [u32; 8] = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    let mut msg = data.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 { msg.push(0); }
    msg.extend_from_slice(&((data.len() as u64) * 8).to_be_bytes());
    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 { w[i] = u32::from_be_bytes([chunk[i*4], chunk[i*4+1], chunk[i*4+2], chunk[i*4+3]]); }
        for i in 16..64 {
            let s0 = w[i-15].rotate_right(7) ^ w[i-15].rotate_right(18) ^ (w[i-15] >> 3);
            let s1 = w[i-2].rotate_right(17) ^ w[i-2].rotate_right(19) ^ (w[i-2] >> 10);
            w[i] = w[i-16].wrapping_add(s0).wrapping_add(w[i-7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let t1 = hh.wrapping_add(e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25)).wrapping_add((e & f) ^ ((!e) & g)).wrapping_add(K[i]).wrapping_add(w[i]);
            let t2 = (a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22)).wrapping_add((a & b) ^ (a & c) ^ (b & c));
            hh = g; g = f; f = e; e = d.wrapping_add(t1); d = c; c = b; b = a; a = t1.wrapping_add(t2);
        }
        for (slot, delta) in h.iter_mut().zip([a, b, c, d, e, f, g, hh]) { *slot = slot.wrapping_add(delta); }
    }
    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() { out[i*4..i*4+4].copy_from_slice(&word.to_be_bytes()); }
    out
}

pub fn base64url(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::with_capacity((bytes.len() * 4 + 2) / 3);
    for c in bytes.chunks(3) {
        let n = ((c[0] as u32) << 16) | ((*c.get(1).unwrap_or(&0) as u32) << 8) | (*c.get(2).unwrap_or(&0) as u32);
        out.push(T[((n >> 18) & 63) as usize] as char); out.push(T[((n >> 12) & 63) as usize] as char);
        if c.len() > 1 { out.push(T[((n >> 6) & 63) as usize] as char); }
        if c.len() > 2 { out.push(T[(n & 63) as usize] as char); }
    }
    out
}
fn random_b64url(n_bytes: usize) -> String {
    let mut buf = vec![0u8; n_bytes];
    if File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut buf)).is_err() {
        static CTR: AtomicU64 = AtomicU64::new(1);
        for chunk in buf.chunks_mut(32) {
            let mut seed = [now_secs().to_le_bytes(), (std::process::id() as u64).to_le_bytes(), CTR.fetch_add(1, Ordering::Relaxed).to_le_bytes()].concat();
            let mut h = RandomState::new().build_hasher(); h.write(&seed);
            seed.extend_from_slice(&h.finish().to_le_bytes());
            chunk.copy_from_slice(&sha256(&seed)[..chunk.len()]);
        }
    }
    base64url(&buf)
}
pub fn pkce_challenge(verifier: &str) -> String { base64url(&sha256(verifier.as_bytes())) }
pub fn const_eq(a: &str, b: &str) -> bool {
    let (ab, bb) = (a.as_bytes(), b.as_bytes());
    !ab.is_empty() && ab.len() == bb.len() && ab.iter().zip(bb.iter()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn status_json() -> String {
    let guard = session_store().lock().unwrap_or_else(|p| p.into_inner());
    let (conn, em, nm, pic, sc) = match guard.as_ref() {
        Some(s) => (true, s.email.clone(), s.name.clone(), s.picture.clone(), s.scopes.iter().cloned().map(Json::Str).collect()),
        None => (false, String::new(), String::new(), String::new(), vec![]),
    };
    Json::Obj(vec![
        ("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("configured".into(), Json::Bool(client_id().is_some())),
        ("connected".into(), Json::Bool(conn)), ("email".into(), Json::Str(em)), ("name".into(), Json::Str(nm)), ("picture".into(), Json::Str(pic)), ("scopes".into(), Json::Arr(sc)),
    ]).to_json_string()
}

pub fn handle_auth_start(body: &str) -> Result<String, (u16, &'static str)> {
    let payload = if body.trim().is_empty() { Json::Obj(vec![]) } else { Json::parse(body).unwrap_or(Json::Obj(vec![])) };
    let body_cid = payload.get("clientId").and_then(Json::as_str).filter(|s| is_valid_client_id(s)).map(|s| s.trim().to_string());
    let token_mode = payload.get("mode").and_then(Json::as_str) == Some("token") || (body_cid.is_some() && client_secret().is_none());
    let Some(cid) = body_cid.or_else(client_id) else { return Ok(r#"{"ok":true,"readOnly":true,"configured":false,"error":"missing_client_id"}"#.into()); };
    let req_sv: Vec<String> = match payload.get("services") { Some(Json::Arr(a)) => a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect(), _ => vec![] };
    let services = normalize_services(&req_sv);
    let fallback_origin = if token_mode { ENGINE_ORIGIN } else { DEFAULT_ORIGIN };
    let origin = payload.get("origin").and_then(Json::as_str).and_then(validate_origin).unwrap_or_else(|| fallback_origin.into());
    let (redirect_uri, state, code_verifier) = (format!("{origin}/api/google/auth/callback"), random_b64url(24), random_b64url(36));
    let auth_url = if token_mode {
        format!("{AUTH_URL}?client_id={}&redirect_uri={}&response_type=token&scope={}&state={}&include_granted_scopes=true&prompt={}",
            url_encode(&cid), url_encode(&redirect_uri), url_encode(&services_to_scope_string(&services)), url_encode(&state), url_encode("select_account consent"))
    } else {
        format!("{AUTH_URL}?client_id={}&redirect_uri={}&response_type=code&scope={}&state={}&code_challenge={}&code_challenge_method=S256&access_type=offline&prompt={}",
            url_encode(&cid), url_encode(&redirect_uri), url_encode(&services_to_scope_string(&services)), url_encode(&state), url_encode(&pkce_challenge(&code_verifier)), url_encode("select_account consent"))
    };
    *pending_store().lock().unwrap_or_else(|p| p.into_inner()) = Some(PendingOAuth { state, code_verifier, redirect_uri, services, created_at: now_secs() });
    Ok(Json::Obj(vec![("ok".into(), Json::Bool(true)), ("readOnly".into(), Json::Bool(true)), ("configured".into(), Json::Bool(true)), ("authUrl".into(), Json::Str(auth_url))]).to_json_string())
}

pub fn token_callback_html() -> String {
    concat!(
        "<!doctype html><meta charset=\"utf-8\"><meta name=\"referrer\" content=\"no-referrer\"><title>Forma · Google</title>",
        "<body style=\"font-family:system-ui,-apple-system,sans-serif;padding:32px;color:#181613;background:#FAF8F4\"><p id=\"m\">Connexion à Forma…</p><script>",
        "(async()=>{const m=document.getElementById('m');const h=location.hash.startsWith('#')?location.hash.slice(1):'';",
        "try{history.replaceState(null,'',location.pathname);}catch{}",
        "const p=new URLSearchParams(h),t=(p.get('access_token')||'').trim(),s=(p.get('state')||'').trim(),e=(p.get('error')||'').trim();",
        "if(!t&&!e){m.textContent='Jeton absent. Tu peux fermer cet onglet.';return;}",
        "try{const r=await fetch('/api/google/auth/complete',{method:'POST',headers:{'Content-Type':'application/json'},",
        "body:JSON.stringify({state:s,accessToken:t,expiresIn:Number(p.get('expires_in')||'3600')||3600,scope:p.get('scope')||'',error:e})});",
        "if(r.ok){m.textContent='Compte Google connecté. Tu peux fermer cet onglet et revenir sur Forma.';try{window.close();}catch{}}",
        "else{m.textContent='Connexion refusée ou expirée. Relance depuis Forma.';}}",
        "catch{m.textContent='Impossible de joindre Forma en local.';}})();</script></body>"
    ).to_string()
}

pub fn handle_auth_complete(body: &str) -> Result<String, (u16, &'static str)> {
    let payload = Json::parse(body).map_err(|_| (400, "invalid_json"))?;
    let state = payload.get("state").and_then(Json::as_str).unwrap_or("").trim();
    let err = payload.get("error").and_then(Json::as_str).unwrap_or("").trim();
    let Some(p) = pending_store().lock().unwrap_or_else(|x| x.into_inner()).take() else { return Err((400, "invalid_state")); };
    if !err.is_empty() { return Err((400, "oauth_denied")); }
    if !const_eq(&p.state, state) || now_secs().saturating_sub(p.created_at) > PENDING_TTL_SECS { return Err((400, "invalid_state")); }
    let access_token = payload.get("accessToken").and_then(Json::as_str).unwrap_or("").trim().to_string();
    if access_token.is_empty() || access_token.len() > 4096 || access_token.bytes().any(|b| b <= 0x1f || b == 0x7f) { return Err((400, "invalid_token")); }
    let expires_in = payload.get("expiresIn").and_then(Json::as_f64).unwrap_or(3600.0).clamp(60.0, 86_400.0) as u64;
    let scopes = parse_granted_scopes(payload.get("scope").and_then(Json::as_str).unwrap_or(""), &p.services);
    let Ok((200, raw_u)) = curl_get(USERINFO_URL, &access_token) else { return Err((401, "userinfo_failed")); };
    let Ok(u) = Json::parse(&raw_u) else { return Err((502, "userinfo_failed")); };
    let sget = |k: &str| u.get(k).and_then(Json::as_str).unwrap_or("").trim().to_string();
    *session_store().lock().unwrap_or_else(|x| x.into_inner()) = Some(GoogleSession { access_token, refresh_token: None, expires_at: now_secs() + expires_in, email: sget("email"), name: sget("name"), picture: sget("picture"), scopes });
    Ok(r#"{"ok":true,"readOnly":true,"connected":true}"#.into())
}

pub fn callback_html(ok: bool, err: Option<&str>) -> String {
    let esc_html = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
    let esc_js = |s: &str| quote(s).replace('<', "\\u003c").replace('>', "\\u003e").replace('/', "\\/");
    let (msg, payload) = if ok { ("Google account connected. You can close this window.".to_string(), r#"{type:"forma:google-auth",ok:true}"#.to_string()) }
        else { let code = err.unwrap_or("oauth_failed"); (format!("Google sign-in failed ({}). You can close this window.", esc_html(code)), format!(r#"{{type:"forma:google-auth",ok:false,error:{}}}"#, esc_js(code))) };
    format!("<!doctype html><meta charset=\"utf-8\"><title>Forma · Google</title><body style=\"font-family:system-ui,sans-serif;padding:24px;color:#111\"><p>{msg}</p><script>if(window.opener){{window.opener.postMessage({payload},\"*\");}}window.close();</script></body>")
}

pub fn handle_auth_callback(query: Option<&str>) -> String {
    if let Some(err) = query_param(query, "error") { *pending_store().lock().unwrap_or_else(|p| p.into_inner()) = None; return callback_html(false, Some(&err)); }
    if query_param(query, "code").is_none() { return token_callback_html(); }
    let (Some(code), Some(state)) = (query_param(query, "code"), query_param(query, "state")) else { return callback_html(false, Some("missing_code_or_state")); };
    let Some(p) = pending_store().lock().unwrap_or_else(|p| p.into_inner()).take() else { return callback_html(false, Some("invalid_state")); };
    if !const_eq(&p.state, &state) || now_secs().saturating_sub(p.created_at) > PENDING_TTL_SECS { return callback_html(false, Some("invalid_state")); }
    let Some(cid) = client_id() else { return callback_html(false, Some("missing_client_id")); };
    let sec = client_secret();
    let mut form: Vec<(&str, &str)> = vec![("client_id", &cid), ("code", &code), ("code_verifier", &p.code_verifier), ("grant_type", "authorization_code"), ("redirect_uri", &p.redirect_uri)];
    if let Some(s) = sec.as_deref() { form.push(("client_secret", s)); }
    let Ok((200, raw_tok)) = curl_post_form(TOKEN_URL, &form) else { return callback_html(false, Some("token_exchange_failed")); };
    let Ok(tj) = Json::parse(&raw_tok) else { return callback_html(false, Some("token_parse_failed")); };
    let access_token = tj.get("access_token").and_then(Json::as_str).unwrap_or("").trim().to_string();
    if access_token.is_empty() { return callback_html(false, Some("missing_access_token")); }
    let refresh_token = tj.get("refresh_token").and_then(Json::as_str).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let expires_in = tj.get("expires_in").and_then(Json::as_f64).unwrap_or(3600.0).max(60.0) as u64;
    let scopes = parse_granted_scopes(tj.get("scope").and_then(Json::as_str).unwrap_or(""), &p.services);
    let Ok((200, raw_u)) = curl_get(USERINFO_URL, &access_token) else { return callback_html(false, Some("userinfo_failed")); };
    let Ok(u) = Json::parse(&raw_u) else { return callback_html(false, Some("userinfo_failed")); };
    let sget = |k: &str| u.get(k).and_then(Json::as_str).unwrap_or("").trim().to_string();
    *session_store().lock().unwrap_or_else(|p| p.into_inner()) = Some(GoogleSession { access_token, refresh_token, expires_at: now_secs() + expires_in, email: sget("email"), name: sget("name"), picture: sget("picture"), scopes });
    callback_html(true, None)
}

pub fn handle_disconnect() -> String {
    *pending_store().lock().unwrap_or_else(|p| p.into_inner()) = None;
    *session_store().lock().unwrap_or_else(|p| p.into_inner()) = None;
    status_json()
}

pub fn valid_session() -> Result<GoogleSession, (u16, &'static str)> {
    let mut sess = session_store().lock().unwrap_or_else(|p| p.into_inner()).clone().ok_or((401, "google_not_connected"))?;
    if now_secs() + 60 < sess.expires_at { return Ok(sess); }
    let Some(ref rt) = sess.refresh_token else { return if now_secs() < sess.expires_at { Ok(sess) } else { Err((401, "google_token_expired")) }; };
    let cid = client_id().ok_or((401, "google_token_expired"))?;
    let sec = client_secret();
    let mut form: Vec<(&str, &str)> = vec![("client_id", &cid), ("refresh_token", rt), ("grant_type", "refresh_token")];
    if let Some(s) = sec.as_deref() { form.push(("client_secret", s)); }
    let (200, raw) = curl_post_form(TOKEN_URL, &form).map_err(|_| (401, "google_token_expired"))? else { return Err((401, "google_token_expired")); };
    let j = Json::parse(&raw).map_err(|_| (401, "google_token_expired"))?;
    let new_tok = j.get("access_token").and_then(Json::as_str).unwrap_or("").trim().to_string();
    if new_tok.is_empty() { return Err((401, "google_token_expired")); }
    sess.access_token = new_tok;
    sess.expires_at = now_secs() + j.get("expires_in").and_then(Json::as_f64).unwrap_or(3600.0).max(60.0) as u64;
    if let Some(rt2) = j.get("refresh_token").and_then(Json::as_str).map(str::trim).filter(|s| !s.is_empty()) { sess.refresh_token = Some(rt2.to_string()); }
    *session_store().lock().unwrap_or_else(|p| p.into_inner()) = Some(sess.clone());
    Ok(sess)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pkce_s256_matches_rfc7636_vector() { assert_eq!(pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"); }
    #[test]
    fn validates_state_constant_time_and_origin() {
        assert!(const_eq("abc123", "abc123") && !const_eq("abc123", "abc124") && !const_eq("", ""));
        assert_eq!(validate_origin("http://127.0.0.1:5179/").as_deref(), Some("http://127.0.0.1:5179"));
        assert_eq!(validate_origin("https://forma.example.com").as_deref(), Some("https://forma.example.com"));
        assert!(validate_origin("http://evil.com").is_none() && validate_origin("https://a@b.com").is_none());
    }
    #[test]
    fn maps_scopes_and_escapes_callback_html() {
        assert_eq!(normalize_services(&[]), vec!["gmail", "drive", "calendar"]);
        assert_eq!(normalize_services(&["drive".into(), "bogus".into()]), vec!["drive"]);
        assert!(services_to_scope_string(&["gmail".into()]).contains("gmail.readonly"));
        assert_eq!(parse_granted_scopes("openid https://www.googleapis.com/auth/calendar.readonly", &["gmail".into()]), vec!["calendar"]);
        let html = callback_html(false, Some("</script><img src=x onerror=alert(1)>"));
        assert!(!html.contains("</script><img") && html.contains("&lt;/script&gt;") && html.contains("\\u003c\\/script\\u003e"));
        assert!(is_valid_client_id("123456789012-forma.apps.googleusercontent.com"));
        assert!(!is_valid_client_id("evil.com") && !is_valid_client_id("short.apps.googleusercontent.com"));
        let started = handle_auth_start(r#"{"clientId":"123456789012-forma.apps.googleusercontent.com","origin":"tauri://localhost","mode":"token"}"#).unwrap();
        assert!(started.contains("response_type=token") && started.contains("127.0.0.1%3A4319%2Fapi%2Fgoogle%2Fauth%2Fcallback"));
        assert!(token_callback_html().contains("history.replaceState") && token_callback_html().contains("/api/google/auth/complete"));
        assert_eq!(handle_auth_complete(r#"{"state":"wrong-state","accessToken":"tok"}"#), Err((400, "invalid_state")));
    }
}
