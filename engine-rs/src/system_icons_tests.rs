use super::*;

#[test]
fn validates_icon_keys_strictly() {
    assert!(is_valid_icon_key("brave-browser_1"));
    assert!(is_valid_icon_key("a"));
    assert!(!is_valid_icon_key(""));
    assert!(!is_valid_icon_key("../secret"));
    assert!(!is_valid_icon_key("a/b"));
    assert!(!is_valid_icon_key("Brave"));
    assert!(!is_valid_icon_key("bad%2fkey"));
    assert!(!is_valid_icon_key(&"a".repeat(65)));
}

#[test]
fn extracts_first_macos_app_bundle_segment() {
    assert_eq!(
        extract_macos_app_bundle(
            "/Applications/Brave Browser.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper"
        ),
        Some(PathBuf::from("/Applications/Brave Browser.app"))
    );
    assert_eq!(
        extract_macos_app_bundle("/Applications/Antigravity.app/Contents/MacOS/Antigravity"),
        Some(PathBuf::from("/Applications/Antigravity.app"))
    );
    assert_eq!(extract_macos_app_bundle("/usr/bin/python3"), None);
    assert_eq!(extract_macos_app_bundle("/Applications/my.appstore/bin"), None);
}

#[test]
fn parses_query_key_safely() {
    assert_eq!(parse_query_key(Some("key=brave-browser")), Some("brave-browser"));
    assert_eq!(parse_query_key(Some("v=2&key=finder_1&z=0")), Some("finder_1"));
    assert_eq!(parse_query_key(Some("xkey=brave")), None);
    assert_eq!(parse_query_key(Some("key=../etc/passwd")), None);
    assert_eq!(parse_query_key(Some("key=")), None);
    assert_eq!(parse_query_key(None), None);
}

#[test]
fn finds_windows_main_exe_ignoring_helpers() {
    let root = std::env::temp_dir().join(format!("forma-winexe-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let sub = root.join("bin").join("nested");
    std::fs::create_dir_all(&sub).unwrap();
    for (name, len) in [
        ("unins000.exe", 5000),
        ("updater.exe", 4000),
        ("crashpad_handler.exe", 4000),
        ("helper.exe", 4000),
        ("setup.exe", 4000),
        ("biglib.exe", 1024),
        ("MyApp.exe", 256),
    ] {
        std::fs::write(root.join(name), vec![0u8; len]).unwrap();
    }
    std::fs::write(sub.join("SubTool.exe"), vec![0u8; 2048]).unwrap();
    assert_eq!(find_windows_app_exe(&root, "myapp"), Some(root.join("MyApp.exe")));
    assert_eq!(find_windows_app_exe(&root, "missing"), Some(sub.join("SubTool.exe")));
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn registers_and_looks_up_icon_target() {
    let tmp = std::env::temp_dir().join(format!("forma-reg-test-{}.bin", std::process::id()));
    std::fs::write(&tmp, b"ok").unwrap();
    assert_eq!(register_icon_target("nonexistent", Path::new("/no/such/forma/path")), None);
    let key = register_icon_target("Test App!", &tmp).expect("valid registration");
    assert_eq!(key, "test-app");
    let saved = store().lock().unwrap().targets.get(&key).cloned();
    assert_eq!(saved, Some(tmp.clone()));
    let _ = std::fs::remove_file(&tmp);
}

#[cfg(target_os = "macos")]
#[test]
fn resolves_and_extracts_real_finder_png_on_macos() {
    let finder = resolve_macos_app_path("", "Finder");
    let Some(bundle) = finder else { return };
    assert!(bundle.is_dir());
    let key = register_icon_target("finder-test", &bundle).expect("finder registered");
    assert!(is_valid_icon_key(&key));
    let png = extract_platform_png(&bundle).expect("finder png extracted");
    assert!(png.starts_with(&PNG_SIGNATURE));
    assert!(png.len() > 64);
}
