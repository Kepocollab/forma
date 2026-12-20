//! Unit tests for cross-OS disk parsing and bounded Windows/cross-OS application folder scanning.

use super::*;
use std::io::Write;

#[test]
fn parses_macos_df_and_windows_disk_json() {
    let df = "Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/disk3s1s1 482797652 380000000 102797652 79% /\n";
    let (t, u, f) = parse_df_kp(df).expect("df parsed");
    assert!(t > 450.0 && u > 350.0 && f > 95.0);
    let (vol, wt, wu, wf) = parse_win_disk_json("\u{feff}{\"volume\":\"Données (C:)\",\"totalGb\":512,\"freeGb\":118.4}").expect("win disk");
    assert_eq!((vol.as_str(), wt, wu, wf), ("Données (C:)", 512.0, 393.6, 118.4));
    assert!(parse_win_disk_json(r#"{"volume":"Local Disk (C:)","totalGb":0,"freeGb":0}"#).is_none());
}

#[test]
fn scans_windows_app_roots_with_brands_and_deadline() {
    let base = std::env::temp_dir().join(format!("forma-win-apps-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&base);
    let pf = base.join("Program Files");
    let local_progs = base.join("Programs");
    let write_bin = |dir: PathBuf, len: usize| {
        fs::create_dir_all(&dir).expect("mkdir");
        let mut f = fs::File::create(dir.join("app.bin")).expect("create");
        f.write_all(&vec![0u8; len]).expect("write");
    };
    write_bin(pf.join("Google").join("Chrome"), 4096);
    write_bin(pf.join("Microsoft").join("Edge"), 3584);
    write_bin(pf.join("Docker"), 3072);
    write_bin(pf.join("Common Files"), 8192);
    write_bin(local_progs.join("Microsoft VS Code"), 2048);
    write_bin(local_progs.join("Figma"), 1024);

    let start = Instant::now();
    let (_total, apps) = scan_app_dirs_bounded(&[pf, local_progs], 220, 1);
    assert!(start.elapsed() < Duration::from_millis(250));
    let names: Vec<&str> = apps.iter().map(|n| n.name.as_str()).collect();
    let brands: Vec<&str> = apps.iter().map(|n| n.brand.as_str()).collect();
    assert_eq!(names, vec!["Google Chrome", "Edge", "Docker", "Microsoft VS Code", "Figma"]);
    assert_eq!(brands, vec!["chrome", "edge", "docker", "vscode", "figma"]);
    assert!(!names.iter().any(|n| n.eq_ignore_ascii_case("Common Files")));
    assert!(apps.iter().all(|n| n.icon_key.is_none()));
    let _ = fs::remove_dir_all(&base);
}

#[test]
fn populates_icon_key_for_windows_app_exe_only() {
    let base = std::env::temp_dir().join(format!("forma-win-icon-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&base);
    let pf = base.join("Program Files");
    fs::create_dir_all(pf.join("AlphaTool")).expect("mkdir alpha");
    fs::write(pf.join("AlphaTool").join("AlphaTool.exe"), vec![0u8; 4096]).expect("exe");
    fs::write(pf.join("AlphaTool").join("uninstall.exe"), vec![0u8; 8192]).expect("uninstall");
    fs::create_dir_all(pf.join("DataOnly")).expect("mkdir data");
    fs::write(pf.join("DataOnly").join("payload.bin"), vec![0u8; 2048]).expect("bin");

    let (_total, apps) = scan_app_dirs_bounded(&[pf], 220, 1);
    let alpha = apps.iter().find(|n| n.name == "AlphaTool").expect("alpha node");
    let data = apps.iter().find(|n| n.name == "DataOnly").expect("data node");
    assert_eq!(alpha.icon_key.as_deref(), Some("app-alphatool"));
    assert_eq!(data.icon_key, None);
    let _ = fs::remove_dir_all(&base);
}
