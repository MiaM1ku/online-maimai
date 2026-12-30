use crate::geometry::{
    button_pos, button_sector_at, hit_test_inner_sensors, Point2, SlideHitArea, SlidePath,
};
use crate::scoring::{
    judge_slide, judge_tap, judge_touch, FastLate, Judgment, ScoreSnapshot, ScoreTracker,
    HOLD_HEAD_GRACE_SEC, HOLD_TAIL_GRACE_SEC, SLIDE_GOOD_WINDOW, TAP_GOOD_WINDOW,
    TOUCH_EARLY_WINDOW, TOUCH_GOOD_WINDOW, TOUCH_HOLD_HEAD_GRACE_SEC, TOUCH_HOLD_TAIL_GRACE_SEC,
};
use crate::simai::{parse_maidata, parse_simai_chart, ChartNote, NoteKind, ParsedChart, SimaiSong};
use serde::{Deserialize, Serialize};
use std::f32::consts::FRAC_PI_2;
use std::f64::consts::TAU as TAU_F64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SoundEvent {
    Answer,
    Tap,
    TapGreat,
    TapGood,
    Break,
    Ex,
    Touch,
    Slide,
    SlideBreak,
    Firework,
    Miss,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineSettings {
    /// Note approach speed (1.0 .. 15.0, arcade default ~6.5)
    pub note_speed: f64,
    /// Touch approach speed (1.0 .. 15.0, arcade default ~7.0)
    pub touch_speed: f64,
    /// Timing A: chart audio/visual offset in ms
    pub offset_a_ms: f64,
    /// Timing B: judgment-only offset in ms
    pub offset_b_ms: f64,
    /// Slide visual display timing offset in ms (-300..+300, official OptionSlidespeedID:
    /// shifts ONLY slide track fade-in `appear_time`, NEVER the moving guide star or judgment!)
    #[serde(default)]
    pub slide_offset_ms: f64,
    /// Capacitive finger pad size multiplier for slide sensor contact (1.0 .. 1.6, default 1.30)
    #[serde(default = "default_slide_hit_scale")]
    pub slide_hit_scale: f32,
    /// Whether physical outer bezel buttons are shown/enabled
    #[serde(default = "default_true")]
    pub show_outer_buttons: bool,
    /// AutoPlay mode (true = watch like MaiViewer, false = interactive play)
    pub auto_play: bool,
    pub h_mirror: bool,
    pub v_mirror: bool,
}

fn default_slide_hit_scale() -> f32 {
    1.30
}

fn default_true() -> bool {
    true
}

impl Default for EngineSettings {
    fn default() -> Self {
        Self {
            note_speed: 6.5,
            touch_speed: 7.0,
            offset_a_ms: 0.0,
            offset_b_ms: 0.0,
            slide_offset_ms: 0.0,
            slide_hit_scale: 1.30,
            show_outer_buttons: true,
            auto_play: false,
            h_mirror: false,
            v_mirror: false,
        }
    }
}

impl EngineSettings {
    /// Official SDGB_160 approach duration in seconds for ring notes (Tap/Hold/Star).
    /// First 25% is in-place spawn growth at r = 0.25 (`120/480`); remaining 75% is linear travel to r = 1.0.
    pub fn ring_approach_sec(&self) -> f64 {
        let s = self.note_speed.clamp(1.0, 15.0);
        if s >= 14.5 {
            0.12
        } else {
            (4.8 / s).clamp(0.12, 4.8)
        }
    }

    /// Official SDGB_160 / MajdataPlay approach duration in seconds for Touch / TouchHold notes:
    /// `3.209385682 * speed^(-0.9549621752)` (~500ms at speed 7.0, 20% fade-in + 80% exponential close).
    pub fn touch_approach_sec(&self) -> f64 {
        let s = self.touch_speed.clamp(1.0, 15.0);
        if s >= 14.5 {
            0.12
        } else {
            (3.209_385_682 * s.powf(-0.954_962_175_2)).clamp(0.12, 3.6)
        }
    }
}

/// Official Sinmai per-lane slide state (`_hitIndex`, `_hitIn`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct SlideLaneProgress {
    hit_index: usize,
    hit_in: bool,
}

impl SlideLaneProgress {
    const fn new() -> Self {
        Self {
            hit_index: 0,
            hit_in: false,
        }
    }

    fn is_complete(self, areas: &[SlideHitArea]) -> bool {
        let n = areas.len();
        n == 0 || (self.hit_index + 1 >= n && self.hit_in)
    }

    fn cleared_u(self, areas: &[SlideHitArea]) -> f32 {
        let n = areas.len();
        if n == 0 {
            return 1.0;
        }
        if self.hit_index >= n {
            return 1.0;
        }
        if self.hit_in {
            if self.hit_index + 1 >= n {
                1.0
            } else {
                areas[self.hit_index].push_u
            }
        } else if self.hit_index == 0 {
            0.0
        } else {
            areas[self.hit_index - 1].release_u
        }
    }
}

/// Advances a single official Sinmai slide lane (`_hitIndex`, `_hitIn`) against a chronological
/// ITO sensor bitmask (`A1..A8`, `B1..B8`, `C`).
/// Implements official SDGB_160 progression + skip-zone + anti-cheese guards:
/// - `N <= 3` short slides: cannot skip penultimate zone (`N - 2`) directly to final zone (`N - 1`).
/// - `GrandV` (`areas[k].no_skip == true`): cannot skip protected zone before vertex.
/// - Last zone completion triggers immediately upon entering `areas[N - 1]`.
fn advance_slide_lane(
    lane: &mut SlideLaneProgress,
    areas: &[SlideHitArea],
    sensor_mask: u64,
) -> bool {
    let n = areas.len();
    if n == 0 {
        return true;
    }

    // Bounded loop prevents infinite iteration while supporting simultaneous multi-sensor contact
    for _ in 0..=n {
        let idx = lane.hit_index;
        if idx >= n {
            return true;
        }
        if lane.hit_in && idx + 1 == n {
            return true;
        }

        let on_curr = (sensor_mask & areas[idx].sensor_mask) != 0;

        if !lane.hit_in {
            if on_curr {
                lane.hit_in = true;
                if idx + 1 == n {
                    return true;
                }
                continue;
            }
            // Official 1-zone skip when not yet inside `areas[idx]`:
            // can jump directly to `areas[idx + 1]` unless `areas[idx]` is protected!
            if idx + 1 < n && (sensor_mask & areas[idx + 1].sensor_mask) != 0 {
                let short_penultimate_block = n <= 3 && idx == n - 2;
                let protected_block = areas[idx].no_skip;
                if !short_penultimate_block && !protected_block {
                    lane.hit_index = idx + 1;
                    lane.hit_in = true;
                    if lane.hit_index + 1 == n {
                        return true;
                    }
                    continue;
                }
            }
            break;
        } else {
            // Currently inside `areas[idx]` (`hit_in == true`)
            // 1. Direct advance into `areas[idx + 1]`
            if idx + 1 < n && (sensor_mask & areas[idx + 1].sensor_mask) != 0 {
                lane.hit_index = idx + 1;
                if lane.hit_index + 1 == n {
                    return true;
                }
                continue;
            }
            // 2. Official 1-zone skip from `areas[idx]` to `areas[idx + 2]` (skipping `areas[idx + 1]`)
            if idx + 2 < n && (sensor_mask & areas[idx + 2].sensor_mask) != 0 {
                let short_penultimate_block = n <= 3 && (idx + 1) == n - 2;
                let protected_block = areas[idx + 1].no_skip;
                if !short_penultimate_block && !protected_block {
                    lane.hit_index = idx + 2;
                    if lane.hit_index + 1 == n {
                        return true;
                    }
                    continue;
                }
            }
            // 3. Releasing `areas[idx]` advances pointer to `idx + 1` with `hit_in = false`
            if !on_curr && idx + 1 < n {
                lane.hit_index = idx + 1;
                lane.hit_in = false;
                continue;
            }
            break;
        }
    }

    lane.is_complete(areas)
}

