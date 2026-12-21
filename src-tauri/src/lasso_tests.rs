//! Unit tests for native Lasso geometry, occlusion-aware primary selection, wide-line blocks,
//! sensitive window privacy, and HitState arming.
use super::*;
use crate::input::HitState;

#[test]
fn validates_clamps_and_computes_overlap() {
    assert!(validate_region(0.0, 0.0, 23.9, 40.0).is_none());
    assert!(validate_region(0.0, 0.0, 40.0, f64::NAN).is_none());
    let vp = Viewport { x: 0.0, y: 0.0, w: 400.0, h: 300.0, scale: 2.0 };
    let r = validate_region(10.0, 20.0, 100.0, 100.0).unwrap();
    assert_eq!(clamp_to_viewport(r, vp), Some(LassoRect { x: 10.0, y: 20.0, w: 100.0, h: 100.0 }));
    assert!(clamp_to_viewport(LassoRect { x: 185.0, y: 0.0, w: 50.0, h: 50.0 }, vp).is_none());
    assert!(!intersects_region([0.0, 20.0, 100.0, 50.0], LassoRect { x: 81.0, y: 20.0, w: 100.0, h: 50.0 })); // 19%
    assert!(intersects_region([0.0, 20.0, 100.0, 50.0], LassoRect { x: 80.0, y: 20.0, w: 100.0, h: 50.0 })); // 20%
    assert!(has_any_overlap([0.0, 0.0, 10.0, 10.0], LassoRect { x: 9.5, y: 9.5, w: 30.0, h: 30.0 }));
    assert_eq!(fit_dimensions(2560, 1280, MAX_IMAGE_DIM), (1280, 640));
    assert_eq!(fit_dimensions(640, 420, MAX_IMAGE_DIM), (640, 420));
}

#[test]
fn detects_sensitive_windows_and_omits_private_images() {
    for (a, t) in [("1Password", "Vault"), ("Keychain Access", "login"), ("Chrome", "Bitwarden Web Vault"), ("Code", ".env — forma"), ("Code", ".env.local"), ("Terminal", "cat server.pem")] {
        assert!(is_sensitive_window(a, t), "{a} / {t}");
    }
    assert!(!is_sensitive_window("Code", ".env.example — forma") && !is_sensitive_window("TextEdit", "notes.txt"));
    let make = |private_hit: bool, app: &str, title: &str, denied: bool, bytes: Option<Vec<u8>>| RawCapture {
        jpeg_bytes: bytes, width: 320, height: 200,
        blocks: vec![LassoBlock { id: "x".into(), text: "Hello".into(), rect: LassoRect { x: 10.0, y: 20.0, w: 80.0, h: 20.0 }, role: "AXStaticText".into() }],
        window: Some(LassoWindowMeta { app: app.into(), title: title.into(), pid: 42, window_id: 7 }),
        private_hit, screen_permission_denied: denied, reason: None,
    };
    let p = finalize_capture(make(true, "TextEdit", "notes.txt", false, Some(vec![0xFF, 0xD8, 0xFF])));
    assert!(p.ok && p.private_hit && p.image_data_url.is_none() && p.blocks.len() == 1);
    assert!(finalize_capture(make(false, "Code", ".env", false, Some(vec![0xFF, 0xD8, 0xFF]))).image_data_url.is_none());
    let d = finalize_capture(make(false, "TextEdit", "notes.txt", true, None));
    assert!(d.ok && !d.private_hit && d.image_data_url.is_none() && d.reason.as_deref() == Some("screen_permission_denied"));
    let ok = finalize_capture(make(false, "TextEdit", "notes.txt", false, Some(vec![0xFF, 0xD8, 0xFF])));
    assert!(ok.ok && !ok.private_hit && ok.image_data_url.as_deref() == Some("data:image/jpeg;base64,/9j/"));
    assert!(finalize_capture(make(false, "TextEdit", "notes.txt", false, Some(vec![1u8; MAX_JPEG_BYTES + 1]))).image_data_url.is_none());
}

#[test]
fn hit_state_resets_lasso_armed_on_pause_and_clear() {
    let hit = HitState::default();
    assert!(!hit.lasso_armed.load(Ordering::Relaxed));
    hit.set_lasso_armed(true);
    assert!(hit.lasso_armed.load(Ordering::Relaxed));
    hit.pause_regions();
    assert!(!hit.lasso_armed.load(Ordering::Relaxed));
    hit.set_lasso_armed(true);
    hit.clear_all_regions();
    assert!(!hit.lasso_armed.load(Ordering::Relaxed));
}

