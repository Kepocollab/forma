//! Cross-platform OS telemetry (`/api/system/status`) and safe process close (`/api/system/kill`).
//! Supports macOS and Windows natively via zero-crate std::process::Command.

use std::io;
use std::net::TcpStream;
use std::process::Command;

use crate::disk;
use crate::http;
use crate::json::Json;
use crate::process_util::hide_console;
use crate::system_parse::{is_protected_name, ProcEntry, SystemSnapshot};
#[cfg(target_os = "macos")]
use crate::system_parse::{
    parse_macos_gpu_pct, parse_macos_ps, parse_macos_swap_gb, parse_macos_vm_stat, round2,
};
#[cfg(target_os = "windows")]
use crate::system_parse::parse_windows_ps_json;
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
use crate::system_parse::parse_macos_ps;

pub fn handle_route(
    stream: &mut TcpStream,
    method: &str,
    path: &str,
    body: &str,
    cors: Option<&str>,
) -> Option<io::Result<()>> {
    match (method, path) {
        ("GET", "/api/system/status") => Some(handle_status(stream, cors)),
        ("POST", "/api/system/kill") => Some(handle_kill(stream, body, cors)),
        ("GET", "/api/system/disk") => Some(disk::handle_disk_status(stream, cors)),
        ("POST", "/api/system/disk/purge") => Some(disk::handle_disk_purge(stream, body, cors)),
        (_, "/api/system/status")
        | (_, "/api/system/kill")
        | (_, "/api/system/disk")
        | (_, "/api/system/disk/purge") => Some(http::write_json(
            stream,
            405,
            r#"{"ok":false,"error":"method_not_allowed"}"#,
            cors,
        )),
        _ => None,
    }
}

fn handle_status(stream: &mut TcpStream, cors: Option<&str>) -> io::Result<()> {
    match collect_snapshot() {
        Ok(snap) => http::write_json(stream, 200, &snapshot_to_json(&snap).to_json_string(), cors),
        Err(err) => {
            let payload = Json::Obj(vec![
                ("ok".into(), Json::Bool(false)),
                ("error".into(), Json::Str(err)),
            ]);
            http::write_json(stream, 500, &payload.to_json_string(), cors)
        }
    }
}

