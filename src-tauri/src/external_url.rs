//! Safe external HTTP(S) URL opener for the native Tauri shell (zero extra crates).

use std::process::Command;

const MAX_URL_LEN: usize = 2048;

pub fn validate_http_url(raw: &str) -> Result<&str, String> {
    let clean = raw.trim();
    if clean.is_empty() || clean.len() > MAX_URL_LEN {
        return Err("invalid_url_length".into());
    }
    if !(clean.starts_with("https://") || clean.starts_with("http://")) {
        return Err("unsupported_scheme".into());
    }
    if clean.bytes().any(|b| b <= 0x20 || b == 0x7f) {
        return Err("invalid_url_chars".into());
    }
    Ok(clean)
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let clean = validate_http_url(&url)?;
    #[cfg(target_os = "macos")]
    let status = Command::new("/usr/bin/open").arg(clean).spawn();
    #[cfg(target_os = "windows")]
    let status = Command::new("cmd").args(["/C", "start", "", clean]).spawn();
    #[cfg(target_os = "linux")]
    let status = Command::new("xdg-open").arg(clean).spawn();
    status.map(|_| ()).map_err(|e| format!("open_failed:{e}"))
}

#[cfg(test)]
mod tests {
    use super::validate_http_url;

    #[test]
    fn allows_clean_https_and_http_urls() {
        assert_eq!(
            validate_http_url("https://console.cloud.google.com/apis/credentials").unwrap(),
            "https://console.cloud.google.com/apis/credentials"
        );
        assert!(validate_http_url("http://127.0.0.1:4319/api/google/callback").is_ok());
    }

    #[test]
    fn rejects_non_http_schemes_and_control_chars() {
        assert!(validate_http_url("javascript:alert(1)").is_err());
        assert!(validate_http_url("file:///etc/passwd").is_err());
        assert!(validate_http_url("https://example.com/a\nb").is_err());
        assert!(validate_http_url("https://example.com/a b").is_err());
        assert!(validate_http_url("").is_err());
    }
}
