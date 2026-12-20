//! Protected OS process detection, app-name normalization, and brand icon classification (macOS + Windows).

const PROTECTED_NAMES: &[&str] = &[
    "kernel_task", "launchd", "windowserver", "windowmanager", "loginwindow", "finder", "dock",
    "systemuiserver", "controlcenter", "notificationcenter", "spotlight", "usereventagent",
    "coreaudiod", "bluetoothd", "mds", "mds_stores", "mdworker", "mdworker_shared", "syslogd",
    "opendirectoryd", "configd", "powerd", "runningboardd", "backboardd", "cfprefsd", "distnoted",
    "trustd", "securityd", "fseventsd", "mdnsresponder", "cloudd", "bird", "coreduetd", "sharingd",
    "commcenter", "locationd", "biomed", "reportcrash", "kernelmanagerd", "xprotect",
    "xprotectremediator", "airplayxpchelper", "coreservicesd", "iconservicesagent", "nsurlsessiond",
    "forma-engine", "forma-desktop", "forma", "macos", "system", "idle", "registry", "ntoskrnl",
    "smss", "csrss", "wininit", "services", "lsass", "dwm", "explorer", "svchost",
    "memory compression", "winlogon", "fontdrvhost", "sihost", "taskhostw", "audiodg",
    "spoolsv", "searchindexer", "msmpeng", "securityhealthservice", "runtimebroker",
    "shellexperiencehost", "startmenuexperiencehost", "ctfmon", "conhost", "wmiprvse",
    "dashost", "dllhost",
];

pub fn is_protected_name(raw: &str) -> bool {
    let trimmed = raw.trim();
    let lower_full = trimmed.to_ascii_lowercase();
    if lower_full.starts_with("/system/")
        || lower_full.starts_with("/usr/libexec/")
        || lower_full.starts_with("/usr/sbin/")
        || lower_full.starts_with("/sbin/")
        || lower_full.starts_with("/library/apple/")
        || lower_full.contains("\\windows\\system32\\")
        || lower_full.contains("\\windows\\syswow64\\")
    {
        return true;
    }
    let base = trimmed.rsplit(['/', '\\']).next().unwrap_or(trimmed).trim();
    let lower = base.strip_suffix(".exe").unwrap_or(base).to_ascii_lowercase();
    if lower.starts_with("com.apple.") || lower.starts_with("mdworker") || lower.starts_with("xprotect") {
        return true;
    }
    PROTECTED_NAMES.iter().any(|&p| lower == p)
}

/// Extract clean human application name from a macOS executable path or Windows process name.
pub fn normalize_app_name(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(pos) = trimmed.find(".app/") {
        let prefix = &trimmed[..pos];
        if let Some(app) = prefix.rsplit('/').next() {
            if !app.is_empty() {
                return clean_helper_suffix(app);
            }
        }
    }
    if trimmed.to_ascii_lowercase().contains("/com.apple.") {
        return "macOS".to_string();
    }
    let base = trimmed.rsplit(['/', '\\']).next().unwrap_or(trimmed);
    let no_ext = base.strip_suffix(".exe").or_else(|| base.strip_suffix(".app")).unwrap_or(base);
    clean_helper_suffix(no_ext)
}

fn clean_helper_suffix(name: &str) -> String {
    if name.to_ascii_lowercase().starts_with("com.apple.") {
        return "macOS".to_string();
    }
    for suffix in [" Helper", " (Renderer)", " (GPU)", " (Plugin)", " Renderer", " Agent"] {
        if let Some(idx) = name.find(suffix) {
            let head = name[..idx].trim();
            if !head.is_empty() {
                return head.to_string();
            }
        }
    }
    match name.to_ascii_lowercase().as_str() {
        "chrome" => "Google Chrome".to_string(),
        "msedge" => "Microsoft Edge".to_string(),
        "code" | "code helper" => "Visual Studio Code".to_string(),
        "com.docker.backend" | "com.docker.virtualization" | "docker desktop" | "vmmem" => "Docker Desktop".to_string(),
        "windowserver" => "WindowServer".to_string(),
        "mdworker" | "mdworker_shared" | "mds" | "mds_stores" => "Spotlight".to_string(),
        "figma_agent" => "Figma".to_string(),
        "firefox" => "Firefox".to_string(),
        "safari" => "Safari".to_string(),
        "slack" => "Slack".to_string(),
        "discord" => "Discord".to_string(),
        "spotify" => "Spotify".to_string(),
        "notion" => "Notion".to_string(),
        "cursor" => "Cursor".to_string(),
        "arc" => "Arc".to_string(),
        "brave browser" | "brave" => "Brave".to_string(),
        "xcode" => "Xcode".to_string(),
        "ollama" => "Ollama".to_string(),
        _ => name.to_string(),
    }
}

pub fn brand_for_name(name: &str) -> &'static str {
    let l = name.to_ascii_lowercase();
    if l.contains("chrome") { "chrome" }
    else if l.contains("safari") { "safari" }
    else if l.contains("firefox") { "firefox" }
    else if l.contains("edge") { "edge" }
    else if l.contains("arc") { "arc" }
    else if l.contains("brave") { "brave" }
    else if l.contains("docker") || l == "vmmem" { "docker" }
    else if l.contains("figma") { "figma" }
    else if l.contains("cursor") { "cursor" }
    else if l.contains("visual studio code") || l == "code" || l.contains("vscode") || l.contains("vs code") { "vscode" }
    else if l.contains("slack") { "slack" }
    else if l.contains("discord") { "discord" }
    else if l.contains("spotify") { "spotify" }
    else if l.contains("notion") { "notion" }
    else if l.contains("xcode") { "xcode" }
    else if l.contains("chatgpt") || l.contains("openai") { "chatgpt" }
    else if l.contains("claude") { "claude" }
    else if l.contains("obsidian") { "obsidian" }
    else if l.contains("telegram") { "telegram" }
    else if l.contains("whatsapp") { "whatsapp" }
    else if l.contains("zoom") { "zoom" }
    else if l.contains("teams") { "teams" }
    else if l.contains("steam") { "steam" }
    else if l.contains("terminal") || l.contains("iterm") || l.contains("warp") || l.contains("ghostty") { "terminal" }
    else if l.contains("rust") || l.contains("cargo") { "rust" }
    else if l.contains("node") || l.contains("npm") { "node" }
    else if l.contains("windowserver") || l.contains("windowmanager") || l.contains("finder") || l.contains("spotlight") || l.contains("macos") || l.contains("xprotect") || l.starts_with("com.apple.") { "macos" }
    else if l.contains("explorer") || l.contains("dwm") || l.contains("system") || l.contains("msmpeng") { "windows" }
    else { "app" }
}

pub fn estimate_app_gpu(brand: &str, cpu_pct: f64) -> f64 {
    let factor = match brand {
        "figma" | "macos" | "windows" | "steam" => 0.85,
        "chrome" | "safari" | "firefox" | "edge" | "arc" | "brave" => 0.45,
        "discord" | "vscode" | "cursor" | "zoom" => 0.25,
        _ => 0.08,
    };
    ((cpu_pct * factor).min(100.0) * 10.0).round() / 10.0
}
