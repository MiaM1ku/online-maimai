use crate::geometry::{
    button_pos, button_sector_at, dist_point_to_segment_sq, hit_test_inner_sensors, sensor_pos,
    Point2, SENSOR_COUNT,
};
use crate::scoring::{
    judge_slide, judge_tap, judge_touch, FastLate, Judgment, ScoreSnapshot, ScoreTracker,
    SLIDE_GOOD_WINDOW, TAP_GOOD_WINDOW, TOUCH_GOOD_WINDOW,
};
use crate::simai::{parse_maidata, parse_simai_chart, ChartNote, NoteKind, ParsedChart, SimaiSong};
use serde::{Deserialize, Serialize};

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
    /// Slide visual timing offset in ms (-300..+300, official maimai Slide Timing -1.0..+1.0)
    #[serde(default)]
    pub slide_offset_ms: f64,
    /// AstroDX-style expanded slide hit-zone multiplier (1.0 .. 1.6, default 1.30)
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
    /// Approach duration in seconds for ring notes (Tap/Hold/Star).
    /// First 25% is the in-place spawn growth at r = 0.25; remaining 75% is linear travel to r = 1.0.
    pub fn ring_approach_sec(&self) -> f64 {
        let s = self.note_speed.clamp(1.0, 15.0);
        (4.8 / (s + 0.65)).clamp(0.22, 2.5)
    }

    /// Approach duration in seconds for Touch / TouchHold notes.
    pub fn touch_approach_sec(&self) -> f64 {
        let s = self.touch_speed.clamp(1.0, 15.0);
        (4.5 / (s + 0.65)).clamp(0.20, 2.4)
    }
}

