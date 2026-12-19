//! Safe external HTTP(S) URL opener for the native Tauri shell (zero extra crates).

#[cfg(any(target_os = "macos", target_os = "linux"))]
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

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn encode_utf16_nul(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(target_os = "windows")]
fn open_windows_url(clean: &str) -> Result<(), String> {
    use std::ffi::c_void;
    const SW_SHOWNORMAL: i32 = 1;
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            operation: *const u16,
            file: *const u16,
            parameters: *const u16,
            directory: *const u16,
            show_cmd: i32,
        ) -> *mut c_void;
    }
    let op = encode_utf16_nul("open");
    let target = encode_utf16_nul(clean);
    let res = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if (res as isize) > 32 {
        Ok(())
    } else {
        Err(format!("open_failed:shell_execute_{}", res as isize))
    }
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let clean = validate_http_url(&url)?;
    #[cfg(target_os = "macos")]
    {
        Command::new("/usr/bin/open")
            .arg(clean)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("open_failed:{e}"))
    }
    #[cfg(target_os = "windows")]
    {
        open_windows_url(clean)
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(clean)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("open_failed:{e}"))
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        let _ = clean;
        Err("open_failed:unsupported_os".into())
    }
}

#[cfg(test)]
mod tests {
    use super::{encode_utf16_nul, validate_http_url};

    #[test]
    fn allows_clean_https_and_http_urls() {
        assert_eq!(
            validate_http_url("https://console.cloud.google.com/apis/credentials").unwrap(),
            "https://console.cloud.google.com/apis/credentials"
        );
        assert!(validate_http_url("http://127.0.0.1:4319/api/google/callback").is_ok());
    }

    #[test]
    fn allows_oauth_and_monid_urls_with_multiple_ampersands() {
        let oauth = "https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&redirect_uri=http://127.0.0.1:4319&scope=a&state=xyz";
        let monid = "https://app.monid.ai/connect?org=demo&view=signals&tab=trends&state=ok";
        for url in [oauth, monid] {
            let clean = validate_http_url(url).unwrap();
            assert_eq!(clean, url);
            let wide = encode_utf16_nul(clean);
            assert_eq!(wide.last(), Some(&0));
            assert!(!wide[..wide.len() - 1].contains(&0));
            assert_eq!(String::from_utf16(&wide[..wide.len() - 1]).unwrap(), url);
        }
    }

    #[test]
    fn uses_shell_execute_without_cmd_shell() {
        let src = include_str!("external_url.rs");
        let cmd_call = ["Command::new(", "\"cmd\""].concat();
        let cmd_exe = ["cmd", ".exe"].concat();
        assert!(!src.contains(&cmd_call));
        assert!(!src.contains(&cmd_exe));
        assert!(src.contains("ShellExecuteW"));
    }

    #[test]
    fn rejects_non_http_schemes_and_control_chars() {
        assert!(validate_http_url("javascript:alert(1)").is_err());
        assert!(validate_http_url("file:///etc/passwd").is_err());
        assert!(validate_http_url("https://example.com/a\nb").is_err());
        assert!(validate_http_url("https://example.com/a b").is_err());
        assert!(validate_http_url("https://example.com/a\0b").is_err());
        assert!(validate_http_url("").is_err());
    }
}
