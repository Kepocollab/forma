use super::*;

fn vp() -> Viewport {
    Viewport { x: 200.0, y: 100.0, w: 2000.0, h: 1200.0, scale: 2.0 }
}

#[test]
fn clip_inside_viewport_and_rounding() {
    // Overlay CSS origin (100, 50), size (1000, 600).
    let got = clip_to_overlay([150.26, 80.14, 400.33, 300.78], vp());
    assert_eq!(got, Some([50.3, 30.1, 400.3, 300.8]));
}

#[test]
fn clip_edges_to_overlay_bounds() {
    let got = clip_to_overlay([40.0, 20.0, 1200.0, 800.0], vp());
    // Unclipped relative: (-60, -30, 1200, 800) -> clamped to (0, 0, 1000, 600).
    assert_eq!(got, Some([0.0, 0.0, 1000.0, 600.0]));
}

#[test]
fn clip_small_overlap_stays_continuous_and_drops_offscreen() {
    // Overlay CSS origin (100, 50), size (1000, 600) -> bounds [100..1100, 50..650].
    assert_eq!(clip_to_overlay([1020.0, 100.0, 300.0, 200.0], vp()), Some([920.0, 50.0, 80.0, 200.0]));
    assert_eq!(clip_to_overlay([200.0, 600.0, 300.0, 200.0], vp()), Some([100.0, 550.0, 300.0, 50.0]));
    assert_eq!(clip_to_overlay([-400.0, 100.0, 300.0, 200.0], vp()), None);
    assert_eq!(clip_to_overlay([1200.0, 100.0, 300.0, 200.0], vp()), None);
    assert_eq!(clip_to_overlay([1070.0, 100.0, 300.0, 200.0], vp()), None);
    assert_eq!(clip_to_overlay([200.0, 620.0, 300.0, 200.0], vp()), None);
}

#[test]
fn clip_rejects_invalid_inputs_and_tiny_windows() {
    assert_eq!(clip_to_overlay([f64::NAN, 100.0, 300.0, 200.0], vp()), None);
    assert_eq!(clip_to_overlay([100.0, f64::INFINITY, 300.0, 200.0], vp()), None);
    assert_eq!(clip_to_overlay([100.0, 100.0, 300.0, 200.0], Viewport { scale: 0.0, ..vp() }), None);
    assert_eq!(clip_to_overlay([100.0, 100.0, 300.0, 200.0], Viewport { scale: -1.0, ..vp() }), None);
    assert_eq!(clip_to_overlay([100.0, 100.0, 300.0, 200.0], Viewport { x: f64::NAN, ..vp() }), None);
    assert_eq!(clip_to_overlay([150.0, 100.0, 39.9, 200.0], vp()), None);
    assert_eq!(clip_to_overlay([150.0, 100.0, 200.0, 39.9], vp()), None);
}

#[test]
fn rect_changed_respects_epsilon_on_every_edge() {
    let base = [10.0, 20.0, 300.0, 200.0];
    assert!(!rect_changed([0.0, 0.0, 300.0, 200.0], [EPS_PX, 0.0, 300.0, 200.0]));
    assert!(!rect_changed(base, [10.14, 19.86, 300.0, 200.0]));
    for i in 0..4 {
        let mut next = base;
        next[i] += 0.16;
        assert!(rect_changed(base, next));
        next[i] = base[i] - 0.16;
        assert!(rect_changed(base, next));
    }
}

#[test]
fn push_script_formats_and_guards() {
    assert_eq!(
        push_script(42, [10.24, 20.76, 300.0, 200.5]),
        Some("window.__formaRealRect && window.__formaRealRect(42,10.2,20.8,300.0,200.5)".to_string())
    );
    assert_eq!(push_script(0, [10.0, 20.0, 300.0, 200.0]), None);
    assert_eq!(push_script(-5, [10.0, 20.0, 300.0, 200.0]), None);
    assert_eq!(push_script(7, [f64::NAN, 20.0, 300.0, 200.0]), None);
    assert_eq!(push_script(7, [10.0, 20.0, 39.0, 200.0]), None);
    assert_eq!(push_script(7, [10.0, 20.0, 300.0, 39.0]), None);
}

#[test]
fn cadence_zero_query_when_unlinked_and_seeds_silently() {
    let mut tr = RealTracker::default();
    let t0 = Instant::now();
    let mut calls = 0;
    let res = tr.step_cadence(0, t0, true, false, |_| { calls += 1; Some([0.0, 0.0, 200.0, 200.0]) });
    assert_eq!(res, (None, false));
    assert_eq!(calls, 0);

    let first = tr.step_cadence(9, t0, false, false, |_| { calls += 1; Some([10.0, 20.0, 300.0, 200.0]) });
    assert_eq!(first, (None, false));
    assert_eq!(calls, 1);

    let idle_early = tr.step_cadence(9, t0 + Duration::from_millis(IDLE_MS - 1), false, false, |_| {
        calls += 1;
        Some([50.0, 20.0, 300.0, 200.0])
    });
    assert_eq!(idle_early, (None, false));
    assert_eq!(calls, 1);
}

#[test]
fn cadence_fast_drag_and_trail_and_reset() {
    let mut tr = RealTracker::default();
    let t0 = Instant::now();
    let r0 = [10.0, 20.0, 300.0, 200.0];
    let r1 = [14.0, 20.0, 300.0, 200.0];
    let r2 = [20.0, 20.0, 300.0, 200.0];

    assert_eq!(tr.step_cadence(7, t0, true, false, |_| Some(r0)), (None, true));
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

    // Switching lid or resetting seeds silently again on the next poll.
    let t_sw = t_after + Duration::from_millis(1);
    assert_eq!(tr.step_cadence(8, t_sw, false, false, |_| Some(r2)), (None, false));
    tr.reset();
    assert_eq!(tr.step_cadence(8, t_sw + Duration::from_millis(1), false, false, |_| Some(r2)), (None, false));
}