#[derive(Debug, Clone, PartialEq)]
enum NoteRuntime {
    Pending,
    ActiveHold {
        head_judgment: Judgment,
        head_fl: FastLate,
        held_time: f64,
        total_active_time: f64,
        is_currently_held: bool,
        ever_held: bool,
        missed_head: bool,
    },
    ActiveSlide {
        /// Number of checkpoints already cleared (`0..=checkpoints.len()`)
        cleared_checkpoints: usize,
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
    /// Star rotation in radians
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
    /// Notes strictly before `time_sec - 0.05` are skipped cleanly without penalizing the player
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

        // Build fresh score tracker covering only notes from `t` onward (ideal for A-B practice!)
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

    /// Advances simulation by one frame.
    /// - `song_time`: current audio clock in seconds
    /// - `dt`: frame delta time in seconds
    /// - `touch_data`: either legacy `[x, y, ...]` (stride 2) OR rich coalesced finger segments
    ///   `[prev_x, prev_y, curr_x, curr_y, just_pressed_flag, ...]` (stride 5, passed via `step_rich`)
    /// - `key_button_mask`: 8-bit mask for keyboard button presses (bit 0 = button 1 .. bit 7 = button 8)
    pub fn step(
        &mut self,
        song_time: f64,
        dt: f64,
        touch_xy: &[f32],
        key_button_mask: u8,
    ) -> FrameSnapshot {
        // Adapt legacy [x, y] pairs to stride-5 segments with just_pressed=1 for backwards compatibility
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
    /// Cleanly separates:
    /// - Outer physical bezel buttons (`r >= 1.05`): trigger Buttons 1-8 ONLY (never inner A/D touch!)
    /// - Inner capacitive screen (`r < 1.08`): triggers 33 ITO sensors + Slides; fresh taps (`just_pressed`)
    ///   in the outer A-ring (`0.58 <= r < 1.08`) also trigger Buttons 1-8, while dragging across the screen
    ///   during Slides NEVER fires accidental button rising edges!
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
        let mut sensor_mask: u64 = 0; // bits 0..33: ITO capacitive touch sensors
        let mut hold_btn_mask: u8 = 0; // bits 0..8: currently held buttons (outer pad OR inner A-ring)
        let mut tap_btn_trigger: u8 = 0; // bits 0..8: deliberate button rising triggers this frame
        let mut outer_btn_curr: u8 = 0; // bits 0..8: fingers currently on outer physical bezel buttons

        let outer_min_r = if self.settings.show_outer_buttons { 1.06 } else { 1.02 };

        for chunk in touch_segments.chunks_exact(5) {
            let p0 = Point2::new(chunk[0], chunk[1]);
            let p1 = Point2::new(chunk[2], chunk[3]);
            let just_pressed = chunk[4] > 0.5;
            segments.push((p0, p1));

            let r1 = p1.x.hypot(p1.y);

            // 1. Inner-screen capacitive ITO sensors (strictly r <= 1.08, zero bleed from outer bezel!)
            if r1 <= 1.08 {
                sensor_mask |= hit_test_inner_sensors(p1.x, p1.y, 0.09);
            }
            // Also sample midpoint of fast sweep so fast Touch slides never tunnel past a sensor!
            let mid = p0.lerp(p1, 0.5);
            if mid.x.hypot(mid.y) <= 1.08 {
                sensor_mask |= hit_test_inner_sensors(mid.x, mid.y, 0.08);
            }

            // 2. Outer physical bezel buttons (r in [outer_min_r, 2.25]):
            //    Deliberate outer button press/slide triggers Button 1-8 ONLY (no inner touch bleed!)
            if let Some(btn) = button_sector_at(p1.x, p1.y, outer_min_r, 2.25) {
                outer_btn_curr |= 1u8 << btn;
                hold_btn_mask |= 1u8 << btn;
                if just_pressed {
                    tap_btn_trigger |= 1u8 << btn;
                } else {
                    // Sliding from one physical outer button to an adjacent outer button triggers it too
                    let prev_btn = button_sector_at(p0.x, p0.y, outer_min_r, 2.25);
                    if prev_btn != Some(btn) {
                        tap_btn_trigger |= 1u8 << btn;
                    }
                }
            } else if let Some(btn) = button_sector_at(p1.x, p1.y, 0.55, outer_min_r) {
                // 3. Inner screen A-ring (0.55..outer_min_r):
                //    - Fresh tap (`just_pressed`) triggers Button 1-8 (screen-tap play style!)
                //    - Holding finger here keeps active Hold notes alive
                //    - Dragging across A-ring during a Slide does NOT trigger tap_btn_trigger (no accidental Tap eating!)
                hold_btn_mask |= 1u8 << btn;
                if just_pressed {
                    tap_btn_trigger |= 1u8 << btn;
                }
            }
        }

        // Merge keyboard buttons (rising edge via prev_mask bits 33..41)
        let prev_btn_mask = ((self.prev_mask >> 33) & 0xFF) as u8;
        let key_rising = key_button_mask & !prev_btn_mask;
        tap_btn_trigger |= key_rising;
        hold_btn_mask |= key_button_mask;
        for b in 0..8u8 {
            if (key_button_mask & (1u8 << b)) != 0 {
                sensor_mask |= 1u64 << b;
            }
        }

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

        // Answer sound (metronome clap on exact beat of non-no-head notes)
        for (i, note) in self.chart.notes.iter().enumerate() {
            if !self.answer_fired[i] && visual_time >= note.time {
                self.answer_fired[i] = true;
                if note.kind != NoteKind::Slide {
                    sounds.push(SoundEvent::Answer);
                }
            }
        }

        if self.settings.auto_play {
            self.step_autoplay(judge_time, dt, &mut sounds);
        } else {
            self.step_interactive(judge_time, dt, rising_mask, mask, &segments, &mut sounds);
        }

        self.prev_mask = mask;
        self.last_time = song_time;

        // Build visible RenderNotes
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

    fn step_autoplay(&mut self, now: f64, dt: f64, sounds: &mut Vec<SoundEvent>) {
        let len = self.chart.notes.len();
        for i in 0..len {
            let note = self.chart.notes[i].clone();
            match &mut self.states[i] {
                NoteRuntime::Pending => match note.kind {
                    NoteKind::Tap => {
                        if now >= note.time {
                            self.finalize_note(i, &note, Judgment::CriticalPerfect, FastLate::Exact, now, sounds);
                        }
                    }
                    NoteKind::Touch => {
                        if now >= note.time {
                            self.finalize_note(i, &note, Judgment::CriticalPerfect, FastLate::Exact, now, sounds);
                        }
                    }
                    NoteKind::Hold | NoteKind::TouchHold => {
                        if now >= note.time {
                            if note.hold_duration <= 0.05 {
                                self.finalize_note(i, &note, Judgment::CriticalPerfect, FastLate::Exact, now, sounds);
                            } else {
                                emit_hit_sound(&note, Judgment::CriticalPerfect, sounds);
                                self.states[i] = NoteRuntime::ActiveHold {
                                    head_judgment: Judgment::CriticalPerfect,
                                    head_fl: FastLate::Exact,
                                    held_time: 0.0,
                                    total_active_time: 0.0,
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
                            self.states[i] = NoteRuntime::ActiveSlide {
                                cleared_checkpoints: 0,
                            };
                        }
                    }
                },
                NoteRuntime::ActiveHold {
                    held_time,
                    total_active_time,
                    is_currently_held,
                    ..
                } => {
                    *held_time += dt;
                    *total_active_time += dt;
                    *is_currently_held = true;
                    if now >= note.time + note.hold_duration {
                        self.finalize_note(i, &note, Judgment::CriticalPerfect, FastLate::Exact, now, sounds);
                    }
                }
                NoteRuntime::ActiveSlide {
                    cleared_checkpoints,
                } => {
                    let slide_start = note.time + note.slide_delay;
                    let slide_end = slide_start + note.slide_duration;
                    let u = ((now - slide_start) / note.slide_duration.max(0.01)).clamp(0.0, 1.0);
                    if let Some(path) = &note.slide_path {
                        *cleared_checkpoints = ((u * path.checkpoints.len() as f64).floor() as usize)
                            .min(path.checkpoints.len());
                    }
                    if now >= slide_end {
                        self.finalize_note(i, &note, Judgment::CriticalPerfect, FastLate::Exact, now, sounds);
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
        finger_segments: &[(Point2, Point2)],
        sounds: &mut Vec<SoundEvent>,
    ) {
        // 1. Handle rising-edge presses for outer buttons 0..8 (Tap / Hold Head)
        for btn in 0..8u8 {
            let btn_rising = (rising_mask & (1u64 << (33 + btn))) != 0;
            if !btn_rising {
                continue;
            }
            // Find earliest pending Tap or Hold on this button within GOOD window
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
                            held_time: 0.0,
                            total_active_time: 0.0,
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

        // 2. Handle Touch & TouchHold triggers (sensor active OR rising edge on that touch zone)
        // Note: In maimai DX, Touch notes can be triggered by sliding a finger into the sensor too,
        // so checking rising edge of the specific sensor bit works for BOTH tapping and sliding in!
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
            if delta.abs() > TOUCH_GOOD_WINDOW {
                continue;
            }
            let sensor_bit = 1u64 << zone.sensor;
            let triggered = (rising_mask & sensor_bit) != 0
                || (delta >= -0.025 && (curr_mask & sensor_bit) != 0);
            if triggered {
                let note_cloned = note.clone();
                if let Some((j, fl)) = judge_touch(delta) {
                    if note_cloned.kind == NoteKind::TouchHold && note_cloned.hold_duration > 0.05 {
                        emit_hit_sound(&note_cloned, j, sounds);
                        self.states[i] = NoteRuntime::ActiveHold {
                            head_judgment: j,
                            head_fl: fl,
                            held_time: 0.0,
                            total_active_time: 0.0,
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

        // 3. Advance active Holds, activate/advance Slides, and expire missed notes
        let len = self.chart.notes.len();
        for i in 0..len {
            let note = self.chart.notes[i].clone();
            match &mut self.states[i] {
                NoteRuntime::Pending => match note.kind {
                    NoteKind::Tap => {
                        if now - note.time > TAP_GOOD_WINDOW {
                            self.finalize_note(i, &note, Judgment::Miss, FastLate::Late, now, sounds);
                        }
                    }
                    NoteKind::Hold => {
                        if now - note.time > TAP_GOOD_WINDOW {
                            if note.hold_duration <= 0.05 {
                                self.finalize_note(i, &note, Judgment::Miss, FastLate::Late, now, sounds);
                            } else {
                                // Official maimai DX behavior: missing the head of a Hold does NOT immediately
                                // Miss! The player can still catch/hold the bar partway through until hold_end.
                                let pressed_now = (curr_mask & (1u64 << (33 + note.button))) != 0;
                                if pressed_now {
                                    emit_hit_sound(&note, Judgment::Good, sounds);
                                }
                                self.states[i] = NoteRuntime::ActiveHold {
                                    head_judgment: Judgment::Good,
                                    head_fl: FastLate::Late,
                                    held_time: 0.0,
                                    total_active_time: (now - note.time).max(0.0),
                                    is_currently_held: pressed_now,
                                    ever_held: pressed_now,
                                    missed_head: true,
                                };
                            }
                        }
                    }
                    NoteKind::Touch => {
                        if now - note.time > TOUCH_GOOD_WINDOW {
                            self.finalize_note(i, &note, Judgment::Miss, FastLate::Late, now, sounds);
                        }
                    }
                    NoteKind::TouchHold => {
                        if now - note.time > TOUCH_GOOD_WINDOW {
                            if note.hold_duration <= 0.05 {
                                self.finalize_note(i, &note, Judgment::Miss, FastLate::Late, now, sounds);
                            } else {
                                let pressed_now = note
                                    .touch_zone
                                    .map(|z| (curr_mask & (1u64 << z.sensor)) != 0)
                                    .unwrap_or(false);
                                if pressed_now {
                                    emit_hit_sound(&note, Judgment::Good, sounds);
                                }
                                self.states[i] = NoteRuntime::ActiveHold {
                                    head_judgment: Judgment::Good,
                                    head_fl: FastLate::Late,
                                    held_time: 0.0,
                                    total_active_time: (now - note.time).max(0.0),
                                    is_currently_held: pressed_now,
                                    ever_held: pressed_now,
                                    missed_head: true,
                                };
                            }
                        }
                    }
                    NoteKind::Slide => {
                        // AstroDX / Arcade immediate slide arming: interactive right from star tap arrival!
                        let allow_start = note.time - 0.12;
                        if now >= allow_start {
                            self.states[i] = NoteRuntime::ActiveSlide {
                                cleared_checkpoints: 0,
                            };
                        }
                    }
                },
                NoteRuntime::ActiveHold {
                    head_judgment,
                    head_fl,
                    held_time,
                    total_active_time,
                    is_currently_held,
                    ever_held,
                    missed_head,
                } => {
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
                    // Arcade tail grace (140ms before hold_end) applies once the hold has been caught
                    let in_tail_grace = *ever_held && (hold_end - now) <= 0.14;
                    *is_currently_held = pressed;
                    *total_active_time += dt;
                    if pressed || in_tail_grace {
                        *held_time += dt;
                    }
                    if now >= hold_end {
                        let was_ever_held = *ever_held;
                        let was_missed_head = *missed_head;
                        let denom = note.hold_duration.max(*total_active_time).max(1e-4);
                        let ratio = (*held_time / denom).clamp(0.0, 1.0);
                        let hj = *head_judgment;
                        let hfl = *head_fl;

                        let final_j = if !was_ever_held {
                            Judgment::Miss
                        } else if note.is_ex && ratio >= 0.45 {
                            Judgment::CriticalPerfect
                        } else if was_missed_head {
                            // Mid-hold catch ("中途补按"): saves combo with Great or Good!
                            if ratio >= 0.65 {
                                Judgment::GreatLow
                            } else {
                                Judgment::Good
                            }
                        } else if ratio >= 0.80 {
                            hj
                        } else if ratio >= 0.55 {
                            if hj.is_perfect_or_better() {
                                Judgment::GreatHigh
                            } else {
                                hj
                            }
                        } else {
                            Judgment::Good
                        };
                        self.finalize_note(i, &note, final_j, hfl, now, sounds);
                    }
                }
                NoteRuntime::ActiveSlide {
                    cleared_checkpoints,
                } => {
                    let slide_start = note.time + note.slide_delay;
                    let slide_end = slide_start + note.slide_duration;

                    if let Some(path) = &note.slide_path {
                        let total_cp = path.checkpoints.len();
                        let prev_cleared = *cleared_checkpoints;
                        let is_wifi = path.wifi_side_lanes.is_some();

                        // AstroDX-style expanded hit zone + continuous swept-segment anti-tunneling!
                        // WiFi fans get extra lateral generosity since the fan spans 3 buttons.
                        let hit_scale = self.settings.slide_hit_scale.clamp(0.9, 1.8);
                        let base_r = if is_wifi { 0.44f32 } else { 0.35f32 };
                        let radius_sq = (base_r * hit_scale).powi(2);

                        let mut advanced = true;
                        while advanced && *cleared_checkpoints < total_cp {
                            advanced = false;
                            // AstroDX Skip-Zone (跳区) mechanism:
                            // - At start (cleared == 0): can catch cp[0], cp[1], or cp[2] (never jump straight to end!)
                            // - Mid-slide: allow skipping up to 2 intermediate checkpoints (`lookahead = 3`),
                            //   with guard so early checkpoints cannot prematurely skip straight to final target on long curves.
                            let max_jump = if *cleared_checkpoints == 0 {
                                3.min(total_cp.saturating_sub(1).max(1))
                            } else if total_cp >= 6 {
                                3
                            } else {
                                2
                            };
                            let lookahead_end = (*cleared_checkpoints + max_jump).min(total_cp);

                            // Check furthest eligible checkpoint first so fast sweeps skip smoothly
                            for cp_idx in (*cleared_checkpoints..lookahead_end).rev() {
                                // Prevent jumping directly to final checkpoint from very start on multi-segment slides
                                if cp_idx + 1 == total_cp
                                    && total_cp >= 5
                                    && *cleared_checkpoints < total_cp.saturating_sub(3)
                                {
                                    continue;
                                }
                                let cp = path.checkpoints[cp_idx];
                                let hit_by_seg = finger_segments
                                    .iter()
                                    .any(|&(a, b)| dist_point_to_segment_sq(cp, a, b) <= radius_sq);

                                // Also check nearest ITO sensor for AstroDX sensor-based slide hit!
                                let hit_by_sensor = if !hit_by_seg {
                                    let mut best_s = 16u8;
                                    let mut best_d2 = f32::MAX;
                                    for s in 0..SENSOR_COUNT as u8 {
                                        let d2 = cp.dist_sq(sensor_pos(s));
                                        if d2 < best_d2 {
                                            best_d2 = d2;
                                            best_s = s;
                                        }
                                    }
                                    best_d2 <= 0.14 && (curr_mask & (1u64 << best_s)) != 0
                                } else {
                                    false
                                };

                                if hit_by_seg || hit_by_sensor {
                                    *cleared_checkpoints = cp_idx + 1;
                                    advanced = true;
                                    break;
                                }
                            }
                        }

                        if prev_cleared == 0 && *cleared_checkpoints > 0 {
                            sounds.push(if note.is_break {
                                SoundEvent::SlideBreak
                            } else {
                                SoundEvent::Slide
                            });
                        }

                        // Completed all checkpoints!
                        if *cleared_checkpoints >= total_cp {
                            let delta = now - slide_end;
                            let (j, fl) = judge_slide(delta, note.is_ex);
                            let final_j = if j == Judgment::Miss {
                                // Finished very early still awards Fast Good (never Miss a completed slide!)
                                Judgment::Good
                            } else {
                                j
                            };
                            self.finalize_note(i, &note, final_j, fl, now, sounds);
                            continue;
                        }

                        // Timeout after SLIDE_GOOD_WINDOW past slide_end
                        if now > slide_end + SLIDE_GOOD_WINDOW {
                            let progress_ratio =
                                (*cleared_checkpoints as f64) / (total_cp.max(1) as f64);
                            let (j, fl) = if progress_ratio >= 0.72 {
                                (Judgment::Good, FastLate::Late)
                            } else {
                                (Judgment::Miss, FastLate::Late)
                            };
                            self.finalize_note(i, &note, j, fl, now, sounds);
                        }
                    } else if now > slide_end + SLIDE_GOOD_WINDOW {
                        self.finalize_note(i, &note, Judgment::Miss, FastLate::Late, now, sounds);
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
            NoteKind::Touch | NoteKind::TouchHold => {
                note.touch_zone.map(|z| z.pos()).unwrap_or(Point2::new(0.0, 0.0))
            }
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
            break_score: if note.is_break { j.break_classic_points() as u32 } else { 0 },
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
                    // Official maimai DX spawn-then-fly: hold at r=0.25 while p <= 0.25, then move linearly to r=1.0
                    let move_p = ((progress - 0.25) / 0.75).max(0.0);
                    let r = (0.25 + move_p * 0.75) as f32;
                    let star_angle = if note.is_star {
                        ((now - note.time) * (note.bpm / 60.0) * 3.14) as f32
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
                            ((now - note.time) / note.hold_duration.max(0.01)).clamp(0.0, 1.0) as f32,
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
                            ((now - note.time) / note.hold_duration.max(0.01)).clamp(0.0, 1.0) as f32,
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
                    // Apply user-configurable Slide visual display timing offset (`slide_offset_ms`, -300..+300ms)
                    let slide_vis_now = now - self.settings.slide_offset_ms * 0.001;
                    let appear_time = note.time - ring_app * 1.15;
                    let slide_start = note.time + note.slide_delay;
                    let slide_end = slide_start + note.slide_duration;
                    if slide_vis_now < appear_time && now < appear_time {
                        continue;
                    }
                    if now > slide_end + SLIDE_GOOD_WINDOW + 0.05 {
                        continue;
                    }
                    let slide_alpha =
                        ((slide_vis_now - appear_time) / (ring_app * 0.55)).clamp(0.0, 1.0) as f32;
                    let slide_star_u = if slide_vis_now < note.time {
                        -1.0f32 // star tap hasn't arrived yet
                    } else if slide_vis_now < slide_start {
                        0.0f32 // resting at start position waiting for delay
                    } else {
                        ((slide_vis_now - slide_start) / note.slide_duration.max(0.01))
                            .clamp(0.0, 1.0) as f32
                    };

                    let mut star_x = 0.0f32;
                    let mut star_y = 0.0f32;
                    let mut star_angle = 0.0f32;
                    let mut cleared_u = 0.0f32;

                    if let Some(path) = &note.slide_path {
                        let (sp, ang) = path.sample_at(slide_star_u.max(0.0));
                        star_x = sp.x;
                        star_y = sp.y;
                        star_angle = ang;

                        if let NoteRuntime::ActiveSlide {
                            cleared_checkpoints,
                        } = self.states[i]
                        {
                            let total = path.checkpoints.len().max(1);
                            cleared_u = (cleared_checkpoints as f32) / (total as f32);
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
                        hold_ratio: 0.0,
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