#[derive(Debug, Clone, PartialEq)]
enum NoteRuntime {
    Pending,
    ActiveHold {
        head_judgment: Judgment,
        head_fl: FastLate,
        release_time: f64,
        is_currently_held: bool,
        ever_held: bool,
        missed_head: bool,
    },
    ActiveSlide {
        /// Standard / chain slide sensor lane progress
        lane: SlideLaneProgress,
        /// Official 3 independent lanes for WiFi (`w`) slides
        wifi_lanes: Option<[SlideLaneProgress; 3]>,
        /// Whether slide swipe SE has already played on first contact
        se_fired: bool,
    },
    Judged {
        judgment: Judgment,
        fl: FastLate,
        judged_at: f64,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JudgeEffect {
    pub x: f32,
    pub y: f32,
    pub label: String,
    pub judgment: Judgment,
    pub fast_late: FastLate,
    pub is_break: bool,
    pub break_score: u32,
    pub button: Option<u8>,
    pub has_fireworks: bool,
    pub age: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RenderNote {
    pub id: u32,
    pub kind: NoteKind,
    pub time: f64,
    pub button: u8,
    pub x: f32,
    pub y: f32,
    /// Progress `0.0` (spawn) .. `1.0` (judgment ring), >1.0 past ring
    pub progress: f32,
    /// For Hold: tail progress `0.0..1.0`
    pub tail_progress: f32,
    /// For Hold/TouchHold: fill ratio `0.0..1.0` while being held
    pub hold_ratio: f32,
    pub is_holding: bool,
    pub is_break: bool,
    pub is_ex: bool,
    pub is_each: bool,
    pub is_star: bool,
    pub has_fireworks: bool,
    /// Star rotation in radians (BPM-driven)
    pub star_angle: f32,
    /// For Slide: star travel progress `0.0..1.0` along path (negative = waiting before slide starts)
    pub slide_star_u: f32,
    /// For Slide: fraction of track already cleared by player `0.0..1.0`
    pub slide_cleared_u: f32,
    /// For Slide: fade-in alpha `0.0..1.0`
    pub slide_alpha: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlidePathExport {
    pub id: u32,
    pub is_wifi: bool,
    pub points: Vec<f32>,
    pub wifi_left: Vec<f32>,
    pub wifi_right: Vec<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FrameSnapshot {
    pub time: f64,
    pub duration: f64,
    pub finished: bool,
    pub active_sensor_mask_lo: u32,
    pub active_sensor_mask_hi: u32,
    pub active_button_mask: u8,
    pub score: ScoreSnapshot,
    pub notes: Vec<RenderNote>,
    pub effects: Vec<JudgeEffect>,
    pub sounds: Vec<SoundEvent>,
}

pub struct GameEngine {
    pub song: Option<SimaiSong>,
    pub diff_slot: u8,
    pub chart: ParsedChart,
    pub settings: EngineSettings,
    states: Vec<NoteRuntime>,
    answer_fired: Vec<bool>,
    pub score: ScoreTracker,
    effects: Vec<JudgeEffect>,
    prev_mask: u64,
    curr_mask: u64,
    last_time: f64,
}

impl GameEngine {
    pub fn new() -> Self {
        let empty = ParsedChart {
            title: String::new(),
            artist: String::new(),
            difficulty_name: String::new(),
            level: String::new(),
            designer: String::new(),
            bpm: 120.0,
            duration: 10.0,
            notes: Vec::new(),
        };
        Self {
            song: None,
            diff_slot: 5,
            score: ScoreTracker::from_notes(&empty.notes),
            chart: empty,
            settings: EngineSettings::default(),
            states: Vec::new(),
            answer_fired: Vec::new(),
            effects: Vec::new(),
            prev_mask: 0,
            curr_mask: 0,
            last_time: 0.0,
        }
    }

    pub fn load_maidata(&mut self, maidata_text: &str, diff_slot: u8) -> Result<SimaiSong, String> {
        let song = parse_maidata(maidata_text);
        let chart = parse_simai_chart(
            &song,
            diff_slot,
            self.settings.h_mirror,
            self.settings.v_mirror,
        )?;
        self.diff_slot = diff_slot;
        self.song = Some(song.clone());
        self.set_chart(chart);
        Ok(song)
    }

    pub fn select_difficulty(&mut self, diff_slot: u8) -> Result<(), String> {
        let song = self
            .song
            .as_ref()
            .ok_or_else(|| "No song loaded".to_string())?;
        let chart = parse_simai_chart(
            song,
            diff_slot,
            self.settings.h_mirror,
            self.settings.v_mirror,
        )?;
        self.diff_slot = diff_slot;
        self.set_chart(chart);
        Ok(())
    }

    pub fn update_settings(&mut self, new_settings: EngineSettings) -> Result<(), String> {
        let mirror_changed = self.settings.h_mirror != new_settings.h_mirror
            || self.settings.v_mirror != new_settings.v_mirror;
        self.settings = new_settings;
        if mirror_changed {
            if let Some(song) = &self.song {
                let chart = parse_simai_chart(
                    song,
                    self.diff_slot,
                    self.settings.h_mirror,
                    self.settings.v_mirror,
                )?;
                let resume_time = self.last_time;
                self.set_chart(chart);
                self.seek(resume_time);
            }
        }
        Ok(())
    }

    pub fn export_slide_paths(&self) -> Vec<SlidePathExport> {
        let mut out = Vec::new();
        for note in &self.chart.notes {
            if note.kind != NoteKind::Slide {
                continue;
            }
            if let Some(path) = &note.slide_path {
                let mut points = Vec::with_capacity(path.points.len() * 2);
                for p in &path.points {
                    points.push(p.x);
                    points.push(p.y);
                }
                let mut wifi_left = Vec::new();
                let mut wifi_right = Vec::new();
                if let Some((l, r)) = &path.wifi_side_lanes {
                    wifi_left.reserve(l.len() * 2);
                    wifi_right.reserve(r.len() * 2);
                    for p in l {
                        wifi_left.push(p.x);
                        wifi_left.push(p.y);
                    }
                    for p in r {
                        wifi_right.push(p.x);
                        wifi_right.push(p.y);
                    }
                }
                let is_wifi = path.wifi_side_lanes.is_some();
                out.push(SlidePathExport {
                    id: note.id,
                    is_wifi,
                    points,
                    wifi_left,
                    wifi_right,
                });
            }
        }
        out
    }

    fn set_chart(&mut self, chart: ParsedChart) {
        let n = chart.notes.len();
        self.score = ScoreTracker::from_notes(&chart.notes);
        self.states = vec![NoteRuntime::Pending; n];
        self.answer_fired = vec![false; n];
        self.effects.clear();
        self.prev_mask = 0;
        self.curr_mask = 0;
        self.last_time = 0.0;
        self.chart = chart;
    }

    /// Resets playback cleanly to `time_sec` (for Restart, Seek bar, or A-B Loop).
    /// Notes strictly before `time_sec - 0.02` are skipped cleanly without penalizing the player
    /// so section practice starts fresh at 0 judged notes!
    pub fn seek(&mut self, time_sec: f64) {
        let t = time_sec.max(0.0);
        let n = self.chart.notes.len();
        self.states = vec![NoteRuntime::Pending; n];
        self.answer_fired = vec![false; n];
        self.effects.clear();
        self.prev_mask = 0;
        self.curr_mask = 0;
        self.last_time = t;

        let mut remaining_notes = Vec::with_capacity(n);
        for (i, note) in self.chart.notes.iter().enumerate() {
            if note.time < t - 0.02 {
                self.states[i] = NoteRuntime::Judged {
                    judgment: Judgment::CriticalPerfect,
                    fl: FastLate::Exact,
                    judged_at: -10.0,
                };
                self.answer_fired[i] = true;
            } else {
                remaining_notes.push(note.clone());
            }
        }
        self.score = ScoreTracker::from_notes(&remaining_notes);
    }

    /// Advances simulation by one frame with legacy `[x, y, ...]` touch coordinates.
    pub fn step(
        &mut self,
        song_time: f64,
        dt: f64,
        touch_xy: &[f32],
        key_button_mask: u8,
    ) -> FrameSnapshot {
        let mut rich = Vec::with_capacity((touch_xy.len() / 2) * 5);
        for chunk in touch_xy.chunks_exact(2) {
            rich.push(chunk[0]);
            rich.push(chunk[1]);
            rich.push(chunk[0]);
            rich.push(chunk[1]);
            rich.push(1.0);
        }
        self.step_rich(song_time, dt, &rich, key_button_mask)
    }

    /// Rich frame stepper with coalesced multi-touch sweep segments:
    /// `touch_segments`: flat `[x0, y0, x1, y1, just_pressed, ...]` (5 floats per active/swept touch segment).
    /// Official Sinmai outer-button vs inner-screen isolation:
    /// - Outer physical bezel buttons (`r >= 1.125`) and keyboard (`1..8` / `E,D,C,X,Z,A,Q,W`):
    ///   trigger ONLY outer Buttons 1..8 (`Tap`/`Hold`/`Star`), NEVER inner ITO sensors (`Touch`/`Slide`)!
    /// - Inner capacitive glass (`r <= 1.12`):
    ///   evaluates exact SDGB_160 34-sensor ITO polygons (`A1..A8`, `B1..B8`, `C`, `D1..D8`, `E1..E8`).
    ///   Fresh taps (`just_pressed`) in the outer ring (`0.55 <= r < outer_min_r`) also trigger
    ///   Buttons 1..8 for screen-tap players, while dragging NEVER fires accidental button taps!
    pub fn step_rich(
        &mut self,
        song_time: f64,
        dt: f64,
        touch_segments: &[f32],
        key_button_mask: u8,
    ) -> FrameSnapshot {
        let dt = dt.clamp(0.0, 0.1);
        let visual_time = song_time + self.settings.offset_a_ms * 0.001;
        let judge_time = visual_time + self.settings.offset_b_ms * 0.001;

        let mut segments: Vec<(Point2, Point2)> = Vec::with_capacity(touch_segments.len() / 5);
        let mut sensor_mask: u64 = 0; // bits 0..33: ITO capacitive touch sensors (inner glass ONLY)
        let mut hold_btn_mask: u8 = 0; // bits 0..8: currently held buttons
        let mut tap_btn_trigger: u8 = 0; // bits 0..8: deliberate button rising triggers this frame
        let mut outer_btn_curr: u8 = 0; // bits 0..8: fingers on outer physical bezel buttons

        let outer_min_r = if self.settings.show_outer_buttons {
            1.125
        } else {
            1.08
        };
        let touch_finger_r = 0.068f32;
        let slide_finger_r = 0.052f32 * self.settings.slide_hit_scale.clamp(0.8, 1.6);

        let mut max_substeps: usize = 1;

        for chunk in touch_segments.chunks_exact(5) {
            let p0 = Point2::new(chunk[0], chunk[1]);
            let p1 = Point2::new(chunk[2], chunk[3]);
            let just_pressed = chunk[4] > 0.5;
            segments.push((p0, p1));

            let seg_len = p0.dist(p1);
            let steps = ((seg_len / 0.055).ceil() as usize).clamp(1, 16);
            if steps > max_substeps {
                max_substeps = steps;
            }

            // 1. Inner-screen capacitive ITO sensors (strictly r <= 1.12, zero outer bezel bleed!)
            for s_idx in 0..=steps {
                let pt = if steps == 0 {
                    p1
                } else {
                    p0.lerp(p1, s_idx as f32 / steps as f32)
                };
                if pt.x.hypot(pt.y) <= 1.12 {
                    sensor_mask |= hit_test_inner_sensors(pt.x, pt.y, touch_finger_r);
                }
            }

            // 2. Outer physical bezel buttons (`r >= outer_min_r`): trigger Button 1..8 ONLY!
            if let Some(btn) = button_sector_at(p1.x, p1.y, outer_min_r, 2.25) {
                outer_btn_curr |= 1u8 << btn;
                hold_btn_mask |= 1u8 << btn;
                if just_pressed {
                    tap_btn_trigger |= 1u8 << btn;
                } else {
                    let prev_btn = button_sector_at(p0.x, p0.y, outer_min_r, 2.25);
                    if prev_btn != Some(btn) {
                        tap_btn_trigger |= 1u8 << btn;
                    }
                }
            } else if let Some(btn) = button_sector_at(p1.x, p1.y, 0.55, outer_min_r) {
                // 3. Inner screen A-ring (0.55..outer_min_r):
                //    Fresh tap triggers Button 1..8; dragging NEVER fires accidental button taps!
                hold_btn_mask |= 1u8 << btn;
                if just_pressed {
                    tap_btn_trigger |= 1u8 << btn;
                }
            }
        }

        // Build chronological sub-step sensor masks for zero-tunneling ordered slide progression
        let mut slide_sweep_masks: Vec<u64> = Vec::with_capacity(max_substeps + 1);
        if segments.is_empty() {
            slide_sweep_masks.push(0);
        } else if max_substeps == 1 {
            let mut m = 0u64;
            for &(p0, p1) in &segments {
                if p0.x.hypot(p0.y) <= 1.12 {
                    m |= hit_test_inner_sensors(p0.x, p0.y, slide_finger_r);
                }
                if p1.x.hypot(p1.y) <= 1.12 {
                    m |= hit_test_inner_sensors(p1.x, p1.y, slide_finger_r);
                }
            }
            slide_sweep_masks.push(m);
        } else {
            for k in 0..=max_substeps {
                let t = k as f32 / max_substeps as f32;
                let mut m = 0u64;
                for &(p0, p1) in &segments {
                    let pt = p0.lerp(p1, t);
                    if pt.x.hypot(pt.y) <= 1.12 {
                        m |= hit_test_inner_sensors(pt.x, pt.y, slide_finger_r);
                    }
                }
                if slide_sweep_masks.last().copied() != Some(m) {
                    slide_sweep_masks.push(m);
                }
            }
        }

        // Merge keyboard buttons (strictly outer buttons ONLY — zero bleed into inner ITO sensors!)
        let prev_btn_mask = ((self.prev_mask >> 33) & 0xFF) as u8;
        let key_rising = key_button_mask & !prev_btn_mask;
        tap_btn_trigger |= key_rising;
        hold_btn_mask |= key_button_mask;

        // Also allow outer-button rising edge if a finger entered outer bezel from outside
        let prev_outer = ((self.prev_mask >> 41) & 0xFF) as u8;
        tap_btn_trigger |= outer_btn_curr & !prev_outer;

        let mask: u64 = (sensor_mask & 0x1_FFFF_FFFF)
            | ((hold_btn_mask as u64) << 33)
            | ((outer_btn_curr as u64) << 41);

        let rising_sensor_mask = (sensor_mask & 0x1_FFFF_FFFF) & !(self.prev_mask & 0x1_FFFF_FFFF);
        let rising_mask: u64 = rising_sensor_mask | ((tap_btn_trigger as u64) << 33);
        self.curr_mask = mask;

        let mut sounds: Vec<SoundEvent> = Vec::new();

        // Age & prune visual effects
        for eff in &mut self.effects {
            eff.age += dt as f32;
        }
        self.effects.retain(|e| e.age < 0.55);

        // Answer sound (metronome clap on exact beat of non-slide notes)
        for (i, note) in self.chart.notes.iter().enumerate() {
            if !self.answer_fired[i] && visual_time >= note.time {
                self.answer_fired[i] = true;
                if note.kind != NoteKind::Slide {
                    sounds.push(SoundEvent::Answer);
                }
            }
        }

        if self.settings.auto_play {
            self.step_autoplay(judge_time, &mut sounds);
        } else {
            self.step_interactive(
                judge_time,
                dt,
                rising_mask,
                mask,
                &slide_sweep_masks,
                &mut sounds,
            );
        }

        self.prev_mask = mask;
        self.last_time = song_time;

        let render_notes = self.build_render_notes(visual_time);

        let finished = self.score.judged_notes >= self.score.total_notes
            && visual_time >= self.chart.duration - 1.5;

        FrameSnapshot {
            time: visual_time,
            duration: self.chart.duration,
            finished,
            active_sensor_mask_lo: (sensor_mask & 0xFFFF_FFFF) as u32,
            active_sensor_mask_hi: ((sensor_mask >> 32) & 0x1) as u32,
            active_button_mask: hold_btn_mask,
            score: self.score.snapshot(),
            notes: render_notes,
            effects: self.effects.clone(),
            sounds,
        }
    }

    fn step_autoplay(&mut self, now: f64, sounds: &mut Vec<SoundEvent>) {
        let len = self.chart.notes.len();
        for i in 0..len {
            let note = self.chart.notes[i].clone();
            match &mut self.states[i] {
                NoteRuntime::Pending => match note.kind {
                    NoteKind::Tap | NoteKind::Touch => {
                        if now >= note.time {
                            self.finalize_note(
                                i,
                                &note,
                                Judgment::CriticalPerfect,
                                FastLate::Exact,
                                now,
                                sounds,
                            );
                        }
                    }
                    NoteKind::Hold | NoteKind::TouchHold => {
                        if now >= note.time {
                            if note.hold_duration <= 0.05 {
                                self.finalize_note(
                                    i,
                                    &note,
                                    Judgment::CriticalPerfect,
                                    FastLate::Exact,
                                    now,
                                    sounds,
                                );
                            } else {
                                emit_hit_sound(&note, Judgment::CriticalPerfect, sounds);
                                self.states[i] = NoteRuntime::ActiveHold {
                                    head_judgment: Judgment::CriticalPerfect,
                                    head_fl: FastLate::Exact,
                                    release_time: 0.0,
                                    is_currently_held: true,
                                    ever_held: true,
                                    missed_head: false,
                                };
                            }
                        }
                    }
                    NoteKind::Slide => {
                        let slide_start = note.time + note.slide_delay;
                        if now >= slide_start {
                            sounds.push(if note.is_break {
                                SoundEvent::SlideBreak
                            } else {
                                SoundEvent::Slide
                            });
                            let is_wifi = note
                                .slide_path
                                .as_ref()
                                .and_then(|p| p.wifi_hit_lanes.as_ref())
                                .is_some();
                            self.states[i] = NoteRuntime::ActiveSlide {
                                lane: SlideLaneProgress::new(),
                                wifi_lanes: if is_wifi {
                                    Some([SlideLaneProgress::new(); 3])
                                } else {
                                    None
                                },
                                se_fired: true,
                            };
                        }
                    }
                },
                NoteRuntime::ActiveHold {
                    is_currently_held, ..
                } => {
                    *is_currently_held = true;
                    if now >= note.time + note.hold_duration {
                        self.finalize_note(
                            i,
                            &note,
                            Judgment::CriticalPerfect,
                            FastLate::Exact,
                            now,
                            sounds,
                        );
                    }
                }
                NoteRuntime::ActiveSlide {
                    lane, wifi_lanes, ..
                } => {
                    let slide_start = note.time + note.slide_delay;
                    let slide_end = slide_start + note.slide_duration;
                    let u = compute_slide_progress(&note, now);
                    if let Some(path) = &note.slide_path {
                        if let (Some(w_lanes), Some(w_areas)) =
                            (wifi_lanes.as_mut(), path.wifi_hit_lanes.as_ref())
                        {
                            for k in 0..3 {
                                let n = w_areas[k].len().max(1);
                                let idx = ((u as f64 * n as f64).floor() as usize).min(n - 1);
                                w_lanes[k] = SlideLaneProgress {
                                    hit_index: idx,
                                    hit_in: true,
                                };
                            }
                        } else {
                            let n = path.hit_areas.len().max(1);
                            let idx = ((u as f64 * n as f64).floor() as usize).min(n - 1);
                            *lane = SlideLaneProgress {
                                hit_index: idx,
                                hit_in: true,
                            };
                        }
                    }
                    if now >= slide_end {
                        self.finalize_note(
                            i,
                            &note,
                            Judgment::CriticalPerfect,
                            FastLate::Exact,
                            now,
                            sounds,
                        );
                    }
                }
                NoteRuntime::Judged { .. } => {}
            }
        }
    }

    fn step_interactive(
        &mut self,
        now: f64,
        dt: f64,
        rising_mask: u64,
        curr_mask: u64,
        slide_sweep_masks: &[u64],
        sounds: &mut Vec<SoundEvent>,
    ) {
        // 1. Handle rising-edge presses for outer buttons 0..8 (Tap / Hold Head)
        for btn in 0..8u8 {
            let btn_rising = (rising_mask & (1u64 << (33 + btn))) != 0;
            if !btn_rising {
                continue;
            }
            let mut best_idx: Option<usize> = None;
            let mut best_time = f64::MAX;
            for (i, note) in self.chart.notes.iter().enumerate() {
                if !matches!(self.states[i], NoteRuntime::Pending) {
                    continue;
                }
                if note.button != btn || !matches!(note.kind, NoteKind::Tap | NoteKind::Hold) {
                    continue;
                }
                let delta = now - note.time;
                if delta.abs() <= TAP_GOOD_WINDOW && note.time < best_time {
                    best_time = note.time;
                    best_idx = Some(i);
                }
            }
            if let Some(idx) = best_idx {
                let note = self.chart.notes[idx].clone();
                let delta = now - note.time;
                if let Some((j, fl)) = judge_tap(delta, note.is_ex) {
                    if note.kind == NoteKind::Hold && note.hold_duration > 0.05 {
                        emit_hit_sound(&note, j, sounds);
                        self.states[idx] = NoteRuntime::ActiveHold {
                            head_judgment: j,
                            head_fl: fl,
                            release_time: 0.0,
                            is_currently_held: true,
                            ever_held: true,
                            missed_head: false,
                        };
                    } else {
                        self.finalize_note(idx, &note, j, fl, now, sounds);
                    }
                }
            }
        }

        // 2. Handle Touch & TouchHold triggers (official asymmetric no-Fast window [-150ms, +300ms]):
        //    Requires a fresh sensor rising edge (`rising_mask`), consuming at most ONE pending
        //    Touch/TouchHold note per sensor per frame (earliest in time first) so jacks are never
        //    double-eaten and resting fingers never accidentally auto-trigger subsequent Touch notes!
        let mut consumed_touch_sensors: u64 = 0;
        for i in 0..self.chart.notes.len() {
            if !matches!(self.states[i], NoteRuntime::Pending) {
                continue;
            }
            let note = &self.chart.notes[i];
            if !matches!(note.kind, NoteKind::Touch | NoteKind::TouchHold) {
                continue;
            }
            let zone = match note.touch_zone {
                Some(z) => z,
                None => continue,
            };
            let delta = now - note.time;
            if delta < -TOUCH_EARLY_WINDOW || delta > TOUCH_GOOD_WINDOW {
                continue;
            }
            let sensor_bit = 1u64 << zone.sensor;
            let triggered = (rising_mask & !consumed_touch_sensors & sensor_bit) != 0;
            if triggered {
                let note_cloned = note.clone();
                if let Some((j, fl)) = judge_touch(delta) {
                    consumed_touch_sensors |= sensor_bit;
                    if note_cloned.kind == NoteKind::TouchHold && note_cloned.hold_duration > 0.05 {
                        emit_hit_sound(&note_cloned, j, sounds);
                        self.states[i] = NoteRuntime::ActiveHold {
                            head_judgment: j,
                            head_fl: fl,
                            release_time: 0.0,
                            is_currently_held: true,
                            ever_held: true,
                            missed_head: false,
                        };
                    } else {
                        self.finalize_note(i, &note_cloned, j, fl, now, sounds);
                    }
                }
            }
        }

        // 3. Activate armed Slides (official -50ms arming window prevents adjacent notes
        //    from prematurely eating slide zones before the star head arrives!),
        //    then advance active Holds/Slides and expire missed notes.
        let len = self.chart.notes.len();
        for i in 0..len {
            if self.chart.notes[i].kind == NoteKind::Slide
                && matches!(self.states[i], NoteRuntime::Pending)
                && now >= self.chart.notes[i].time - 0.05
            {
                let is_wifi = self.chart.notes[i]
                    .slide_path
                    .as_ref()
                    .and_then(|p| p.wifi_hit_lanes.as_ref())
                    .is_some();
                self.states[i] = NoteRuntime::ActiveSlide {
                    lane: SlideLaneProgress::new(),
                    wifi_lanes: if is_wifi {
                        Some([SlideLaneProgress::new(); 3])
                    } else {
                        None
                    },
                    se_fired: false,
                };
            }
        }
        for i in 0..len {
            let note = self.chart.notes[i].clone();
            match &mut self.states[i] {
                NoteRuntime::Pending => match note.kind {
                    NoteKind::Tap => {
                        if now - note.time > TAP_GOOD_WINDOW {
                            self.finalize_note(
                                i,
                                &note,
                                Judgment::Miss,
                                FastLate::Late,
                                now,
                                sounds,
                            );
                        }
                    }
                    NoteKind::Hold => {
                        if now - note.time > TAP_GOOD_WINDOW {
                            if note.hold_duration <= 0.05 {
                                self.finalize_note(
                                    i,
                                    &note,
                                    Judgment::Miss,
                                    FastLate::Late,
                                    now,
                                    sounds,
                                );
                            } else {
                                // Official maimai DX mid-hold catch: missing head enters ActiveHold
                                let pressed_now = (curr_mask & (1u64 << (33 + note.button))) != 0;
                                if pressed_now {
                                    emit_hit_sound(&note, Judgment::Good, sounds);
                                }
                                let missed_body =
                                    ((now - note.time) - HOLD_HEAD_GRACE_SEC).max(0.0);
                                self.states[i] = NoteRuntime::ActiveHold {
                                    head_judgment: Judgment::Good,
                                    head_fl: FastLate::Late,
                                    release_time: missed_body,
                                    is_currently_held: pressed_now,
                                    ever_held: pressed_now,
                                    missed_head: true,
                                };
                            }
                        }
                    }
                    NoteKind::Touch => {
                        if now - note.time > TOUCH_GOOD_WINDOW {
                            self.finalize_note(
                                i,
                                &note,
                                Judgment::Miss,
                                FastLate::Late,
                                now,
                                sounds,
                            );
                        }
                    }
                    NoteKind::TouchHold => {
                        if now - note.time > TOUCH_GOOD_WINDOW {
                            if note.hold_duration <= 0.05 {
                                self.finalize_note(
                                    i,
                                    &note,
                                    Judgment::Miss,
                                    FastLate::Late,
                                    now,
                                    sounds,
                                );
                            } else {
                                let pressed_now = note
                                    .touch_zone
                                    .map(|z| (curr_mask & (1u64 << z.sensor)) != 0)
                                    .unwrap_or(false);
                                if pressed_now {
                                    emit_hit_sound(&note, Judgment::Good, sounds);
                                }
                                let missed_body =
                                    ((now - note.time) - TOUCH_HOLD_HEAD_GRACE_SEC).max(0.0);
                                self.states[i] = NoteRuntime::ActiveHold {
                                    head_judgment: Judgment::Good,
                                    head_fl: FastLate::Late,
                                    release_time: missed_body,
                                    is_currently_held: pressed_now,
                                    ever_held: pressed_now,
                                    missed_head: true,
                                };
                            }
                        }
                    }
                    NoteKind::Slide => {
                        // Armed slides are already promoted above before the main loop.
                    }
                },
                NoteRuntime::ActiveHold {
                    head_judgment,
                    head_fl,
                    release_time,
                    is_currently_held,
                    ever_held,
                    missed_head,
                } => {
                    let is_touch_hold = note.kind == NoteKind::TouchHold;
                    let head_grace = if is_touch_hold {
                        TOUCH_HOLD_HEAD_GRACE_SEC
                    } else {
                        HOLD_HEAD_GRACE_SEC
                    };
                    let tail_grace = if is_touch_hold {
                        TOUCH_HOLD_TAIL_GRACE_SEC
                    } else {
                        HOLD_TAIL_GRACE_SEC
                    };
                    let hold_end = note.time + note.hold_duration;
                    let pressed = match note.kind {
                        NoteKind::Hold => (curr_mask & (1u64 << (33 + note.button))) != 0,
                        NoteKind::TouchHold => note
                            .touch_zone
                            .map(|z| (curr_mask & (1u64 << z.sensor)) != 0)
                            .unwrap_or(false),
                        _ => false,
                    };
                    if pressed && !*ever_held {
                        *ever_held = true;
                        emit_hit_sound(&note, Judgment::Good, sounds);
                    }
                    *is_currently_held = pressed;

                    // Official SDGB_160: releasing only penalizes strictly inside
                    // `[note.time + head_grace, hold_end - tail_grace]`!
                    let in_scored_body =
                        now >= note.time + head_grace && now <= hold_end - tail_grace;
                    if !pressed && in_scored_body {
                        *release_time += dt;
                    }

                    if now >= hold_end {
                        let was_ever_held = *ever_held;
                        let was_missed_head = *missed_head;
                        let hj = *head_judgment;
                        let hfl = *head_fl;
                        let effective_len = (note.hold_duration - head_grace - tail_grace).max(0.0);

                        let final_j = if !was_ever_held {
                            Judgment::Miss
                        } else if effective_len <= 1e-4 {
                            if note.is_ex {
                                Judgment::CriticalPerfect
                            } else if was_missed_head {
                                Judgment::Good
                            } else {
                                hj
                            }
                        } else {
                            let held_ratio = (1.0 - *release_time / effective_len).clamp(0.0, 1.0);
                            if note.is_ex && held_ratio >= 0.33 {
                                Judgment::CriticalPerfect
                            } else if is_touch_hold {
                                if was_missed_head {
                                    if held_ratio >= 0.50 {
                                        Judgment::GreatLow
                                    } else {
                                        Judgment::Good
                                    }
                                } else if held_ratio >= 0.75 {
                                    hj
                                } else if held_ratio >= 0.50 {
                                    if hj.is_perfect_or_better() {
                                        Judgment::GreatHigh
                                    } else {
                                        hj
                                    }
                                } else {
                                    Judgment::Good
                                }
                            } else if was_missed_head {
                                if held_ratio >= 0.33 {
                                    Judgment::GreatLow
                                } else {
                                    Judgment::Good
                                }
                            } else if held_ratio >= 0.67 {
                                hj
                            } else if held_ratio >= 0.33 {
                                if hj.is_perfect_or_better() {
                                    Judgment::GreatHigh
                                } else {
                                    hj
                                }
                            } else {
                                Judgment::Good
                            }
                        };
                        self.finalize_note(i, &note, final_j, hfl, now, sounds);
                    }
                }
                NoteRuntime::ActiveSlide {
                    lane,
                    wifi_lanes,
                    se_fired,
                } => {
                    let slide_start = note.time + note.slide_delay;
                    let slide_end = slide_start + note.slide_duration;

                    if let Some(path) = &note.slide_path {
                        let mut completed = false;
                        let mut any_contact = false;

                        if let (Some(w_lanes), Some(w_areas)) =
                            (wifi_lanes.as_mut(), path.wifi_hit_lanes.as_ref())
                        {
                            // Official SDGB_160 WiFi (`SlideFan`): 3 independent simultaneous lanes!
                            for &sm in slide_sweep_masks {
                                let mut all_done = true;
                                for k in 0..3 {
                                    let done = advance_slide_lane(&mut w_lanes[k], &w_areas[k], sm);
                                    if w_lanes[k].hit_in || w_lanes[k].hit_index > 0 {
                                        any_contact = true;
                                    }
                                    if !done {
                                        all_done = false;
                                    }
                                }
                                if all_done {
                                    completed = true;
                                    break;
                                }
                            }
                        } else {
                            // Standard & chained slides: exact ordered ITO sensor HitAreas
                            for &sm in slide_sweep_masks {
                                let done = advance_slide_lane(lane, &path.hit_areas, sm);
                                if lane.hit_in || lane.hit_index > 0 {
                                    any_contact = true;
                                }
                                if done {
                                    completed = true;
                                    break;
                                }
                            }
                        }

                        if !*se_fired && any_contact {
                            *se_fired = true;
                            sounds.push(if note.is_break {
                                SoundEvent::SlideBreak
                            } else {
                                SoundEvent::Slide
                            });
                        }

                        let last_wait =
                            note.slide_duration * (path.last_zone_fraction as f64);
                        let t0 = slide_end - last_wait;

                        if completed {
                            let delta_from_t0 = now - t0;
                            let (j, fl) =
                                judge_slide(delta_from_t0, last_wait, note.is_break, note.is_ex);
                            self.finalize_note(i, &note, j, fl, now, sounds);
                            continue;
                        }

                        // Official timeout: `now > t0 + 36f + last_wait` (= `slide_end + 36f`)
                        if now > slide_end + SLIDE_GOOD_WINDOW {
                            self.finalize_note(
                                i,
                                &note,
                                Judgment::Miss,
                                FastLate::Late,
                                now,
                                sounds,
                            );
                        }
                    } else if now > slide_end + SLIDE_GOOD_WINDOW {
                        self.finalize_note(
                            i,
                            &note,
                            Judgment::Miss,
                            FastLate::Late,
                            now,
                            sounds,
                        );
                    }
                }
                NoteRuntime::Judged { .. } => {}
            }
        }
    }

    fn finalize_note(
        &mut self,
        idx: usize,
        note: &ChartNote,
        j: Judgment,
        fl: FastLate,
        now: f64,
        sounds: &mut Vec<SoundEvent>,
    ) {
        self.states[idx] = NoteRuntime::Judged {
            judgment: j,
            fl,
            judged_at: now,
        };
        self.score.record(note, j, fl);
        emit_hit_sound(note, j, sounds);

        let pos = match note.kind {
            NoteKind::Tap | NoteKind::Hold => button_pos(note.button),
            NoteKind::Touch | NoteKind::TouchHold => note
                .touch_zone
                .map(|z| z.pos())
                .unwrap_or(Point2::new(0.0, 0.0)),
            NoteKind::Slide => note
                .slide_path
                .as_ref()
                .and_then(|p| p.points.last().copied())
                .unwrap_or_else(|| button_pos(note.button)),
        };

        let button_opt = match note.kind {
            NoteKind::Tap | NoteKind::Hold => Some(note.button),
            NoteKind::Slide => note.slide_segments.last().map(|s| s.end_btn),
            _ => None,
        };

        self.effects.push(JudgeEffect {
            x: pos.x,
            y: pos.y,
            label: j.display_label().to_string(),
            judgment: j,
            fast_late: fl,
            is_break: note.is_break,
            break_score: if note.is_break {
                j.break_classic_points() as u32
            } else {
                0
            },
            button: button_opt,
            has_fireworks: note.has_fireworks && j != Judgment::Miss,
            age: 0.0,
        });
    }

    fn build_render_notes(&self, now: f64) -> Vec<RenderNote> {
        let ring_app = self.settings.ring_approach_sec();
        let touch_app = self.settings.touch_approach_sec();
        let mut out = Vec::new();

        for (i, note) in self.chart.notes.iter().enumerate() {
            if matches!(self.states[i], NoteRuntime::Judged { .. }) {
                continue;
            }

            match note.kind {
                NoteKind::Tap => {
                    let progress = 1.0 - ((note.time - now) / ring_app);
                    if !(-0.06..=1.22).contains(&progress) {
                        continue;
                    }
                    let bp = button_pos(note.button);
                    // Official maimai DX spawn-then-fly: hold at r=0.25 (`120/480`) while p <= 0.25,
                    // then move linearly to r=1.0. Clamp Star Taps at r=1.0 so late stars never
                    // fly off into the outer bezel over the growing slide guide star.
                    let raw_move = ((progress - 0.25) / 0.75).max(0.0);
                    let move_p = if note.is_star {
                        raw_move.min(1.0)
                    } else {
                        raw_move
                    };
                    let r = (0.25 + move_p * 0.75) as f32;
                    // Official maimai DX star rotation: spin speed indicates following slide speed
                    // (inversely proportional to `slide_duration` — fast slide = fast spin!).
                    let star_angle = if note.is_star {
                        let spin_rps = if note.slide_duration > 0.05 {
                            (1.0 / note.slide_duration).clamp(0.45, 3.5)
                        } else {
                            (note.bpm / 120.0).clamp(0.5, 2.5)
                        };
                        -((now - note.time) * spin_rps * TAU_F64) as f32
                    } else {
                        0.0
                    };
                    out.push(RenderNote {
                        id: note.id,
                        kind: NoteKind::Tap,
                        time: note.time,
                        button: note.button,
                        x: bp.x * r,
                        y: bp.y * r,
                        progress: progress as f32,
                        tail_progress: progress as f32,
                        hold_ratio: 0.0,
                        is_holding: false,
                        is_break: note.is_break,
                        is_ex: note.is_ex,
                        is_each: note.is_each,
                        is_star: note.is_star,
                        has_fireworks: false,
                        star_angle,
                        slide_star_u: 0.0,
                        slide_cleared_u: 0.0,
                        slide_alpha: 1.0,
                    });
                }
                NoteKind::Hold => {
                    let head_p = (1.0 - ((note.time - now) / ring_app)).min(1.0);
                    let tail_p = 1.0 - ((note.time + note.hold_duration - now) / ring_app);
                    if head_p < -0.15 || tail_p > 1.25 {
                        continue;
                    }
                    let (is_holding, hold_ratio) = match &self.states[i] {
                        NoteRuntime::ActiveHold {
                            is_currently_held, ..
                        } => (
                            *is_currently_held,
                            ((now - note.time) / note.hold_duration.max(0.01)).clamp(0.0, 1.0)
                                as f32,
                        ),
                        _ => (false, 0.0),
                    };
                    let bp = button_pos(note.button);
                    let move_p = ((head_p - 0.25) / 0.75).max(0.0);
                    let r = (0.25 + move_p * 0.75) as f32;
                    out.push(RenderNote {
                        id: note.id,
                        kind: NoteKind::Hold,
                        time: note.time,
                        button: note.button,
                        x: bp.x * r,
                        y: bp.y * r,
                        progress: head_p as f32,
                        tail_progress: tail_p.clamp(0.0, 1.0) as f32,
                        hold_ratio,
                        is_holding,
                        is_break: note.is_break,
                        is_ex: note.is_ex,
                        is_each: note.is_each,
                        is_star: false,
                        has_fireworks: false,
                        star_angle: 0.0,
                        slide_star_u: 0.0,
                        slide_cleared_u: 0.0,
                        slide_alpha: 1.0,
                    });
                }
                NoteKind::Touch | NoteKind::TouchHold => {
                    let progress = 1.0 - ((note.time - now) / touch_app);
                    let end_time = note.time + note.hold_duration;
                    if progress < -0.05 || now > end_time + TOUCH_GOOD_WINDOW {
                        continue;
                    }
                    let pos = note
                        .touch_zone
                        .map(|z| z.pos())
                        .unwrap_or(Point2::new(0.0, 0.0));
                    let (is_holding, hold_ratio) = match &self.states[i] {
                        NoteRuntime::ActiveHold {
                            is_currently_held, ..
                        } => (
                            *is_currently_held,
                            ((now - note.time) / note.hold_duration.max(0.01)).clamp(0.0, 1.0)
                                as f32,
                        ),
                        _ => (false, 0.0),
                    };
                    out.push(RenderNote {
                        id: note.id,
                        kind: note.kind,
                        time: note.time,
                        button: note.touch_zone.map(|z| z.sensor).unwrap_or(16),
                        x: pos.x,
                        y: pos.y,
                        progress: progress.clamp(0.0, 1.2) as f32,
                        tail_progress: 0.0,
                        hold_ratio,
                        is_holding,
                        is_break: false,
                        is_ex: false,
                        is_each: note.is_each,
                        is_star: false,
                        has_fireworks: note.has_fireworks,
                        star_angle: 0.0,
                        slide_star_u: 0.0,
                        slide_cleared_u: 0.0,
                        slide_alpha: 1.0,
                    });
                }
                NoteKind::Slide => {
                    // Official SDGB_160 `OptionSlidespeedID` (`slide_offset_ms`, -600..+600ms => -1.0..+1.0):
                    // Default (0.0) appears ~1 full beat ahead of ring approach with a snappy fade-in so
                    // slide tracks are immediately readable before the star head arrives.
                    // Negative `slide_offset_ms` = earlier (早), positive = later (晚);
                    // NEVER shifts `slide_star_u` or judgment!
                    let one_beat = 60.0 / note.bpm.max(40.0);
                    let base_lead = (ring_app + one_beat.clamp(0.30, 0.65)).max(ring_app * 1.65);
                    let appear_time =
                        note.time - base_lead + self.settings.slide_offset_ms * 0.001;
                    let slide_start = note.time + note.slide_delay;
                    let slide_end = slide_start + note.slide_duration;
                    if now < appear_time && now < note.time {
                        continue;
                    }
                    if now > slide_end + SLIDE_GOOD_WINDOW + 0.05 {
                        continue;
                    }

                    let fade_dur = (ring_app * 0.32).clamp(0.12, 0.24);
                    let slide_alpha = if note.is_slide_instant {
                        if now >= appear_time {
                            1.0
                        } else {
                            0.0
                        }
                    } else {
                        ((now - appear_time) / fade_dur).clamp(0.0, 1.0) as f32
                    };

                    // Guide star motion is ALWAYS locked to `now` (never shifted by `slide_offset_ms`!).
                    // Official `SlideRoot` / `SlideDrop`:
                    // - Before `note.time`: guide star hidden (`-1.0`).
                    // - During `[note.time, slide_start]`: hidden for `?`/`!` no-head slides;
                    //   otherwise fades & grows smoothly from `0.5 -> 1.5` (`star_grow` in `hold_ratio`).
                    // - From `slide_start` onward: glides along track at constant arc-length velocity,
                    //   oriented strictly along track tangent (`tangent + PI/2`).
                    let (slide_star_u, star_grow) = if now < note.time {
                        (-1.0f32, 0.0f32)
                    } else if now < slide_start {
                        if note.is_slide_no_head {
                            (-1.0f32, 0.0f32)
                        } else {
                            let grow = ((now - note.time) / note.slide_delay.max(0.01))
                                .clamp(0.0, 1.0) as f32;
                            (0.0f32, grow)
                        }
                    } else {
                        (compute_slide_progress(note, now), 1.0f32)
                    };

                    let mut star_x = 0.0f32;
                    let mut star_y = 0.0f32;
                    let mut cleared_u = 0.0f32;
                    let mut star_angle = 0.0f32;

                    if let Some(path) = &note.slide_path {
                        let (sp, tangent) = path.sample_at(slide_star_u.max(0.0));
                        star_x = sp.x;
                        star_y = sp.y;
                        // `star.png` top tip points UP (-PI/2); adding +PI/2 points tip along track tangent!
                        star_angle = tangent + FRAC_PI_2;

                        if let NoteRuntime::ActiveSlide {
                            lane, wifi_lanes, ..
                        } = &self.states[i]
                        {
                            cleared_u = compute_cleared_u(path, *lane, *wifi_lanes);
                        }
                    }

                    out.push(RenderNote {
                        id: note.id,
                        kind: NoteKind::Slide,
                        time: note.time,
                        button: note.button,
                        x: star_x,
                        y: star_y,
                        progress: slide_star_u,
                        tail_progress: 0.0,
                        hold_ratio: star_grow,
                        is_holding: false,
                        is_break: note.is_break,
                        is_ex: note.is_ex,
                        is_each: note.is_each,
                        is_star: true,
                        has_fireworks: false,
                        star_angle,
                        slide_star_u,
                        slide_cleared_u: cleared_u,
                        slide_alpha,
                    });
                }
            }
        }

        out
    }
}

/// Evaluates normalized slide star progress `u ∈ [0.0, 1.0]` at time `now`.
/// Uses official `ConnectSlide` constant arc-length velocity by default, or piecewise
/// per-segment velocity when custom simai brackets specify explicit per-segment durations.
fn compute_slide_progress(note: &ChartNote, now: f64) -> f32 {
    let slide_start = note.time + note.slide_delay;
    let elapsed = (now - slide_start).max(0.0);
    if !note.slide_seg_durations.is_empty() {
        if let Some(path) = &note.slide_path {
            if path.segment_end_u.len() == note.slide_seg_durations.len() {
                let mut t_acc = 0.0f64;
                let mut u_prev = 0.0f32;
                for (seg_dur, &u_end) in note
                    .slide_seg_durations
                    .iter()
                    .zip(path.segment_end_u.iter())
                {
                    let d = seg_dur.max(1e-4);
                    if elapsed <= t_acc + d {
                        let frac = ((elapsed - t_acc) / d).clamp(0.0, 1.0) as f32;
                        return (u_prev + (u_end - u_prev) * frac).clamp(0.0, 1.0);
                    }
                    t_acc += d;
                    u_prev = u_end;
                }
                return 1.0;
            }
        }
    }
    (elapsed / note.slide_duration.max(0.01)).clamp(0.0, 1.0) as f32
}

fn compute_cleared_u(
    path: &SlidePath,
    lane: SlideLaneProgress,
    wifi_lanes: Option<[SlideLaneProgress; 3]>,
) -> f32 {
    if let (Some(w_lanes), Some(w_areas)) = (wifi_lanes, path.wifi_hit_lanes.as_ref()) {
        // Minimum progress across the 3 independent WiFi lanes so bars only vanish once swept
        let u0 = w_lanes[0].cleared_u(&w_areas[0]);
        let u1 = w_lanes[1].cleared_u(&w_areas[1]);
        let u2 = w_lanes[2].cleared_u(&w_areas[2]);
        u0.min(u1).min(u2)
    } else {
        lane.cleared_u(&path.hit_areas)
    }
}

fn emit_hit_sound(note: &ChartNote, j: Judgment, sounds: &mut Vec<SoundEvent>) {
    if j == Judgment::Miss {
        sounds.push(SoundEvent::Miss);
        return;
    }
    if note.is_break {
        sounds.push(SoundEvent::Break);
    } else if note.is_ex {
        sounds.push(SoundEvent::Ex);
    } else {
        match note.kind {
            NoteKind::Touch | NoteKind::TouchHold => {
                sounds.push(SoundEvent::Touch);
                if note.has_fireworks {
                    sounds.push(SoundEvent::Firework);
                }
            }
            NoteKind::Slide => sounds.push(if note.is_break {
                SoundEvent::SlideBreak
            } else {
                SoundEvent::Slide
            }),
            _ => match j {
                Judgment::Good => sounds.push(SoundEvent::TapGood),
                Judgment::GreatHigh | Judgment::GreatMid | Judgment::GreatLow => {
                    sounds.push(SoundEvent::TapGreat)
                }
                _ => sounds.push(SoundEvent::Tap),
            },
        }
    }
}
