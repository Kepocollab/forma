//! Unit tests for cross-OS macOS & Windows telemetry parsers.

use super::*;

#[test]
fn parses_macos_vm_stat_and_swap_and_gpu() {
    let vm = "Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages active: 150000.\nPages wired down: 90000.\nPages occupied by compressor: 50000.\nAnonymous pages: 180000.\nPages purgeable: 10000.\n";
    let bytes = parse_macos_vm_stat(vm).expect("vm_stat bytes");
    assert_eq!(bytes, (180000 - 10000 + 90000 + 50000) * 16384);
    assert_eq!(parse_macos_swap_gb("total = 2048.00M  used = 1536.00M  free = 512.00M"), 1.5);
    assert_eq!(parse_macos_gpu_pct(r#"  "PerformanceStatistics" = {"Device Utilization %"=27,"Tiler Utilization %"=12}"#), 27);
}

#[test]
fn groups_macos_app_helpers_and_protects_os_daemons() {
    let ps = "\
  101 1048576 16.0 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n\
  102 1048576 8.0 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper (Renderer)\n\
  103 524288 12.0 /System/Library/PrivateFrameworks/SkyLight.framework/Resources/WindowServer\n";
    let (procs, total_cpu) = parse_macos_ps(ps, 8, 999);
    assert_eq!(procs.len(), 2);
    assert_eq!(procs[0].name, "Google Chrome");
    assert_eq!(procs[0].brand, "chrome");
    assert_eq!(procs[0].pids, vec![101, 102]);
    assert!(!procs[0].protected);
    assert_eq!(procs[1].name, "WindowServer");
    assert!(procs[1].protected);
    assert_eq!(total_cpu, 5);
}

#[test]
fn parses_windows_powershell_snapshot_and_blocks_protected_apps() {
    let win = r#"{"machine":"ThinkPad X1","memTotalGb":16,"memUsedGb":11.2,"swapUsedGb":1.8,"cpuPct":42,"cpuCores":12,"gpuPct":19,"processes":[{"name":"chrome","ramGb":3.4,"cpuPct":18.5,"pids":[4120,4188]},{"name":"dwm","path":"C:\\Windows\\System32\\dwm.exe","ramGb":0.6,"cpuPct":4.0,"pids":812}]}"#;
    let snap = parse_windows_ps_json(win, 9999).expect("win snap");
    assert_eq!(snap.os, "windows");
    assert_eq!(snap.mem_pct, 70);
    assert_eq!(snap.processes[0].name, "Google Chrome");
    assert!(!snap.processes[0].protected);
    assert!(snap.processes[1].protected);
    assert_eq!(snap.processes[1].pids, vec![812]);
    assert_eq!(snap.processes[1].brand, "windows");

    let single = r#"{"machine":"Surface","memTotalGb":16,"memUsedGb":6,"swapUsedGb":0,"cpuPct":12,"cpuCores":8,"gpuPct":5,"processes":{"name":"msmpeng","ramGb":0.4,"cpuPct":2.1,"pids":512}}"#;
    let snap2 = parse_windows_ps_json(single, 9999).expect("single win proc");
    assert_eq!(snap2.processes.len(), 1);
    assert!(snap2.processes[0].protected);
}

#[test]
fn protects_macos_system_paths_and_security_daemons() {
    assert!(is_protected_name("/Library/Apple/System/Library/CoreServices/XProtect.app/Contents/MacOS/XProtect"));
    assert!(is_protected_name("/System/Library/CoreServices/WindowManager.app/Contents/MacOS/WindowManager"));
    assert!(is_protected_name("/System/Library/Frameworks/CoreServices.framework/Frameworks/Metadata.framework/Versions/A/Support/mdworker_shared"));
    assert!(is_protected_name("com.apple.AppleSunriseWLAN"));
    assert!(is_protected_name("macOS"));
    assert!(!is_protected_name("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"));
}

#[test]
fn folds_apple_xpc_bundle_ids_into_macos_protected_row() {
    let ps = "\
  201 1048576 14.0 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n\
  202 314572 18.0 com.apple.AppleSunriseWidget\n\
  203 209715 9.0 /System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.Networking.xpc/Contents/MacOS/com.apple.WebKit.Networking\n\
  204 104857 4.0 /System/Library/PrivateFrameworks/CoreServices.framework/XPCServices/com.apple.AppleSunriseWLAN.xpc/Contents/MacOS/AppleSunriseWLAN\n\
  205 524288 10.0 /System/Library/PrivateFrameworks/SkyLight.framework/Resources/WindowServer\n";
    let (procs, _cpu) = parse_macos_ps(ps, 8, 999);
    for p in &procs {
        assert!(!p.name.to_ascii_lowercase().starts_with("com.apple."), "raw bundle id leaked: {}", p.name);
        assert!(!p.name.contains("AppleSunrise"), "raw XPC helper leaked: {}", p.name);
    }
    let macos_row = procs.iter().find(|p| p.name == "macOS").expect("folded macOS row");
    assert!(macos_row.protected);
    assert_eq!(macos_row.brand, "macos");
    assert_eq!(macos_row.pids, vec![202, 203, 204]);
    assert!(procs.iter().any(|p| p.name == "Google Chrome" && !p.protected));
    assert!(procs.iter().any(|p| p.name == "WindowServer" && p.protected));
}

#[test]
fn folds_spotlight_daemons_and_strips_windows_utf8_bom() {
    let ps = "\
  301 262144 6.0 /System/Library/Frameworks/CoreServices.framework/Frameworks/Metadata.framework/Versions/A/Support/mdworker_shared\n\
  302 131072 2.0 /System/Library/Frameworks/CoreServices.framework/Frameworks/Metadata.framework/Support/mds_stores\n";
    let (procs, _) = parse_macos_ps(ps, 8, 999);
    assert_eq!(procs.len(), 1);
    assert_eq!(procs[0].name, "Spotlight");
    assert!(procs[0].protected);
    assert_eq!(procs[0].brand, "macos");
    assert_eq!(procs[0].pids, vec![301, 302]);

    let bom_win = "\u{feff}{\"machine\":\"Édition Pro\",\"memTotalGb\":16,\"memUsedGb\":9.5,\"swapUsedGb\":0,\"cpuPct\":18,\"cpuCores\":8,\"gpuPct\":7,\"processes\":[{\"name\":\"chrome\",\"ramGb\":2.1,\"cpuPct\":5.0,\"pids\":[500]}]}";
    let snap = parse_windows_ps_json(bom_win, 9999).expect("bom windows json");
    assert_eq!(snap.machine, "Édition Pro");
    assert_eq!(snap.processes[0].name, "Google Chrome");
}

#[test]
fn wires_icon_key_for_existing_bundles_and_exes_not_cli() {
    let base = std::env::temp_dir().join(format!("forma-icon-wire-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let mac_bin = base.join("DemoApp.app").join("Contents").join("MacOS");
    std::fs::create_dir_all(&mac_bin).expect("create .app");
    let ps = format!(
        "  401 1048576 8.0 {}/DemoApp\n  402 1048576 4.0 /usr/local/bin/node\n",
        mac_bin.to_string_lossy()
    );
    let (procs, _) = parse_macos_ps(&ps, 8, 999);
    let demo = procs.iter().find(|p| p.name == "DemoApp").expect("demo app");
    let node = procs.iter().find(|p| p.brand == "node").expect("node cli");
    assert_eq!(demo.icon_key.as_deref(), Some("demoapp"));
    assert_eq!(node.icon_key, None);

    let exe_path = base.join("DemoWin.exe");
    std::fs::write(&exe_path, b"MZ").expect("create .exe");
    let exe_json = Json::Str(exe_path.to_string_lossy().into_owned()).to_json_string();
    let missing_json = Json::Str(base.join("Missing.exe").to_string_lossy().into_owned()).to_json_string();
    let win = format!(
        r#"{{"machine":"PC","memTotalGb":16,"memUsedGb":8,"swapUsedGb":0,"cpuPct":10,"cpuCores":8,"gpuPct":0,"processes":[{{"name":"DemoWin","path":{exe_json},"ramGb":1.2,"cpuPct":2.0,"pids":[601]}},{{"name":"MissingApp","path":{missing_json},"ramGb":0.8,"cpuPct":1.0,"pids":[602]}}]}}"#
    );
    let snap = parse_windows_ps_json(&win, 9999).expect("win icon snap");
    assert_eq!(snap.processes[0].icon_key.as_deref(), Some("demowin"));
    assert_eq!(snap.processes[1].icon_key, None);
    let _ = std::fs::remove_dir_all(&base);
}
