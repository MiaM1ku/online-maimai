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
    use crate::geometry::{hit_test_point, SlidePath, SlideSegment, SlideShape};
    use crate::scoring::{judge_tap, FastLate, Judgment, ScoreTracker};
    use crate::simai::{parse_maidata, parse_simai_chart, NoteKind};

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
1-5[4:1], 2^4[4:1]*2<6[4:1], 1w5[4:2]b,
1V35[4:2], 1p5[4:2], 1pp5[4:2], 1s5[4:2],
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

        // One Critical Perfect (2500 + 100% bonus) + One High Great (2000 + 40% bonus)
        let mut tracker = ScoreTracker::from_notes(&chart.notes);
        tracker.record(&chart.notes[0], Judgment::CriticalPerfect, FastLate::Exact);
        tracker.record(&chart.notes[1], Judgment::GreatHigh, FastLate::Fast);
        let snap = tracker.snapshot();
        // Base: (2500 + 2000) / 5000 * 100 = 90.0%
        // Bonus: (100 + 40) / 200 * 1 = 0.7%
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
    fn test_touch_hit_and_slide_path() {
        // Center touch hits C (bit 16)
        let mask_c = hit_test_point(0.0, 0.0, 0.08);
        assert_ne!(mask_c & (1u64 << 16), 0);

        // Button 1 position hits button 1 (bit 33) and A1 (bit 0)
        let p1 = geometry::button_pos(0);
        let mask_1 = hit_test_point(p1.x * 0.95, p1.y * 0.95, 0.08);
        assert_ne!(mask_1 & (1u64 << 33), 0);
        assert_ne!(mask_1 & (1u64 << 0), 0);

        // Slide path builds checkpoints cleanly
        let path = SlidePath::build(&[SlideSegment {
            shape: SlideShape::LoopCW,
            start_btn: 0,
            end_btn: 4,
            mid_btn: None,
        }]);
        assert!(path.checkpoints.len() >= 4);
        assert!(path.total_length > 1.0);
    }

    #[test]
    fn test_hold_mid_catch_saves_combo() {
        // 2-second hold on button 1 starting at t=1.0s (ends at t=3.0s)
        let maidata = "&title=HoldCatch\n&wholebpm=120\n&first=1.0\n&inote_5=(120){4}1h[4:4],,,,E";
        let mut eng = GameEngine::new();
        eng.load_maidata(maidata, 5).unwrap();

        // Miss the head (don't press until t=1.45s, well past +150ms GOOD window!),
        // then hold button 1 from t=1.45s to t=3.0s -> should save combo (GREAT/GOOD, NOT Miss!)
        let dt = 1.0 / 60.0;
        let mut t = 0.0;
        let mut last = None;
        while t <= 3.3 {
            let key_mask = if t >= 1.45 && t <= 3.05 { 1u8 << 0 } else { 0 };
            last = Some(eng.step(t, dt, &[], key_mask));
            t += dt;
        }
        let snap = last.unwrap();
        assert_eq!(snap.score.hold.miss, 0, "mid-caught hold should not Miss!");
        assert_eq!(snap.score.combo, 1, "mid-caught hold should keep combo!");
        assert!(snap.score.hold.great + snap.score.hold.good == 1);

        // Now verify an untouched hold still properly Misses at hold_end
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
    fn test_outer_inner_separation_and_slide_skip_zone() {
        // 1. Pressing physical outer button 1 (r = 1.25) triggers button 1 ONLY, NOT inner Touch A1!
        let maidata = "&title=Sep\n&wholebpm=120\n&first=1.0\n&inote_5=(120){4}A1,2,E";
        let mut eng = GameEngine::new();
        eng.load_maidata(maidata, 5).unwrap();
        let p1 = geometry::button_pos(0);
        // Tap outer button 1 at t=1.0s (r = 1.25)
        let segs_outer = [p1.x * 1.25, p1.y * 1.25, p1.x * 1.25, p1.y * 1.25, 1.0];
        let snap1 = eng.step_rich(1.0, 1.0 / 60.0, &segs_outer, 0);
        assert_eq!(snap1.score.touch.critical, 0, "outer bezel button must NOT trigger inner A1 Touch!");
        assert_ne!(snap1.active_button_mask & 1, 0, "outer bezel button 1 should be active");

        // 2. Dragging across inner A2 (just_pressed = 0) at t=1.5s must NOT accidentally eat Tap on button 2!
        let p2 = geometry::button_pos(1);
        let segs_drag = [p1.x * 0.85, p1.y * 0.85, p2.x * 0.85, p2.y * 0.85, 0.0];
        let snap2 = eng.step_rich(1.5, 1.0 / 60.0, &segs_drag, 0);
        assert_eq!(snap2.score.tap.critical + snap2.score.tap.perfect, 0, "inner drag must NOT eat Tap!");

        // 3. Fast swept WiFi slide (`1w5[4:2]`) completes with skip-zone + expanded hit area!
        let wifi_md = "&title=Wifi\n&wholebpm=120\n&first=1.0\n&inote_5=(120){4}1w5[4:2],,,,E";
        let mut eng_w = GameEngine::new();
        eng_w.load_maidata(wifi_md, 5).unwrap();
        let paths = eng_w.export_slide_paths();
        assert_eq!(paths.len(), 1);
        assert!(paths[0].is_wifi, "WiFi slide must be flagged is_wifi=true");

        let p_start = geometry::button_pos(0);
        let p_end = geometry::button_pos(4);
        // Tap star head at t=1.0
        eng_w.step_rich(1.0, 1.0 / 60.0, &[p_start.x, p_start.y, p_start.x, p_start.y, 1.0], 0);
        // Sweep across in 2 quick hops (jumping middle checkpoints!) finishing around t=2.5s
        eng_w.step_rich(1.8, 1.0 / 60.0, &[p_start.x * 0.7, p_start.y * 0.7, 0.0, 0.0, 0.0], 0);
        let snap_w = eng_w.step_rich(2.5, 1.0 / 60.0, &[0.0, 0.0, p_end.x * 0.9, p_end.y * 0.9, 0.0], 0);
        assert_eq!(snap_w.score.slide.critical, 1, "WiFi slide should complete as Critical Perfect!");
    }

    #[test]
    fn test_autoplay_reaches_101() {
        let maidata = "&title=Auto\n&wholebpm=120\n&inote_5=(120){4}1,2h[4:1],1-5[4:1],3b,C,E";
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
