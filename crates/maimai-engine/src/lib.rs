pub mod engine;
pub mod geometry;
pub mod scoring;
pub mod simai;

use engine::{EngineSettings, GameEngine};
use geometry::{sensor_pos, SENSOR_COUNT};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct WasmMaiEngine {
    inner: GameEngine,
}

#[wasm_bindgen]
impl WasmMaiEngine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            inner: GameEngine::new(),
        }
    }

    /// Loads a `maidata.txt` string and selects `diff_slot` (2=BASIC, 3=ADV, 4=EXP, 5=MAS, 6=Re:MAS).
    /// Returns JSON-serialized `SimaiSong` metadata.
    pub fn load_maidata(&mut self, maidata_text: &str, diff_slot: u8) -> Result<String, JsValue> {
        let song = self
            .inner
            .load_maidata(maidata_text, diff_slot)
            .map_err(|e| JsValue::from_str(&e))?;
        serde_json::to_string(&song).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    /// Switches difficulty on the already-loaded song.
    pub fn select_difficulty(&mut self, diff_slot: u8) -> Result<String, JsValue> {
        self.inner
            .select_difficulty(diff_slot)
            .map_err(|e| JsValue::from_str(&e))?;
        self.get_chart_info()
    }

    /// Returns JSON metadata + summary stats for the active chart.
    pub fn get_chart_info(&self) -> Result<String, JsValue> {
        #[derive(serde::Serialize)]
        struct ChartInfo<'a> {
            title: &'a str,
            artist: &'a str,
            difficulty_name: &'a str,
            level: &'a str,
            designer: &'a str,
            bpm: f64,
            duration: f64,
            total_notes: usize,
            break_count: u32,
            max_dx_score: u32,
        }
        let info = ChartInfo {
            title: &self.inner.chart.title,
            artist: &self.inner.chart.artist,
            difficulty_name: &self.inner.chart.difficulty_name,
            level: &self.inner.chart.level,
            designer: &self.inner.chart.designer,
            bpm: self.inner.chart.bpm,
            duration: self.inner.chart.duration,
            total_notes: self.inner.chart.notes.len(),
            break_count: self.inner.score.break_count,
            max_dx_score: self.inner.score.max_dx_score,
        };
        serde_json::to_string(&info).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    /// Returns precomputed slide polylines once per chart load/mirror change so per-frame
    /// snapshots never re-serialize static slide geometry.
    pub fn get_slide_paths(&self) -> Result<String, JsValue> {
        let paths = self.inner.export_slide_paths();
        serde_json::to_string(&paths).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    /// Updates engine settings from a JSON string matching `EngineSettings`.
    pub fn update_settings(&mut self, settings_json: &str) -> Result<(), JsValue> {
        let s: EngineSettings =
            serde_json::from_str(settings_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
        self.inner
            .update_settings(s)
            .map_err(|e| JsValue::from_str(&e))
    }

    /// Seeks playback to `time_sec` (resets score for section practice / A-B loop).
    pub fn seek(&mut self, time_sec: f64) {
        self.inner.seek(time_sec);
    }

    /// Steps one frame with legacy `[x, y, ...]` touch coordinates and returns JSON `FrameSnapshot`.
    pub fn step(
        &mut self,
        song_time: f64,
        dt: f64,
        touch_xy: &[f32],
        key_button_mask: u8,
    ) -> Result<String, JsValue> {
        let snap = self.inner.step(song_time, dt, touch_xy, key_button_mask);
        serde_json::to_string(&snap).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    /// Steps one frame with rich coalesced multi-touch sweep segments
    /// `[x0, y0, x1, y1, just_pressed, ...]` (5 floats per segment) for zero-tunneling slides
    /// and clean outer-button vs inner-screen input separation.
    pub fn step_rich(
        &mut self,
        song_time: f64,
        dt: f64,
        touch_segments: &[f32],
        key_button_mask: u8,
    ) -> Result<String, JsValue> {
        let snap = self
            .inner
            .step_rich(song_time, dt, touch_segments, key_button_mask);
        serde_json::to_string(&snap).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    /// Returns static geometry of all 33 touch sensors `[x, y, ...]` for rendering the sensor overlay.
    pub fn get_sensor_layout() -> Result<String, JsValue> {
        #[derive(serde::Serialize)]
        struct SensorMeta {
            index: u8,
            name: &'static str,
            x: f32,
            y: f32,
        }
        let items: Vec<SensorMeta> = (0..SENSOR_COUNT as u8)
            .map(|s| {
                let p = sensor_pos(s);
                SensorMeta {
                    index: s,
                    name: geometry::TouchZone { sensor: s }.name(),
                    x: p.x,
                    y: p.y,
                }
            })
            .collect();
        serde_json::to_string(&items).map_err(|e| JsValue::from_str(&e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::{
        button_angle, button_pos, hit_test_inner_sensors, hit_test_point, mirror_button_h,
        mirror_button_v, sensor_pos, Point2, SlidePath, SlideSegment, SlideShape,
        THUNDER_VERTEX_RADIUS,
    };
    use crate::scoring::{
        judge_slide, judge_tap, judge_touch, FastLate, Judgment, ScoreTracker, FRAME_SEC,
    };
    use crate::simai::{parse_maidata, parse_simai_chart, NoteKind};
    use std::f32::consts::FRAC_PI_2;

    #[test]
    fn test_simai_parser_all_note_types() {
        let maidata = r#"
&title=Test Song
&artist=Test Artist
&wholebpm=120
&first=1.0
&lv_5=13+
&inote_5=
(120){4}
1, 2b, 3x, 4h[4:2],
1/5, A1, B4f, Ch[4:1],
1-5[4:1], 2^4[4:1]*<6[4:1], 1w5[4:2]b,
1V35[4:2], 1p5[4:2], 1pp5[4:2], 1s5[4:2],
1?-5[4:1], 1!-5[4:1],
E
"#;
        let song = parse_maidata(maidata);
        assert_eq!(song.title, "Test Song");
        assert_eq!(song.difficulties.len(), 1);

        let chart = parse_simai_chart(&song, 5, false, false).unwrap();
        assert!(chart.notes.iter().any(|n| n.kind == NoteKind::Tap && n.is_break));
        assert!(chart.notes.iter().any(|n| n.kind == NoteKind::Tap && n.is_ex));
        assert!(chart.notes.iter().any(|n| n.kind == NoteKind::Hold && (n.hold_duration - 1.0).abs() < 1e-4));
        assert!(chart.notes.iter().any(|n| n.kind == NoteKind::Touch && n.has_fireworks));
        assert!(chart.notes.iter().any(|n| n.kind == NoteKind::TouchHold));
        assert!(chart.notes.iter().any(|n| n.kind == NoteKind::Slide && n.is_break));
        assert!(chart.notes.iter().any(|n| n.is_each));
        // Multi-branch `*` slides (`2^4[4:1]*<6[4:1]`) must BOTH be marked `is_each == true`
        let multi_slides: Vec<_> = chart
            .notes
            .iter()
            .filter(|n| n.kind == NoteKind::Slide && n.button == 1)
            .collect();
        assert_eq!(multi_slides.len(), 2);
        assert!(multi_slides.iter().all(|n| n.is_each), "* multi-branch slides must be EACH!");
        // `?` vs `!` distinction
        assert!(chart.notes.iter().any(|n| n.kind == NoteKind::Slide && n.is_slide_instant));
        assert!(chart.notes.iter().any(|n| n.kind == NoteKind::Slide && !n.is_slide_instant));
    }

    #[test]
    fn test_all_13_slide_shapes_geometry_tangents_and_mirrors() {
        let all_shapes = [
            SlideShape::Straight,
            SlideShape::ArcShort,
            SlideShape::ArcLeft,
            SlideShape::ArcRight,
            SlideShape::CenterV,
            SlideShape::GrandV,
            SlideShape::LoopCCW,
            SlideShape::LoopCW,
            SlideShape::GrandLoopCCW,
            SlideShape::GrandLoopCW,
            SlideShape::ThunderS,
            SlideShape::ThunderZ,
            SlideShape::Wifi,
        ];

        for start in 0..8u8 {
            for &shape in &all_shapes {
                let end = match shape {
                    SlideShape::Straight => (start + 4) % 8,
                    SlideShape::ArcShort => (start + 2) % 8,
                    SlideShape::ArcLeft | SlideShape::ArcRight => (start + 3) % 8,
                    SlideShape::CenterV => (start + 5) % 8,
                    SlideShape::GrandV => (start + 4) % 8,
                    SlideShape::LoopCCW | SlideShape::LoopCW => (start + 5) % 8, // tests 1p6 / 1q4 full loop too
                    SlideShape::GrandLoopCCW | SlideShape::GrandLoopCW => (start + 4) % 8, // tests 1pp5 / 1qq5 extra loop
                    SlideShape::ThunderS | SlideShape::ThunderZ => (start + 4) % 8,
                    SlideShape::Wifi => (start + 4) % 8,
                };
                let mid = if shape == SlideShape::GrandV {
                    Some((start + 2) % 8)
                } else {
                    None
                };
                let seg = SlideSegment {
                    shape,
                    start_btn: start,
                    end_btn: end,
                    mid_btn: mid,
                };
                let path = SlidePath::build(&[seg]);
                let p0 = path.points.first().copied().unwrap();
                let p1 = path.points.last().copied().unwrap();
                assert!(
                    p0.dist(button_pos(start)) < 1e-4,
                    "shape {:?} start {} mismatch",
                    shape,
                    start
                );
                assert!(
                    p1.dist(button_pos(end)) < 1e-4,
                    "shape {:?} end {} mismatch",
                    shape,
                    end
                );
                assert!(path.hit_areas.len() >= 3);

                // Verify H-mirror (`x -> -x`) exact trajectory reflection
                let h_seg = seg.mirror_h();
                let h_path = SlidePath::build(&[h_seg]);
                for k in 0..=20 {
                    let u = k as f32 / 20.0;
                    let (orig, _) = path.sample_at(u);
                    let (mir, _) = h_path.sample_at(u);
                    let expected = Point2::new(-orig.x, orig.y);
                    assert!(
                        mir.dist(expected) < 0.02,
                        "H-mirror mismatch for {:?} start={} u={}: got {:?}, expected {:?}",
                        shape,
                        start,
                        u,
                        mir,
                        expected
                    );
                }

                // Verify V-mirror (`y -> -y`) exact trajectory reflection
                let v_seg = seg.mirror_v();
                let v_path = SlidePath::build(&[v_seg]);
                for k in 0..=20 {
                    let u = k as f32 / 20.0;
                    let (orig, _) = path.sample_at(u);
                    let (mir, _) = v_path.sample_at(u);
                    let expected = Point2::new(orig.x, -orig.y);
                    assert!(
                        mir.dist(expected) < 0.02,
                        "V-mirror mismatch for {:?} start={} u={}: got {:?}, expected {:?}",
                        shape,
                        start,
                        u,
                        mir,
                        expected
                    );
                }
            }
        }

        // Verify degenerate 0-deg (`1^1..8^8`) and 180-deg (`1^5..8^4`) `ArcShort` mirror cleanly
        // in both H and V (trajectory AND HitArea sensor masks!)
        for start in 0..8u8 {
            for delta in [0u8, 4u8] {
                let seg = SlideSegment {
                    shape: SlideShape::ArcShort,
                    start_btn: start,
                    end_btn: (start + delta) % 8,
                    mid_btn: None,
                };
                let orig_p = SlidePath::build(&[seg]);
                let h_p = SlidePath::build(&[seg.mirror_h()]);
                let v_p = SlidePath::build(&[seg.mirror_v()]);
                for u in [0.25f32, 0.5, 0.75] {
                    let (pt_o, _) = orig_p.sample_at(u);
                    let (pt_h, _) = h_p.sample_at(u);
                    let (pt_v, _) = v_p.sample_at(u);
                    assert!(
                        pt_h.dist(Point2::new(-pt_o.x, pt_o.y)) < 0.02,
                        "H-mirror mismatch for {}^{} at u={}",
                        start + 1,
                        (start + delta) % 8 + 1,
                        u
                    );
                    assert!(
                        pt_v.dist(Point2::new(pt_o.x, -pt_o.y)) < 0.02,
                        "V-mirror mismatch for {}^{} at u={}",
                        start + 1,
                        (start + delta) % 8 + 1,
                        u
                    );
                }
                assert_eq!(orig_p.hit_areas.len(), h_p.hit_areas.len());
                assert_eq!(orig_p.hit_areas.len(), v_p.hit_areas.len());
                for (a_o, (a_h, a_v)) in orig_p
                    .hit_areas
                    .iter()
                    .zip(h_p.hit_areas.iter().zip(v_p.hit_areas.iter()))
                {
                    let mut exp_h = 0u64;
                    let mut exp_v = 0u64;
                    for s in 0..8u8 {
                        if (a_o.sensor_mask & (1u64 << s)) != 0 {
                            exp_h |= 1u64 << mirror_button_h(s);
                            exp_v |= 1u64 << mirror_button_v(s);
                        }
                    }
                    assert_eq!(a_h.sensor_mask, exp_h);
                    assert_eq!(a_v.sensor_mask, exp_v);
                }
            }
        }
    }

    #[test]
    fn test_p_q_pp_qq_c1_tangent_continuity_all_pairs() {
        // Verify ZERO hairpin reversals or 90-degree kinks on `p`, `q`, `pp`, `qq`
        // for ALL 8 start buttons and ALL 8 end buttons!
        let curve_shapes = [
            SlideShape::LoopCCW,
            SlideShape::LoopCW,
            SlideShape::GrandLoopCCW,
            SlideShape::GrandLoopCW,
        ];
        for &shape in &curve_shapes {
            for start in 0..8u8 {
                for end in 0..8u8 {
                    let path = SlidePath::build(&[SlideSegment {
                        shape,
                        start_btn: start,
                        end_btn: end,
                        mid_btn: None,
                    }]);
                    for i in 1..(path.points.len() - 1) {
                        let a = path.points[i - 1];
                        let b = path.points[i];
                        let c = path.points[i + 1];
                        let dx1 = b.x - a.x;
                        let dy1 = b.y - a.y;
                        let dx2 = c.x - b.x;
                        let dy2 = c.y - b.y;
                        let l1 = dx1.hypot(dy1);
                        let l2 = dx2.hypot(dy2);
                        if l1 < 1e-5 || l2 < 1e-5 {
                            continue;
                        }
                        let dot = (dx1 * dx2 + dy1 * dy2) / (l1 * l2);
                        assert!(
                            dot > 0.90,
                            "Tangent kink detected in {:?} {}->{}: dot={} at pt {}",
                            shape,
                            start + 1,
                            end + 1,
                            dot,
                            i
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn test_thunder_s_z_exact_vertices_and_arc_directions() {
        // Verify exact `s`/`z` vertices at `r = tan(pi/8) = sqrt(2)-1`, angles `a_start ∓ pi/2`
        for start in 0..8u8 {
            let end = (start + 4) % 8;
            let a_s = button_angle(start);
            let s_path = SlidePath::build(&[SlideSegment {
                shape: SlideShape::ThunderS,
                start_btn: start,
                end_btn: end,
                mid_btn: None,
            }]);
            let exp_v1 = Point2::new(
                (a_s - FRAC_PI_2).cos() * THUNDER_VERTEX_RADIUS,
                (a_s - FRAC_PI_2).sin() * THUNDER_VERTEX_RADIUS,
            );
            let exp_v2 = Point2::new(
                (a_s + FRAC_PI_2).cos() * THUNDER_VERTEX_RADIUS,
                (a_s + FRAC_PI_2).sin() * THUNDER_VERTEX_RADIUS,
            );
            assert!(s_path.points[12].dist(exp_v1) < 1e-4);
            assert!(s_path.points[24].dist(exp_v2) < 1e-4);

            // Verify `<` direction: top half (0,1,6,7) -> CCW (angle decreases); bottom (2,3,4,5) -> CW
            let arc_l = SlidePath::build(&[SlideSegment {
                shape: SlideShape::ArcLeft,
                start_btn: start,
                end_btn: (start + 2) % 8,
                mid_btn: None,
            }]);
            let p0 = arc_l.points[0];
            let p1 = arc_l.points[1];
            // 2D cross product p0 x p1: >0 is CW in Canvas2D (+Y down), <0 is CCW
            let cross = p0.x * p1.y - p0.y * p1.x;
            let expect_ccw = matches!(start, 0 | 1 | 6 | 7);
            if expect_ccw {
                assert!(cross < 0.0, "start {} `<` must go CCW", start + 1);
            } else {
                assert!(cross > 0.0, "start {} `<` must go CW", start + 1);
            }
        }
    }

    #[test]
    fn test_official_hit_areas_and_skip_zone_anti_cheese() {
        // 1. Short slide `1-3` (`[A1, A2|B2, A3]`, N=3): CANNOT skip zone 1 straight from A1 to A3!
        let md_short = "&title=Short\n&wholebpm=120\n&first=1.0\n&inote_5=(120){4}1-3[4:2],,,,E";
        let mut eng = GameEngine::new();
        eng.load_maidata(md_short, 5).unwrap();
        let a1 = sensor_pos(0);
        let a2 = sensor_pos(1);
        let a3 = sensor_pos(2);
        // Touch A1 at t=1.5
        eng.step_rich(1.5, 1.0 / 60.0, &[a1.x, a1.y, a1.x, a1.y, 1.0], 0);
        // Teleport directly to A3 at t=2.0 (skipping A2/B2) -> MUST NOT complete!
        let s_cheese = eng.step_rich(2.0, 1.0 / 60.0, &[a3.x, a3.y, a3.x, a3.y, 1.0], 0);
        assert_eq!(
            s_cheese.score.slide.critical + s_cheese.score.slide.great + s_cheese.score.slide.good,
            0,
            "Short 3-zone slide must NOT allow skipping penultimate zone A2/B2!"
        );
        // Now touch A2 then A3 -> completes!
        eng.step_rich(2.2, 1.0 / 60.0, &[a2.x, a2.y, a2.x, a2.y, 0.0], 0);
        let s_ok = eng.step_rich(2.45, 1.0 / 60.0, &[a3.x, a3.y, a3.x, a3.y, 0.0], 0);
        assert_eq!(s_ok.score.slide.critical, 1, "Short slide should complete after touching A2->A3");

        // 2. GrandV `1V75` (`[A1, A8|B8 (no_skip), A7, A6|B6, A5]`): CANNOT skip A8/B8!
        let md_gv = "&title=GV\n&wholebpm=120\n&first=1.0\n&inote_5=(120){4}1V75[4:2],,,,E";
        let mut eng_gv = GameEngine::new();
        eng_gv.load_maidata(md_gv, 5).unwrap();
        let a8 = sensor_pos(7);
        let a7 = sensor_pos(6);
        let a5 = sensor_pos(4);
        eng_gv.step_rich(1.5, 1.0 / 60.0, &[a1.x, a1.y, a1.x, a1.y, 1.0], 0);
        // Try skipping A8/B8 directly to A7 -> A5: blocked!
        eng_gv.step_rich(1.8, 1.0 / 60.0, &[a7.x, a7.y, a7.x, a7.y, 0.0], 0);
        let gv_block = eng_gv.step_rich(2.4, 1.0 / 60.0, &[a5.x, a5.y, a5.x, a5.y, 0.0], 0);
        assert_eq!(gv_block.score.slide.critical + gv_block.score.slide.great, 0, "GrandV must block skipping zone 1!");
        // Touch A8 -> A7 -> A5 (skipping zone 3 A6/B6 is allowed!) -> completes!
        eng_gv.step_rich(2.42, 1.0 / 60.0, &[a8.x, a8.y, a8.x, a8.y, 0.0], 0);
        eng_gv.step_rich(2.44, 1.0 / 60.0, &[a7.x, a7.y, a7.x, a7.y, 0.0], 0);
        let gv_ok = eng_gv.step_rich(2.48, 1.0 / 60.0, &[a5.x, a5.y, a5.x, a5.y, 0.0], 0);
        assert_eq!(gv_ok.score.slide.critical, 1, "GrandV should complete after A8->A7->A5!");

        // 3. Standard skip-zone on `1-5` (`A1 -> B1 -> C -> B5 -> A5`): skipping B1 & B5 (`A1 -> C -> A5`) works!
        let md_str = "&title=Skip\n&wholebpm=120\n&first=1.0\n&inote_5=(120){4}1-5[4:2],,,,E";
        let mut eng_s = GameEngine::new();
        eng_s.load_maidata(md_str, 5).unwrap();
        let c = sensor_pos(16);
        eng_s.step_rich(1.5, 1.0 / 60.0, &[a1.x, a1.y, a1.x, a1.y, 1.0], 0);
        eng_s.step_rich(2.0, 1.0 / 60.0, &[c.x, c.y, c.x, c.y, 0.0], 0);
        let s_done = eng_s.step_rich(2.45, 1.0 / 60.0, &[a5.x, a5.y, a5.x, a5.y, 0.0], 0);
        assert_eq!(s_done.score.slide.critical, 1, "1-5 skip-zone A1->C->A5 should complete as CP!");
    }

    #[test]
    fn test_wifi_3_lane_independent_judgment() {
        let wifi_md = "&title=Wifi3\n&wholebpm=120\n&first=1.0\n&inote_5=(120){4}1w5[4:2],,,,E";
        let mut eng_w = GameEngine::new();
        eng_w.load_maidata(wifi_md, 5).unwrap();
        let paths = eng_w.export_slide_paths();
        assert_eq!(paths.len(), 1);
        assert!(paths[0].is_wifi);

        let a1 = sensor_pos(0);
        let b1 = sensor_pos(8);
        let c = sensor_pos(16);
        let a5 = sensor_pos(4);
        let b8 = sensor_pos(15);
        let b7 = sensor_pos(14);
        let a6 = sensor_pos(5);
        let b2 = sensor_pos(9);
        let b3 = sensor_pos(10);
        let a4 = sensor_pos(3);

        // Tap star head at t=1.0
        eng_w.step_rich(1.0, 1.0 / 60.0, &[a1.x, a1.y, a1.x, a1.y, 1.0], 0);

        // Sweep ONLY the center lane (`A1 -> B1 -> C -> A5`): MUST NOT complete WiFi!
        eng_w.step_rich(1.6, 1.0 / 60.0, &[a1.x, a1.y, b1.x, b1.y, 0.0], 0);
        eng_w.step_rich(1.8, 1.0 / 60.0, &[b1.x, b1.y, c.x, c.y, 0.0], 0);
        let center_only = eng_w.step_rich(2.0, 1.0 / 60.0, &[c.x, c.y, a5.x, a5.y, 0.0], 0);
        assert_eq!(
            center_only.score.slide.critical + center_only.score.slide.great + center_only.score.slide.good,
            0,
            "WiFi must NOT complete when only center lane is swept!"
        );

        // Now sweep left lane (`B8 -> B7 -> A6`) and right lane (`B2 -> B3 -> A4`) simultaneously!
        eng_w.step_rich(
            2.2,
            1.0 / 60.0,
            &[b8.x, b8.y, b7.x, b7.y, 0.0, b2.x, b2.y, b3.x, b3.y, 0.0],
            0,
        );
        let all_done = eng_w.step_rich(
            2.45,
            1.0 / 60.0,
            &[b7.x, b7.y, a6.x, a6.y, 0.0, b3.x, b3.y, a4.x, a4.y, 0.0],
            0,
        );
        assert_eq!(
            all_done.score.slide.critical, 1,
            "WiFi must complete as Critical Perfect once all 3 lanes finish!"
        );
    }

    #[test]
    fn test_official_asymmetric_touch_slide_windows_and_slide_offset() {
        // 1. Official Touch: NO FAST Perfect/Great/Good (`[-150, +150]` CP, `+200` P, `+250` Great, `+300` Good)
        assert_eq!(judge_touch(-0.16), None);
        assert_eq!(judge_touch(-0.145), Some((Judgment::CriticalPerfect, FastLate::Exact)));
        assert_eq!(judge_touch(0.145), Some((Judgment::CriticalPerfect, FastLate::Exact)));
        assert_eq!(judge_touch(0.165), Some((Judgment::PerfectHigh, FastLate::Late)));
        assert_eq!(judge_touch(0.190), Some((Judgment::PerfectLow, FastLate::Late)));
        assert_eq!(judge_touch(0.210), Some((Judgment::GreatHigh, FastLate::Late)));
        assert_eq!(judge_touch(0.245), Some((Judgment::GreatLow, FastLate::Late)));
        assert_eq!(judge_touch(0.285), Some((Judgment::Good, FastLate::Late)));
        assert_eq!(judge_touch(0.310), None);

        // 2. Official Slide: asymmetric + `lastWaitTime` late expansion + early finish never misses
        let last_wait = 0.15;
        assert_eq!(
            judge_slide(-10.0 * FRAME_SEC, last_wait, false, false),
            (Judgment::CriticalPerfect, FastLate::Exact)
        );
        assert_eq!(
            judge_slide(14.0 * FRAME_SEC + last_wait - 0.001, last_wait, false, false),
            (Judgment::CriticalPerfect, FastLate::Exact)
        );
        assert_eq!(
            judge_slide(-20.0 * FRAME_SEC, last_wait, false, false),
            (Judgment::GreatHigh, FastLate::Fast)
        );
        // Very early finish (< -26f) -> Fast Good (NEVER Miss!)
        assert_eq!(
            judge_slide(-40.0 * FRAME_SEC, last_wait, false, false),
            (Judgment::Good, FastLate::Fast)
        );
        assert_eq!(
            judge_slide(38.0 * FRAME_SEC + last_wait, last_wait, false, false),
            (Judgment::Miss, FastLate::Late)
        );
        // Break Slide sub-tiers
        assert_eq!(
            judge_slide(-16.0 * FRAME_SEC, last_wait, true, false),
            (Judgment::GreatHigh, FastLate::Fast)
        );
        assert_eq!(
            judge_slide(-20.0 * FRAME_SEC, last_wait, true, false),
            (Judgment::GreatMid, FastLate::Fast)
        );
        assert_eq!(
            judge_slide(-24.0 * FRAME_SEC, last_wait, true, false),
            (Judgment::GreatLow, FastLate::Fast)
        );

        // 3. `slide_offset_ms` must shift ONLY track `slide_alpha` (`appear_time`), NEVER `slide_star_u`!
        let md = "&title=SlideOff\n&wholebpm=120\n&first=2.0\n&inote_5=(120){4}1-5[4:2],,,,E";
        let mut e0 = GameEngine::new();
        e0.load_maidata(md, 5).unwrap();
        let mut e1 = GameEngine::new();
        e1.settings.slide_offset_ms = 250.0;
        e1.load_maidata(md, 5).unwrap();

        // At t = 0.92 (during fade-in before star arrives): alpha differs, star_u both -1
        let snap0_pre = e0.step_rich(0.92, 1.0 / 60.0, &[], 0);
        let snap1_pre = e1.step_rich(0.92, 1.0 / 60.0, &[], 0);
        let a0 = snap0_pre
            .notes
            .iter()
            .find(|n| n.kind == NoteKind::Slide)
            .map(|n| n.slide_alpha)
            .unwrap_or(0.0);
        let a1 = snap1_pre
            .notes
            .iter()
            .find(|n| n.kind == NoteKind::Slide)
            .map(|n| n.slide_alpha)
            .unwrap_or(0.0);
        assert!(a0 > a1, "positive slide_offset_ms must delay track appearance");

        // At t = 3.0 (halfway through slide travel): `slide_star_u` MUST be 100% identical!
        let snap0_mid = e0.step_rich(3.0, 1.0 / 60.0, &[], 0);
        let snap1_mid = e1.step_rich(3.0, 1.0 / 60.0, &[], 0);
        let u0 = snap0_mid
            .notes
            .iter()
            .find(|n| n.kind == NoteKind::Slide)
            .unwrap()
            .slide_star_u;
        let u1 = snap1_mid
            .notes
            .iter()
            .find(|n| n.kind == NoteKind::Slide)
            .unwrap()
            .slide_star_u;
        assert!(
            (u0 - u1).abs() < 1e-6,
            "slide_offset_ms must NEVER shift moving guide star `slide_star_u`! ({} vs {})",
            u0,
            u1
        );
    }

    #[test]
    fn test_official_dx_scoring_101_percent() {
        let maidata = "&title=ScoreTest\n&wholebpm=120\n&inote_5=(120){4}1,2h[4:1],3-7[4:1],4b,C,E";
        let song = parse_maidata(maidata);
        let chart = parse_simai_chart(&song, 5, false, false).unwrap();
        let mut tracker = ScoreTracker::from_notes(&chart.notes);

        for n in &chart.notes {
            tracker.record(n, Judgment::CriticalPerfect, FastLate::Exact);
        }
        let snap = tracker.snapshot();
        assert!((snap.achievement - 101.0).abs() < 1e-6, "got {}", snap.achievement);
        assert_eq!(snap.rank, "SSS+");
        assert_eq!(snap.clear_lamp, "AP+");
        assert_eq!(snap.dx_stars, 5);
        assert_eq!(snap.dx_score, snap.max_dx_score);
    }

    #[test]
    fn test_break_subtier_bonuses() {
        let maidata = "&title=BreakTest\n&wholebpm=120\n&inote_5=(120){4}1b,2b,E";
        let song = parse_maidata(maidata);
        let chart = parse_simai_chart(&song, 5, false, false).unwrap();
        assert_eq!(chart.notes.len(), 2);

        let mut tracker = ScoreTracker::from_notes(&chart.notes);
        tracker.record(&chart.notes[0], Judgment::CriticalPerfect, FastLate::Exact);
        tracker.record(&chart.notes[1], Judgment::GreatHigh, FastLate::Fast);
        let snap = tracker.snapshot();
        assert!((snap.base_pct - 90.0).abs() < 1e-6);
        assert!((snap.break_bonus_pct - 0.7).abs() < 1e-6);
        assert!((snap.achievement - 90.7).abs() < 1e-6);
        assert_eq!(snap.classic_score, 2600 + 2000);
        assert_eq!(snap.fast_count, 1);
    }

    #[test]
    fn test_ex_note_always_critical_inside_good_window() {
        let (j, _) = judge_tap(0.13, true).unwrap();
        assert_eq!(j, Judgment::CriticalPerfect);
        let (j_norm, fl) = judge_tap(0.13, false).unwrap();
        assert_eq!(j_norm, Judgment::Good);
        assert_eq!(fl, FastLate::Late);
    }

    #[test]
    fn test_touch_hit_and_exact_sdgb_sensor_polygons() {
        // Center touch hits C (bit 16) ONLY
        let mask_c = hit_test_inner_sensors(0.0, 0.0, 0.045);
        assert_eq!(mask_c, 1u64 << 16);

        // Exact A1 center hits A1 (bit 0) ONLY
        let a1 = sensor_pos(0);
        let mask_a1 = hit_test_inner_sensors(a1.x, a1.y, 0.045);
        assert_eq!(mask_a1, 1u64 << 0);

        // Exact B1 center hits B1 (bit 8) ONLY
        let b1 = sensor_pos(8);
        let mask_b1 = hit_test_inner_sensors(b1.x, b1.y, 0.045);
        assert_eq!(mask_b1, 1u64 << 8);

        // Button 1 position on ring hits button 1 (bit 33) and A1 (bit 0)
        let p1 = button_pos(0);
        let mask_1 = hit_test_point(p1.x * 0.95, p1.y * 0.95, 0.045);
        assert_ne!(mask_1 & (1u64 << 33), 0);
        assert_ne!(mask_1 & (1u64 << 0), 0);

        // Slide path builds official HitAreas cleanly
        let path = SlidePath::build(&[SlideSegment {
            shape: SlideShape::LoopCW,
            start_btn: 0,
            end_btn: 4,
            mid_btn: None,
        }]);
        assert_eq!(path.hit_areas.len(), 5);
        assert!(path.total_length > 1.0);
        let _ = (mirror_button_h(0), mirror_button_v(0));
    }

    #[test]
    fn test_hold_mid_catch_and_tail_grace() {
        // 2-second hold on button 1 starting at t=1.0s (ends at t=3.0s)
        let maidata = "&title=HoldCatch\n&wholebpm=120\n&first=1.0\n&inote_5=(120){4}1h[4:4],,,,E";
        let mut eng = GameEngine::new();
        eng.load_maidata(maidata, 5).unwrap();

        // Miss the head (press at t=1.45s), hold until t=2.82s (releasing 180ms early inside 200ms tail grace!)
        let dt = 1.0 / 60.0;
        let mut t = 0.0;
        let mut last = None;
        while t <= 3.3 {
            let key_mask = if t >= 1.45 && t <= 2.82 { 1u8 << 0 } else { 0 };
            last = Some(eng.step(t, dt, &[], key_mask));
            t += dt;
        }
        let snap = last.unwrap();
        assert_eq!(snap.score.hold.miss, 0, "mid-caught hold should not Miss!");
        assert_eq!(snap.score.combo, 1, "mid-caught hold should keep combo!");
        assert_eq!(snap.score.hold.great + snap.score.hold.good, 1);

        // Untouched hold must properly Miss at hold_end
        eng.seek(0.0);
        let mut t2 = 0.0;
        let mut last2 = None;
        while t2 <= 3.3 {
            last2 = Some(eng.step(t2, dt, &[], 0));
            t2 += dt;
        }
        assert_eq!(last2.unwrap().score.hold.miss, 1);
    }

    #[test]
    fn test_outer_inner_and_keyboard_isolation() {
        // 1. Pressing physical outer button 1 (r = 1.25) triggers button 1 ONLY, NOT inner Touch A1!
        let maidata = "&title=Sep\n&wholebpm=120\n&first=1.0\n&inote_5=(120){4}A1,2,E";
        let mut eng = GameEngine::new();
        eng.load_maidata(maidata, 5).unwrap();
        let p1 = button_pos(0);
        let segs_outer = [p1.x * 1.25, p1.y * 1.25, p1.x * 1.25, p1.y * 1.25, 1.0];
        let snap1 = eng.step_rich(1.0, 1.0 / 60.0, &segs_outer, 0);
        assert_eq!(snap1.score.touch.critical, 0, "outer bezel button must NOT trigger inner A1 Touch!");
        assert_ne!(snap1.active_button_mask & 1, 0, "outer bezel button 1 should be active");
        assert_eq!(snap1.active_sensor_mask_lo, 0, "outer bezel must NOT light any ITO sensor!");

        // 2. Pressing keyboard button 1 (`key_button_mask = 1`) must ALSO NOT trigger inner A1 Touch!
        let snap_kb = eng.step_rich(1.02, 1.0 / 60.0, &[], 1u8 << 0);
        assert_eq!(snap_kb.score.touch.critical, 0, "keyboard button must NOT bleed into A1 Touch!");
        assert_eq!(snap_kb.active_sensor_mask_lo, 0, "keyboard must NOT set ITO sensor_mask!");
        assert_ne!(snap_kb.active_button_mask & 1, 0);

        // 3. Dragging across inner A2 (just_pressed = 0) at t=1.5s must NOT accidentally eat Tap on button 2!
        let p2 = button_pos(1);
        let segs_drag = [p1.x * 0.85, p1.y * 0.85, p2.x * 0.85, p2.y * 0.85, 0.0];
        let snap2 = eng.step_rich(1.5, 1.0 / 60.0, &segs_drag, 0);
        assert_eq!(snap2.score.tap.critical + snap2.score.tap.perfect, 0, "inner drag must NOT eat Tap!");
    }

    #[test]
    fn test_touch_official_speed_single_consume_and_slide_star_handoff() {
        // 1. Official Touch approach duration at speed 7.0 is ~0.500s (not 4.8/7 = 0.686s)
        let s = crate::engine::EngineSettings::default();
        let touch_sec = s.touch_approach_sec();
        assert!(
            (touch_sec - 0.500).abs() < 0.015,
            "expected ~0.500s at touch_speed=7.0, got {}",
            touch_sec
        );

        // 2. Single rising tap on C must NOT double-eat consecutive Touch notes on C,
        //    and holding a finger down on C must NOT auto-trigger the second Touch note!
        let md_touch = "&title=TouchJack\n&wholebpm=120\n&first=1.0\n&inote_5=(120){16}C,C,,,E";
        let mut eng = GameEngine::new();
        eng.load_maidata(md_touch, 5).unwrap();
        // Tap C at t = 1.00 (hits 1st C at 1.00; 2nd C is at 1.125 which is inside -150ms window!)
        let tap_c = [0.0f32, 0.0, 0.0, 0.0, 1.0];
        let s1 = eng.step_rich(1.00, 1.0 / 60.0, &tap_c, 0);
        assert_eq!(s1.score.touch.critical, 1, "single tap must hit ONLY 1st C Touch!");
        // Keep finger held at t = 1.13 (delta > 0 for 2nd C): must NOT auto-trigger!
        let hold_c = [0.0f32, 0.0, 0.0, 0.0, 0.0];
        let s2 = eng.step_rich(1.13, 1.0 / 60.0, &hold_c, 0);
        assert_eq!(s2.score.touch.critical, 1, "resting finger must NOT auto-eat 2nd C Touch!");
        // Release & tap again at t = 1.16 -> hits 2nd C cleanly!
        let _ = eng.step_rich(1.145, 1.0 / 60.0, &[], 0);
        let s3 = eng.step_rich(1.16, 1.0 / 60.0, &tap_c, 0);
        assert_eq!(s3.score.touch.critical, 2, "fresh tap must hit 2nd C Touch!");

        // 3. Star Tap spin speed scales with following slide duration, and Slide guide star
        //    grows during [note.time, slide_start] & points along track tangent (and hides for `?`)
        let md_star = "&title=StarTest\n&wholebpm=120\n&first=2.0\n&inote_5=(120){4}1-5[4:1],,1?-5[4:1],,E";
        let mut es = GameEngine::new();
        es.load_maidata(md_star, 5).unwrap();
        // At t = 2.25 (halfway through 0.5s 1-beat delay of headed `1-5`): guide star grows (`hold_ratio ≈ 0.5`)
        let snap_wait = es.step_rich(2.25, 1.0 / 60.0, &[], 0);
        let sl_headed = snap_wait
            .notes
            .iter()
            .find(|n| n.kind == NoteKind::Slide && (n.time - 2.0).abs() < 1e-3)
            .unwrap();
        assert_eq!(sl_headed.slide_star_u, 0.0);
        assert!((sl_headed.hold_ratio - 0.5).abs() < 0.05);

        // At t = 3.25 (halfway through 0.5s delay of no-head `1?-5` at t=3.0): waiting star MUST be hidden (`-1.0`)
        let snap_nohead = es.step_rich(3.25, 1.0 / 60.0, &[], 0);
        let sl_nohead = snap_nohead
            .notes
            .iter()
            .find(|n| n.kind == NoteKind::Slide && (n.time - 3.0).abs() < 1e-3)
            .unwrap();
        assert_eq!(sl_nohead.slide_star_u, -1.0, "no-head `?` slide must not show waiting star");
    }

    #[test]
    fn test_autoplay_reaches_101() {
        let maidata = "&title=Auto\n&wholebpm=120\n&inote_5=(120){4}1,2h[4:1],1-5[4:1],1w5[4:2],3b,C,E";
        let mut eng = GameEngine::new();
        eng.load_maidata(maidata, 5).unwrap();
        eng.settings.auto_play = true;
        let mut t = 0.0;
        let mut last = None;
        while t <= 8.0 {
            last = Some(eng.step(t, 1.0 / 60.0, &[], 0));
            t += 1.0 / 60.0;
        }
        let snap = last.unwrap();
        assert!((snap.score.achievement - 101.0).abs() < 1e-5, "got {}", snap.score.achievement);
        assert_eq!(snap.score.clear_lamp, "AP+");
    }
}