fn handle_kill(stream: &mut TcpStream, body: &str, cors: Option<&str>) -> io::Result<()> {
    let Ok(doc) = Json::parse(body) else {
        return http::write_json(stream, 400, r#"{"ok":false,"error":"invalid_json"}"#, cors);
    };
    let mut pids: Vec<u32> = Vec::new();
    if let Some(pid) = doc.get("pid").and_then(Json::as_f64) {
        if pid >= 0.0 { pids.push(pid as u32); }
    }
    if let Some(Json::Arr(arr)) = doc.get("pids") {
        for item in arr {
            if let Some(pid) = item.as_f64() {
                if pid >= 0.0 && !pids.contains(&(pid as u32)) {
                    pids.push(pid as u32);
                }
            }
        }
    }
    if pids.is_empty() || pids.len() > 64 {
        return http::write_json(stream, 400, r#"{"ok":false,"error":"invalid_pids"}"#, cors);
    }
    let self_pid = std::process::id();
    let parent_pid = std::env::var("FORMA_PARENT_PID").ok().and_then(|s| s.trim().parse::<u32>().ok()).unwrap_or(0);
    // Pass 1: validate EVERY PID before terminating any process (zero partial mutation on 403).
    for &pid in &pids {
        if pid <= 1 || pid == self_pid || (parent_pid > 0 && pid == parent_pid) {
            return http::write_json(stream, 403, r#"{"ok":false,"error":"protected_process"}"#, cors);
        }
        if let Some(live_name) = live_process_name(pid) {
            if is_protected_name(&live_name) {
                return http::write_json(stream, 403, r#"{"ok":false,"error":"protected_process"}"#, cors);
            }
        }
    }
    // Pass 2: execute termination only after all targets pass safety checks.
    let mut killed = Vec::new();
    let mut skipped = Vec::new();
    for pid in pids {
        if terminate_pid(pid) {
            killed.push(Json::Num(pid as f64));
        } else {
            skipped.push(Json::Num(pid as f64));
        }
    }
    let resp = Json::Obj(vec![
        ("ok".into(), Json::Bool(true)),
        ("killed".into(), Json::Arr(killed)),
        ("skipped".into(), Json::Arr(skipped)),
    ]);
    http::write_json(stream, 200, &resp.to_json_string(), cors)
}

fn run_cmd(program: &str, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new(program);
    cmd.args(args);
    hide_console(&mut cmd);
    let out = cmd.output().ok()?;
    if !out.status.success() { return None; }
    Some(String::from_utf8_lossy(&out.stdout).into_owned())
}

#[cfg(target_os = "macos")]
fn collect_snapshot() -> Result<SystemSnapshot, String> {
    let mem_bytes = run_cmd("sysctl", &["-n", "hw.memsize"])
        .and_then(|s| s.trim().parse::<u64>().ok())
        .unwrap_or(8 * 1024 * 1024 * 1024);
    let mem_total_gb = round2(mem_bytes as f64 / (1024.0 * 1024.0 * 1024.0));
    let cpu_cores = run_cmd("sysctl", &["-n", "hw.ncpu"])
        .and_then(|s| s.trim().parse::<u32>().ok())
        .unwrap_or(8);
    let brand = run_cmd("sysctl", &["-n", "machdep.cpu.brand_string"])
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Mac".to_string());
    let mem_used_bytes = run_cmd("vm_stat", &[])
        .and_then(|s| parse_macos_vm_stat(&s))
        .unwrap_or(mem_bytes / 2);
    let mem_used_gb = round2((mem_used_bytes as f64 / (1024.0 * 1024.0 * 1024.0)).min(mem_total_gb));
    let mem_pct = ((mem_used_gb / mem_total_gb.max(0.1)) * 100.0).round() as u32;
    let swap_used_gb = run_cmd("sysctl", &["-n", "vm.swapusage"])
        .map(|s| parse_macos_swap_gb(&s))
        .unwrap_or(0.0);
    let ps_raw = run_cmd("ps", &["-axo", "pid=,rss=,%cpu=,comm="]).unwrap_or_default();
    let (processes, cpu_pct) = parse_macos_ps(&ps_raw, cpu_cores, std::process::id());
    let gpu_pct = run_cmd("ioreg", &["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"])
        .map(|s| parse_macos_gpu_pct(&s))
        .unwrap_or(0);
    let finder = std::path::Path::new("/System/Library/CoreServices/Finder.app");
    if finder.exists() { let _ = crate::system_icons::register_icon_target("macos", finder); }
    let machine = brand;
    Ok(SystemSnapshot {
        os: "macos",
        machine,
        mem_total_gb,
        mem_used_gb,
        mem_pct: mem_pct.min(100),
        swap_used_gb,
        cpu_pct,
        cpu_cores,
        gpu_pct,
        processes,
    })
}

#[cfg(target_os = "windows")]
fn collect_snapshot() -> Result<SystemSnapshot, String> {
    let script = r#"[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8;
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$cores = if ($cs -and $cs.NumberOfLogicalProcessors) { [math]::Max(1, [int]$cs.NumberOfLogicalProcessors) } else { 4 }
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
$pf = (Get-CimInstance Win32_PageFileUsage | Measure-Object -Property CurrentUsage -Sum).Sum
$gpu = 0
try {
  $gRows = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction Stop | Where-Object { $_.Name -like '*engtype_3D*' }
  $gSum = ($gRows | Measure-Object -Property UtilizationPercentage -Sum).Sum
  $gpu = if ($null -ne $gSum) { [math]::Min(100, [math]::Round([double]$gSum)) } else { 0 }
} catch { $gpu = 0 }
$cpuMap = @{}
try {
  Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -ErrorAction Stop | ForEach-Object {
    if ($_.IDProcess -gt 0) { $cpuMap[[int]$_.IDProcess] = [double]$_.PercentProcessorTime / $cores }
  }
} catch {}
$totGb = if ($os -and $os.TotalVisibleMemorySize) { [math]::Round([double]$os.TotalVisibleMemorySize / 1MB, 2) } else { 16 }
$freeGb = if ($os -and $os.FreePhysicalMemory) { [math]::Round([double]$os.FreePhysicalMemory / 1MB, 2) } else { 8 }
$usedGb = [math]::Max(0, [math]::Round($totGb - $freeGb, 2))
$cpuVal = if ($null -ne $cpu) { [double]$cpu } else { 0.0 }
$pfVal = if ($null -ne $pf) { [double]$pf } else { 0.0 }
$model = if ($cs -and $cs.Model) { "$($cs.Model)".Trim() } else { "Windows PC" }
$groups = Get-Process | Where-Object { $_.WorkingSet64 -gt 25MB } | Group-Object ProcessName | ForEach-Object {
  $cpuSum = 0.0
  foreach ($pr in $_.Group) { if ($cpuMap.ContainsKey($pr.Id)) { $cpuSum += $cpuMap[$pr.Id] } }
  $pPath = ""; try { $pPath = ($_.Group | Select-Object -First 1).Path } catch {}
  [pscustomobject]@{
    name = $_.Name; path = $pPath
    ramGb = [math]::Round((($_.Group | Measure-Object WorkingSet64 -Sum).Sum / 1GB), 2)
    cpuPct = [math]::Min(100, [math]::Round($cpuSum, 1))
    pids = @($_.Group | Select-Object -ExpandProperty Id)
  }
} | Sort-Object ramGb -Descending | Select-Object -First 12
[pscustomobject]@{
  machine = $model; memTotalGb = $totGb; memUsedGb = $usedGb
  swapUsedGb = [math]::Round($pfVal / 1024, 2); cpuPct = [math]::Round($cpuVal)
  cpuCores = $cores; gpuPct = $gpu; processes = @($groups)
} | ConvertTo-Json -Depth 4 -Compress
"#;
    let out = run_cmd("powershell", &["-NoProfile", "-NonInteractive", "-Command", script])
        .ok_or_else(|| "powershell_telemetry_failed".to_string())?;
    parse_windows_ps_json(&out, std::process::id())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn collect_snapshot() -> Result<SystemSnapshot, String> {
    let ps_raw = run_cmd("ps", &["-axo", "pid=,rss=,%cpu=,comm="]).unwrap_or_default();
    let (processes, cpu_pct) = parse_macos_ps(&ps_raw, 4, std::process::id());
    Ok(SystemSnapshot {
        os: "linux",
        machine: "Linux Workstation".to_string(),
        mem_total_gb: 16.0,
        mem_used_gb: 6.4,
        mem_pct: 40,
        swap_used_gb: 0.0,
        cpu_pct,
        cpu_cores: 4,
        gpu_pct: 0,
        processes,
    })
}

fn live_process_name(pid: u32) -> Option<String> {
    #[cfg(unix)]
    {
        run_cmd("ps", &["-p", &pid.to_string(), "-o", "comm="]).map(|s| s.trim().to_string())
    }
    #[cfg(windows)]
    {
        let script = format!("[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; (Get-Process -Id {pid} -ErrorAction SilentlyContinue).ProcessName");
        run_cmd("powershell", &["-NoProfile", "-NonInteractive", "-Command", &script])
            .map(|s| s.trim().to_string())
    }
}

fn terminate_pid(pid: u32) -> bool {
    #[cfg(unix)]
    {
        extern "C" { fn kill(pid: i32, sig: i32) -> i32; }
        unsafe { kill(pid as i32, 15) == 0 }
    }
    #[cfg(windows)]
    {
        let pid_s = pid.to_string();
        let mut cmd = Command::new("taskkill");
        cmd.args(["/PID", &pid_s]);
        hide_console(&mut cmd);
        if cmd.status().map(|s| s.success()).unwrap_or(false) {
            return true;
        }
        let mut force = Command::new("taskkill");
        force.args(["/PID", &pid_s, "/T", "/F"]);
        hide_console(&mut force);
        force.status().map(|s| s.success()).unwrap_or(false)
    }
}

fn snapshot_to_json(s: &SystemSnapshot) -> Json {
    Json::Obj(vec![
        ("ok".into(), Json::Bool(true)),
        ("os".into(), Json::Str(s.os.to_string())),
        ("machine".into(), Json::Str(s.machine.clone())),
        ("memTotalGb".into(), Json::Num(s.mem_total_gb)),
        ("memUsedGb".into(), Json::Num(s.mem_used_gb)),
        ("memPct".into(), Json::Num(s.mem_pct as f64)),
        ("swapUsedGb".into(), Json::Num(s.swap_used_gb)),
        ("cpuPct".into(), Json::Num(s.cpu_pct as f64)),
        ("cpuCores".into(), Json::Num(s.cpu_cores as f64)),
        ("gpuPct".into(), Json::Num(s.gpu_pct as f64)),
        ("processes".into(), Json::Arr(s.processes.iter().map(proc_to_json).collect())),
    ])
}

fn proc_to_json(p: &ProcEntry) -> Json {
    let mut fields = vec![
        ("id".into(), Json::Str(p.id.clone())),
        ("name".into(), Json::Str(p.name.clone())),
        ("brand".into(), Json::Str(p.brand.clone())),
        ("hint".into(), Json::Str(p.hint.clone())),
        ("ramGb".into(), Json::Num(p.ram_gb)),
        ("cpuPct".into(), Json::Num(p.cpu_pct)),
        ("gpuPct".into(), Json::Num(p.gpu_pct)),
        ("pids".into(), Json::Arr(p.pids.iter().map(|&pid| Json::Num(pid as f64)).collect())),
        ("protected".into(), Json::Bool(p.protected)),
    ];
    if let Some(key) = &p.icon_key { fields.push(("iconKey".into(), Json::Str(key.clone()))); }
    Json::Obj(fields)
}
