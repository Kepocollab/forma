use super::*;

fn vp() -> Viewport {
    Viewport { x: 200.0, y: 100.0, w: 2000.0, h: 1200.0, scale: 2.0 }
}

#[test]
fn clip_inside_viewport_and_rounding() {
    // Overlay CSS origin (100, 50), size (1000, 600).
    let got = clip_to_overlay_with_raw([150.26, 80.14, 400.33, 300.78], vp());
    assert_eq!(got, Some([50.3, 30.1, 400.3, 300.8, 50.3, 30.1, 400.3, 300.8]));
    assert_eq!(clip_to_overlay([150.26, 80.14, 400.33, 300.78], vp()), Some([50.3, 30.1, 400.3, 300.8]));
}

#[test]
fn clip_edges_and_menu_bar_preserve_unclipped_raw_rect() {
    let got = clip_to_overlay_with_raw([40.0, 20.0, 1200.0, 800.0], vp());
    // Unclipped relative: (-60, -30, 1200, 800) -> clipped (0, 0, 1000, 600), raw preserved.
    assert_eq!(got, Some([0.0, 0.0, 1000.0, 600.0, -60.0, -30.0, 1200.0, 800.0]));

    // Fullscreen/notch display: overlay starts at y=38pt (76px @2x); window at screen y=0 -> rawY=-38.0.
    let notch_vp = Viewport { x: 0.0, y: 76.0, w: 3024.0, h: 1888.0, scale: 2.0 };
    assert_eq!(
        clip_to_overlay_with_raw([0.0, 0.0, 1512.0, 982.0], notch_vp),
        Some([0.0, 0.0, 1512.0, 944.0, 0.0, -38.0, 1512.0, 982.0])
    );
}

#[test]
fn clip_small_overlap_stays_continuous_and_drops_offscreen() {
    // Overlay CSS origin (100, 50), size (1000, 600) -> bounds [100..1100, 50..650].
    assert_eq!(clip_to_overlay_with_raw([1020.0, 100.0, 300.0, 200.0], vp()), Some([920.0, 50.0, 80.0, 200.0, 920.0, 50.0, 300.0, 200.0]));
    assert_eq!(clip_to_overlay_with_raw([200.0, 600.0, 300.0, 200.0], vp()), Some([100.0, 550.0, 300.0, 50.0, 100.0, 550.0, 300.0, 200.0]));
    assert_eq!(clip_to_overlay_with_raw([-400.0, 100.0, 300.0, 200.0], vp()), None);
    assert_eq!(clip_to_overlay_with_raw([1200.0, 100.0, 300.0, 200.0], vp()), None);
    assert_eq!(clip_to_overlay_with_raw([1070.0, 100.0, 300.0, 200.0], vp()), None);
    assert_eq!(clip_to_overlay_with_raw([200.0, 620.0, 300.0, 200.0], vp()), None);
}

#[test]
fn clip_rejects_invalid_inputs_and_tiny_windows() {
    assert_eq!(clip_to_overlay_with_raw([f64::NAN, 100.0, 300.0, 200.0], vp()), None);
    assert_eq!(clip_to_overlay_with_raw([100.0, f64::INFINITY, 300.0, 200.0], vp()), None);
    assert_eq!(clip_to_overlay_with_raw([100.0, 100.0, 300.0, 200.0], Viewport { scale: 0.0, ..vp() }), None);
    assert_eq!(clip_to_overlay_with_raw([100.0, 100.0, 300.0, 200.0], Viewport { scale: -1.0, ..vp() }), None);
    assert_eq!(clip_to_overlay_with_raw([100.0, 100.0, 300.0, 200.0], Viewport { x: f64::NAN, ..vp() }), None);
    assert_eq!(clip_to_overlay_with_raw([150.0, 100.0, 39.9, 200.0], vp()), None);
    assert_eq!(clip_to_overlay_with_raw([150.0, 100.0, 200.0, 39.9], vp()), None);
}

#[test]
fn rect_changed_respects_epsilon_on_every_edge_and_raw_coord() {
    let base = [10.0, 20.0, 300.0, 200.0, 10.0, -25.0, 320.0, 240.0];
    assert!(!rect_changed(base, [10.0 + (EPS_PX - 1e-6), 20.0, 300.0, 200.0, 10.0, -25.0, 320.0, 240.0]));
    assert!(!rect_changed(base, [10.14, 19.86, 300.0, 200.0, 10.14, -24.86, 320.0, 240.0]));
    for i in 0..8 {
        let mut next = base;
        next[i] += 0.16;
        assert!(rect_changed(base, next), "idx {i} +");
        next[i] = base[i] - 0.16;
        assert!(rect_changed(base, next), "idx {i} -");
    }
}

