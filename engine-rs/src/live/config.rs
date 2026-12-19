//! One-click runtime key endpoints: RAM-only, never echoed, never logged.

use std::io;
use std::net::TcpStream;

use super::reject;
use super::runtime::{self, RuntimeLiveKey};
use crate::env_config::LiveConfig;
use crate::http;
use crate::json::Json;

/// `POST /api/live/config`: store an in-memory session key and return the
/// public status payload (provider, model, allowlist, source — never the key).
pub fn handle_set_config(stream: &mut TcpStream, body: &str, cors_origin: Option<&str>) -> io::Result<()> {
    let payload = match Json::parse(body) {
        Ok(payload) => payload,
        Err(_) => return reject(stream, 400, "invalid_json", "Request body must be valid JSON.", cors_origin),
    };
    let api_key = payload.get("apiKey").and_then(Json::as_str).map(str::trim).unwrap_or("");
    if api_key.is_empty() || api_key.len() > 512 {
        return reject(stream, 400, "invalid_api_key", "apiKey must be a non-empty string under 512 characters.", cors_origin);
    }
    let provider = match payload.get("provider").and_then(Json::as_str).map(str::trim) {
        None | Some("") => "openui-gateway",
        Some("openui-gateway") => "openui-gateway",
        Some("openai-compatible") => "openai-compatible",
        Some(_) => return reject(stream, 400, "invalid_provider", "provider must be openui-gateway or openai-compatible.", cors_origin),
    };
    let base_url = payload.get("baseUrl").and_then(Json::as_str).map(str::trim).filter(|url| !url.is_empty());
    if let Some(url) = base_url {
        if !is_allowed_base_url(url) {
            return reject(stream, 400, "invalid_base_url", "baseUrl must start with https://, http://127.0.0.1 or http://localhost.", cors_origin);
        }
    }
    let model = payload.get("model").and_then(Json::as_str).map(str::trim).filter(|name| !name.is_empty());
    runtime::set_runtime_key(RuntimeLiveKey {
        api_key: api_key.to_string(),
        provider: provider.to_string(),
        base_url: base_url.map(str::to_string),
        model: model.map(str::to_string),
    });
    let status = LiveConfig::resolve();
    http::write_json(stream, 200, &status.status_json(), cors_origin)
}

/// `DELETE /api/live/config`: forget the session key and report public status.
pub fn handle_clear_config(stream: &mut TcpStream, cors_origin: Option<&str>) -> io::Result<()> {
    runtime::clear_runtime_key();
    let status = LiveConfig::resolve();
    http::write_json(stream, 200, &status.status_json(), cors_origin)
}

#[cfg(test)]
mod tests;

pub(crate) fn is_allowed_base_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    if lower.starts_with("https://") {
        return true;
    }
    ["http://127.0.0.1", "http://localhost"].iter().any(|prefix| {
        lower
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(':') || rest.starts_with('/'))
    })
}
