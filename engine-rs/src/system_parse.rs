//! Cross-OS telemetry parsing & process grouping (macOS + Windows).

use std::collections::HashMap;
use crate::json::Json;
pub use crate::system_brands::{brand_for_name, estimate_app_gpu, is_protected_name, normalize_app_name};

#[derive(Debug, Clone, PartialEq)]
pub struct ProcEntry {
    pub id: String,
    pub name: String,
    pub brand: String,
    pub hint: String,
    pub ram_gb: f64,
    pub cpu_pct: f64,
    pub gpu_pct: f64,
    pub pids: Vec<u32>,
    pub protected: bool,
    pub icon_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SystemSnapshot {
    pub os: &'static str,
    pub machine: String,
    pub mem_total_gb: f64,
    pub mem_used_gb: f64,
    pub mem_pct: u32,
    pub swap_used_gb: f64,
    pub cpu_pct: u32,
    pub cpu_cores: u32,
    pub gpu_pct: u32,
    pub processes: Vec<ProcEntry>,
}

/// Parse macOS `vm_stat` output -> used bytes (App + Wired + Compressed, matching Activity Monitor).
pub fn parse_macos_vm_stat(text: &str) -> Option<u64> {
    let mut page_size: u64 = 16384;
    let mut active = 0u64;
    let mut wired = 0u64;
    let mut compressed = 0u64;
    let mut anonymous = 0u64;
    let mut purgeable = 0u64;
    for line in text.lines() {
        if let Some(pos) = line.find("page size of ") {
            let rest = &line[pos + "page size of ".len()..];
            if let Some(num) = rest.split_whitespace().next().and_then(|s| s.parse::<u64>().ok()) {
                page_size = num;
            }
            continue;
        }
        let Some((k, v)) = line.split_once(':') else { continue };
        let val = v.trim().trim_end_matches('.').parse::<u64>().unwrap_or(0);
        match k.trim() {
            "Pages active" => active = val,
            "Pages wired down" => wired = val,
            "Pages occupied by compressor" => compressed = val,
            "Anonymous pages" => anonymous = val,
            "Pages purgeable" => purgeable = val,
            _ => {}
        }
    }
    let pages = if anonymous > 0 {
        anonymous.saturating_sub(purgeable) + wired + compressed
    } else {
        active + wired + compressed
    };
    if pages == 0 { None } else { Some(pages.saturating_mul(page_size)) }
}

/// Parse `sysctl -n vm.swapusage` (`total = 2048.00M  used = 1432.50M  free = ...`) -> used GB.
pub fn parse_macos_swap_gb(text: &str) -> f64 {
    let Some(pos) = text.find("used =") else { return 0.0 };
    let token = text[pos + "used =".len()..].split_whitespace().next().unwrap_or("0M");
    let (num_str, unit) = token.split_at(token.len().saturating_sub(1));
    let val = num_str.parse::<f64>().unwrap_or(0.0);
    match unit {
        "G" | "g" => round2(val),
        "M" | "m" => round2(val / 1024.0),
        "K" | "k" => round2(val / (1024.0 * 1024.0)),
        _ => round2(token.parse::<f64>().unwrap_or(0.0) / 1024.0),
    }
}

/// Parse `ioreg -r -d 1 -w 0 -c IOAccelerator` for GPU device utilization %.
pub fn parse_macos_gpu_pct(text: &str) -> u32 {
    for key in ["\"Device Utilization %\"=", "\"Renderer Utilization %\"="] {
        if let Some(pos) = text.find(key) {
            let rest = &text[pos + key.len()..];
            let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
            if let Ok(pct) = digits.parse::<u32>() {
                return pct.min(100);
            }
        }
    }
    0
}

/// Parse macOS `ps -axo pid=,rss=,%cpu=,comm=` into grouped top processes + total normalized CPU %.
pub fn parse_macos_ps(text: &str, cpu_cores: u32, self_pid: u32) -> (Vec<ProcEntry>, u32) {
    let mut map: HashMap<String, ProcEntry> = HashMap::new();
    let mut raw_cpu_sum = 0.0f64;
    for line in text.lines() {
        let mut parts = line.split_whitespace();
        let Some(pid) = parts.next().and_then(|s| s.parse::<u32>().ok()) else { continue };
        let Some(rss_kb) = parts.next().and_then(|s| s.parse::<f64>().ok()) else { continue };
        let Some(cpu) = parts.next().and_then(|s| s.parse::<f64>().ok()) else { continue };
        let comm: Vec<&str> = parts.collect();
        if comm.is_empty() || pid <= 1 || pid == self_pid { continue; }
        let raw_comm = comm.join(" ");
        raw_cpu_sum += cpu;
        let name = normalize_app_name(&raw_comm);
        if name.is_empty() || name.eq_ignore_ascii_case("ps") { continue; }
        let key = name.to_ascii_lowercase();
        let protected = is_protected_name(&raw_comm) || is_protected_name(&name);
        let ram_gb = rss_kb / (1024.0 * 1024.0);
        let raw_brand = brand_for_name(&name);
        let brand = if protected && raw_brand == "app" { "macos" } else { raw_brand };
        let entry = map.entry(key.clone()).or_insert_with(|| ProcEntry {
            id: slug(&key),
            brand: brand.to_string(),
            name,
            hint: String::new(),
            ram_gb: 0.0,
            cpu_pct: 0.0,
            gpu_pct: 0.0,
            pids: Vec::new(),
            protected,
            icon_key: None,
        });
        if entry.icon_key.is_none() {
            entry.icon_key = crate::system_icons::resolve_macos_app_path(&raw_comm, &entry.name)
                .filter(|p| p.exists())
                .and_then(|p| crate::system_icons::register_icon_target(&entry.id, &p));
        }
        entry.ram_gb += ram_gb;
        entry.cpu_pct += cpu;
        entry.protected = entry.protected || protected;
        if entry.protected && entry.brand == "app" { entry.brand = "macos".to_string(); }
        entry.pids.push(pid);
    }
    let cores = cpu_cores.max(1) as f64;
    let total_cpu = ((raw_cpu_sum / cores).round() as u32).min(100);
    let mut list: Vec<ProcEntry> = map
        .into_values()
        .filter(|e| e.ram_gb >= 0.02 || e.cpu_pct >= 1.0)
        .map(|mut e| {
            let n = e.pids.len();
            e.hint = if e.protected { "Système".to_string() }
                else if n > 1 { format!("{n} processus") }
                else { format!("PID {}", e.pids[0]) };
            e.ram_gb = round2(e.ram_gb);
            e.cpu_pct = round1((e.cpu_pct / cores).min(100.0));
            e.gpu_pct = estimate_app_gpu(&e.brand, e.cpu_pct);
            e
        })
        .collect();
    list.sort_by(|a, b| b.ram_gb.partial_cmp(&a.ram_gb).unwrap_or(std::cmp::Ordering::Equal));
    list.truncate(12);
    (list, total_cpu)
}

/// Parse PowerShell JSON output on Windows into a full `SystemSnapshot` (handles single-object & single-PID JSON).
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn parse_windows_ps_json(raw: &str, self_pid: u32) -> Result<SystemSnapshot, String> {
    let doc = Json::parse(raw.trim().trim_start_matches('\u{feff}'))?;
    let total_gb = round2(doc.get("memTotalGb").and_then(Json::as_f64).unwrap_or(16.0).max(1.0));
    let used_gb = round2(doc.get("memUsedGb").and_then(Json::as_f64).unwrap_or(8.0).clamp(0.0, total_gb));
    let mem_pct = ((used_gb / total_gb) * 100.0).round() as u32;
    let swap_gb = round2(doc.get("swapUsedGb").and_then(Json::as_f64).unwrap_or(0.0).max(0.0));
    let cpu_pct = (doc.get("cpuPct").and_then(Json::as_f64).unwrap_or(0.0).round() as u32).min(100);
    let cpu_cores = (doc.get("cpuCores").and_then(Json::as_f64).unwrap_or(4.0) as u32).max(1);
    let gpu_pct = (doc.get("gpuPct").and_then(Json::as_f64).unwrap_or(0.0).round() as u32).min(100);
    let machine = doc.get("machine").and_then(Json::as_str).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("Windows PC").to_string();
    let raw_items: Vec<&Json> = match doc.get("processes") {
        Some(Json::Arr(items)) => items.iter().collect(),
        Some(obj @ Json::Obj(_)) => vec![obj],
        _ => Vec::new(),
    };
    let mut processes = Vec::new();
    for item in raw_items {
        let raw_name = item.get("name").and_then(Json::as_str).unwrap_or("");
        if raw_name.is_empty() { continue; }
        let raw_path = item.get("path").and_then(Json::as_str).unwrap_or("");
        let name = normalize_app_name(raw_name);
        let pids: Vec<u32> = match item.get("pids") {
            Some(Json::Arr(arr)) => arr.iter().filter_map(Json::as_f64).map(|v| v as u32).filter(|&p| p > 4 && p != self_pid).collect(),
            Some(Json::Num(n)) => {
                let p = *n as u32;
                if p > 4 && p != self_pid { vec![p] } else { Vec::new() }
            }
            _ => Vec::new(),
        };
        if pids.is_empty() { continue; }
        let protected = is_protected_name(raw_path) || is_protected_name(raw_name) || is_protected_name(&name);
        let ram_gb = round2(item.get("ramGb").and_then(Json::as_f64).unwrap_or(0.0));
        let cpu = round1(item.get("cpuPct").and_then(Json::as_f64).unwrap_or(0.0).clamp(0.0, 100.0));
        let raw_brand = brand_for_name(&name);
        let brand = if protected && raw_brand == "app" { "windows" } else { raw_brand }.to_string();
        let hint = if protected { "Système".to_string() } else if pids.len() > 1 { format!("{} processus", pids.len()) } else { format!("PID {}", pids[0]) };
        let gpu = estimate_app_gpu(&brand, cpu);
        let id = slug(&name);
        let icon_key = (!raw_path.is_empty())
            .then(|| std::path::Path::new(raw_path))
            .filter(|p| p.exists())
            .and_then(|p| crate::system_icons::register_icon_target(&id, p));
        processes.push(ProcEntry { id, name, brand, hint, ram_gb, cpu_pct: cpu, gpu_pct: gpu, pids, protected, icon_key });
    }
    Ok(SystemSnapshot { os: "windows", machine, mem_total_gb: total_gb, mem_used_gb: used_gb, mem_pct: mem_pct.min(100), swap_used_gb: swap_gb, cpu_pct, cpu_cores, gpu_pct, processes })
}

pub fn slug(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() { out.push(ch.to_ascii_lowercase()); }
        else if !out.ends_with('-') && !out.is_empty() { out.push('-'); }
    }
    out.trim_matches('-').to_string()
}

pub fn round1(v: f64) -> f64 { (v * 10.0).round() / 10.0 }
pub fn round2(v: f64) -> f64 { (v * 100.0).round() / 100.0 }

#[cfg(test)]
#[path = "system_parse_tests.rs"]
mod tests;