#[test]
fn push_script_formats_8_coords_and_guards() {
    assert_eq!(
        push_script(42, [10.24, 20.76, 300.0, 200.5, -12.44, -38.0, 320.0, 240.5]),
        Some("window.__formaRealRect && window.__formaRealRect(42,10.2,20.8,300.0,200.5,-12.4,-38.0,320.0,240.5)".to_string())
    );
    let ok = [10.0, 20.0, 300.0, 200.0, 10.0, 20.0, 300.0, 200.0];
    assert_eq!(push_script(0, ok), None);
    assert_eq!(push_script(-5, ok), None);
    assert_eq!(push_script(7, [f64::NAN, 20.0, 300.0, 200.0, 10.0, 20.0, 300.0, 200.0]), None);
    assert_eq!(push_script(7, [10.0, 20.0, 39.0, 200.0, 10.0, 20.0, 300.0, 200.0]), None);
    assert_eq!(push_script(7, [10.0, 20.0, 300.0, 39.0, 10.0, 20.0, 300.0, 200.0]), None);
    assert_eq!(push_script(7, [10.0, 20.0, 300.0, 200.0, 10.0, 20.0, 39.0, 200.0]), None);
    assert_eq!(push_script(7, [10.0, 20.0, 300.0, 200.0, 10.0, 20.0, 300.0, 39.0]), None);
}

#[test]
fn cadence_zero_query_when_unlinked_and_pushes_initial_rect_on_link() {
    let mut tr = RealTracker::default();
    let t0 = Instant::now();
    let mut calls = 0;
    let r = |x: f64| [x, 20.0, 300.0, 200.0, x, 20.0, 300.0, 200.0];
    let res = tr.step_cadence(0, t0, true, false, |_| { calls += 1; Some(r(0.0)) });
    assert_eq!(res, (None, false));
    assert_eq!(calls, 0);

    let first = tr.step_cadence(9, t0, false, false, |_| { calls += 1; Some(r(10.0)) });
    assert_eq!(first, (Some(r(10.0)), false));
    assert_eq!(calls, 1);

    let idle_early = tr.step_cadence(9, t0 + Duration::from_millis(IDLE_MS - 1), false, false, |_| {
        calls += 1;
        Some(r(50.0))
    });
    assert_eq!(idle_early, (None, false));
    assert_eq!(calls, 1);

    let unchanged = tr.step_cadence(9, t0 + Duration::from_millis(IDLE_MS), false, false, |_| {
        calls += 1;
        Some(r(10.0))
    });
    assert_eq!(unchanged, (None, false));
    assert_eq!(calls, 2);
}

#[test]
fn cadence_fast_drag_and_trail_and_reset() {
    let mut tr = RealTracker::default();
    let t0 = Instant::now();
    let r0 = [10.0, 20.0, 300.0, 200.0, 10.0, 20.0, 300.0, 200.0];
    let r1 = [14.0, 20.0, 300.0, 200.0, 14.0, 20.0, 300.0, 200.0];
    let r2 = [20.0, 20.0, 300.0, 200.0, 20.0, -38.0, 300.0, 238.0];

    assert_eq!(tr.step_cadence(7, t0, true, false, |_| Some(r0)), (Some(r0), true));
    // During drag (down && !captured), polls at FAST_MS (12 ms).
    assert_eq!(tr.step_cadence(7, t0 + Duration::from_millis(FAST_MS - 1), true, false, |_| Some(r1)), (None, true));
    let t1 = t0 + Duration::from_millis(FAST_MS);
    assert_eq!(tr.step_cadence(7, t1, true, false, |_| Some(r1)), (Some(r1), true));

    // After mouse up, stays fast for TRAIL_MS (320 ms).
    let mut calls = 0;
    let t_trail = t1 + Duration::from_millis(FAST_MS);
    assert_eq!(tr.step_cadence(7, t_trail, false, false, |_| { calls += 1; Some(r1) }), (None, true));
    assert_eq!(calls, 1);

    // Captured drag (dragging an overlay item, not a real window) does not trigger fast mode.
    let t_after = t1 + Duration::from_millis(TRAIL_MS + 1);
    assert_eq!(tr.step_cadence(7, t_after, true, true, |_| Some(r1)), (None, false));

    // Switching lid or resetting pushes the newly linked window's first 8-coord rect immediately.
    let t_sw = t_after + Duration::from_millis(1);
    assert_eq!(tr.step_cadence(8, t_sw, false, false, |_| Some(r2)), (Some(r2), false));
    tr.reset();
    assert_eq!(tr.step_cadence(8, t_sw + Duration::from_millis(1), false, false, |_| Some(r2)), (Some(r2), false));
}