#[test]
fn selects_primary_window_by_largest_visible_non_occluded_overlap() {
    let region = LassoRect { x: 100.0, y: 100.0, w: 200.0, h: 100.0 };
    // Window 0 (frontmost) only grazes 5% corner; Window 1 (behind) fills the remaining 95%.
    let corner_front = [290.0, 100.0, 200.0, 100.0]; // 10x100 = 1000 px² (5%)
    let main_back = [0.0, 0.0, 500.0, 400.0]; // remaining 19000 px² (95%)
    assert_eq!(select_primary_window_idx(&[corner_front, main_back], region), Some(1));

    // Fully occluded background window has 0 visible overlap and must lose to front window.
    let front_full = [50.0, 50.0, 300.0, 250.0];
    let back_hidden = [0.0, 0.0, 800.0, 600.0];
    assert_eq!(visible_overlap_area(back_hidden, &[front_full], region), 0.0);
    assert_eq!(select_primary_window_idx(&[front_full, back_hidden], region), Some(0));

    // Fallback to max visible overlap when all windows are < 15% (e.g. circling mostly wallpaper).
    let small_a = [100.0, 100.0, 20.0, 100.0]; // 10%
    let small_b = [290.0, 100.0, 10.0, 100.0]; // 5%
    assert_eq!(select_primary_window_idx(&[small_b, small_a], region), Some(1));

    // Small foreground dialog mostly enclosed (>= 60% of dialog & >= 15% of region) beats giant background window even with off-region window at idx 0.
    let far_win = [900.0, 50.0, 200.0, 120.0];
    let fg_dialog = [100.0, 100.0, 100.0, 80.0];
    let bg_huge = [0.0, 0.0, 1200.0, 800.0];
    let loop_around_dialog = LassoRect { x: 60.0, y: 80.0, w: 200.0, h: 120.0 };
    assert_eq!(select_primary_window_idx(&[far_win, fg_dialog, bg_huge], loop_around_dialog), Some(1));
}

#[test]
fn intersects_lasso_block_handles_wide_terminal_lines_and_large_text_areas() {
    // Tight 100x28 loop on a 600x20 Terminal log line (16.7% ratio < 20%, but 100% vert & 100px horiz >= 24px).
    let tight_loop = LassoRect { x: 180.0, y: 96.0, w: 100.0, h: 28.0 };
    assert!(!intersects_region([0.0, 100.0, 600.0, 20.0], tight_loop));
    assert!(intersects_lasso_block([0.0, 100.0, 600.0, 20.0], tight_loop));

    // Neighbor wide line grazed by only 25% vertically (5px of 20px) must stay rejected.
    assert!(!intersects_lasso_block([0.0, 81.0, 600.0, 20.0], tight_loop));

    // Neighbor single line grazed by 45.4% vertically (< 50%) MUST stay rejected even when overlap >= 40% of tight lasso height!
    let very_tight = LassoRect { x: 100.0, y: 100.0, w: 60.0, h: 24.0 };
    assert!(!intersects_lasso_block([0.0, 88.0, 600.0, 22.0], very_tight));

    // Tall 19%-overlap non-line block stays rejected.
    assert!(!intersects_lasso_block([0.0, 20.0, 100.0, 50.0], LassoRect { x: 81.0, y: 20.0, w: 100.0, h: 50.0 }));

    // Large AXTextArea (h > 40) enclosing the entire lasso (>= 40% of region area) is accepted.
    assert!(intersects_lasso_block([0.0, 0.0, 800.0, 600.0], tight_loop));
}

#[cfg(target_os = "macos")]
#[test]
fn clip_visible_and_match_rejects_grazed_neighbors_and_preserves_unshrunk_visible_bounds() {
    let view_clip = (0.0, 0.0, 1000.0, 700.0);
    let region = Some(LassoRect { x: 200.0, y: 100.0, w: 200.0, h: 100.0 });
    // Sidebar element (40..205) grazing region by 5px (3% overlap) MUST be rejected, not shrunk to a 5px 100%-inside box!
    assert_eq!(crate::ax_read::clip_visible_and_match((40.0, 100.0, 165.0, 60.0), view_clip, region), None);
    // Wide Terminal line (110..730, h=18) inside view_clip MUST pass and preserve its full visible bounds (620x18).
    let line = crate::ax_read::clip_visible_and_match((110.0, 120.0, 620.0, 18.0), view_clip, region);
    assert_eq!(line, Some((110.0, 120.0, 620.0, 18.0)));
}

#[cfg(target_os = "macos")]
#[test]
fn fallback_text_area_tail_preserves_recent_terminal_lines_not_head_scrollback() {
    let mut log = String::from("Last login: Mon Dec 15 09:00:01 on ttys001\n");
    for i in 1..=120 {
        log.push_str(&format!("info step {i}: compiling module_{i}.ts\n"));
    }
    log.push_str("ERR EADDRINUSE: address already in use 127.0.0.1:4319\n");
    log.push_str("at Server.setupListenHandle (node:net:1898:16)\n");
    let lines = crate::ax_read::fallback_text_area_tail(
        Some(log), (100.0, 200.0, 500.0, 120.0), (50.0, 50.0), 40, 6000,
    ).expect("tail lines");
    assert!(!lines.is_empty() && lines.len() <= 40);
    assert!(lines.iter().all(|b| !b.text.contains("Last login:")));
    assert!(lines.iter().any(|b| b.text.contains("EADDRINUSE")));
    assert_eq!(lines.last().unwrap().text, "at Server.setupListenHandle (node:net:1898:16)");
    // Lines must be distributed vertically across area_vis (y in [150..270]), never stacked on one identical box.
    assert!(lines.windows(2).all(|w| w[1].y > w[0].y));
    assert!(lines.iter().all(|b| b.y >= 150.0 && b.y + b.h <= 270.1));
}

#[cfg(target_os = "macos")]
#[test]
fn skips_macos_system_chrome_buttons_only() {
    for sub in ["AXCloseButton", "AXMinimizeButton", "AXZoomButton", "AXFullScreenButton"] {
        assert!(crate::ax_read::is_system_chrome_button("AXButton", sub), "{sub}");
        assert!(crate::ax_read::is_system_chrome_button(sub, ""), "{sub}");
    }
    assert!(!crate::ax_read::is_system_chrome_button("AXButton", ""));
    assert!(!crate::ax_read::is_system_chrome_button("AXButton", "AXToolbarButton"));
}

#[test]
fn tauri_acl_declares_both_lasso_commands_and_permissions() {
    let build_rs = include_str!("../build.rs");
    let cap_json = include_str!("../capabilities/default.json");
    assert!(build_rs.contains("\"set_lasso_armed\""));
    assert!(build_rs.contains("\"capture_lasso_region\""));
    assert!(cap_json.contains("\"allow-set-lasso-armed\""));
    assert!(cap_json.contains("\"allow-capture-lasso-region\""));
}

#[test]
fn occluded_sensitive_window_never_false_positives_private_hit_and_cancel_flag_works() {
    let region = LassoRect { x: 100.0, y: 100.0, w: 300.0, h: 200.0 };
    // Frontmost Chrome maximizes over region; 1Password behind it is 100% occluded (vis_area == 0).
    let wins = [
        ("Chrome", "Dashboard", [0.0, 0.0, 1440.0, 900.0]),
        ("1Password", "Vault", [50.0, 50.0, 600.0, 500.0]),
    ];
    let rects: Vec<[f64; 4]> = wins.iter().map(|w| w.2).collect();
    let vis: Vec<f64> = (0..rects.len()).map(|i| visible_overlap_area(rects[i], &rects[..i], region)).collect();
    let private_hit = wins.iter().enumerate().any(|(i, (a, t, _))| vis[i] > 0.0 && is_sensitive_window(a, t));
    assert_eq!(vis[1], 0.0);
    assert!(!private_hit);
    assert_eq!(select_primary_window_idx(&rects, region), Some(0));

    // Cancellation Arc<AtomicBool> flips cleanly across threads and UTF-16 surrogate lengths are exact.
    let cancel = Arc::new(AtomicBool::new(false));
    let worker_flag = Arc::clone(&cancel);
    assert!(!worker_flag.load(Ordering::Relaxed));
    cancel.store(true, Ordering::Relaxed);
    assert!(worker_flag.load(Ordering::Relaxed));
    assert_eq!("🚀 deploy".chars().next().unwrap().len_utf16(), 2);
    assert_eq!("abc".chars().next().unwrap().len_utf16(), 1);
}
