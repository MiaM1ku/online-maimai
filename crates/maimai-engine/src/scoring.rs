use crate::simai::{ChartNote, NoteKind};
use serde::{Deserialize, Serialize};

/// Exact maimai DX judgment tiers (including Break sub-tiers).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Judgment {
    CriticalPerfect,
    PerfectHigh,
    PerfectLow,
    GreatHigh,
    GreatMid,
    GreatLow,
    Good,
    Miss,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FastLate {
    Exact,
    Fast,
    Late,
}

impl Judgment {
    pub fn is_perfect_or_better(self) -> bool {
        matches!(
            self,
            Judgment::CriticalPerfect | Judgment::PerfectHigh | Judgment::PerfectLow
        )
    }

    pub fn is_great(self) -> bool {
        matches!(
            self,
            Judgment::GreatHigh | Judgment::GreatMid | Judgment::GreatLow
        )
    }

    pub fn breaks_combo(self) -> bool {
        matches!(self, Judgment::Miss)
    }

    /// Official maimai DX Score points per note (CP=3, P=2, Great=1, Good/Miss=0).
    pub fn dx_points(self) -> u32 {
        match self {
            Judgment::CriticalPerfect => 3,
            Judgment::PerfectHigh | Judgment::PerfectLow => 2,
            Judgment::GreatHigh | Judgment::GreatMid | Judgment::GreatLow => 1,
            Judgment::Good | Judgment::Miss => 0,
        }
    }

    /// Base score multiplier for non-Break notes.
    pub fn normal_base_mult(self) -> f64 {
        match self {
            Judgment::CriticalPerfect | Judgment::PerfectHigh | Judgment::PerfectLow => 1.0,
            Judgment::GreatHigh | Judgment::GreatMid | Judgment::GreatLow => 0.8,
            Judgment::Good => 0.5,
            Judgment::Miss => 0.0,
        }
    }

    /// Base score points for a Break note (max 2500).
    pub fn break_base_points(self) -> f64 {
        match self {
            Judgment::CriticalPerfect | Judgment::PerfectHigh | Judgment::PerfectLow => 2500.0,
            Judgment::GreatHigh => 2000.0,
            Judgment::GreatMid => 1500.0,
            Judgment::GreatLow => 1250.0,
            Judgment::Good => 1000.0,
            Judgment::Miss => 0.0,
        }
    }

    /// Break bonus points (out of 100 per break note, contributing to the 1.0000% DX bonus pool).
    pub fn break_bonus_points(self) -> f64 {
        match self {
            Judgment::CriticalPerfect => 100.0,
            Judgment::PerfectHigh => 75.0,
            Judgment::PerfectLow => 50.0,
            Judgment::GreatHigh | Judgment::GreatMid | Judgment::GreatLow => 40.0,
            Judgment::Good => 30.0,
            Judgment::Miss => 0.0,
        }
    }

    /// Classic/Finale Break raw score (2600 / 2550 / 2500 / 2000 / 1500 / 1250 / 1000 / 0).
    pub fn break_classic_points(self) -> u64 {
        match self {
            Judgment::CriticalPerfect => 2600,
            Judgment::PerfectHigh => 2550,
            Judgment::PerfectLow => 2500,
            Judgment::GreatHigh => 2000,
            Judgment::GreatMid => 1500,
            Judgment::GreatLow => 1250,
            Judgment::Good => 1000,
            Judgment::Miss => 0,
        }
    }

    pub fn display_label(self) -> &'static str {
        match self {
            Judgment::CriticalPerfect => "CRITICAL PERFECT",
            Judgment::PerfectHigh | Judgment::PerfectLow => "PERFECT",
            Judgment::GreatHigh | Judgment::GreatMid | Judgment::GreatLow => "GREAT",
            Judgment::Good => "GOOD",
            Judgment::Miss => "MISS",
        }
    }
}

/// Official maimai DX frame-derived timing windows (in seconds, 1 frame = 1/60s = 16.6667ms).
pub const FRAME_SEC: f64 = 1.0 / 60.0;

pub const TAP_CP_WINDOW: f64 = 1.0 * FRAME_SEC; // 16.67 ms
pub const TAP_PH_WINDOW: f64 = 2.0 * FRAME_SEC; // 33.33 ms
pub const TAP_PL_WINDOW: f64 = 3.0 * FRAME_SEC; // 50.00 ms
pub const TAP_GH_WINDOW: f64 = 4.0 * FRAME_SEC; // 66.67 ms
pub const TAP_GM_WINDOW: f64 = 5.0 * FRAME_SEC; // 83.33 ms
pub const TAP_GL_WINDOW: f64 = 6.0 * FRAME_SEC; // 100.00 ms
pub const TAP_GOOD_WINDOW: f64 = 9.0 * FRAME_SEC; // 150.00 ms

/// Official SDGB_160 Touch / TouchHold timing windows (asymmetric, NO FAST Perfect/Great/Good!):
/// `[-9f, +9f]` CP (`-150..+150ms`), `(+9f, +12f]` Late Perfect, `(+12f, +15f]` Late Great,
/// `(+15f, +18f]` Late Good (`+300ms`).
pub const TOUCH_EARLY_WINDOW: f64 = 9.0 * FRAME_SEC; // -150.00 ms
pub const TOUCH_LATE_CP_WINDOW: f64 = 9.0 * FRAME_SEC; // +150.00 ms
pub const TOUCH_LATE_PH_WINDOW: f64 = 10.5 * FRAME_SEC; // +175.00 ms
pub const TOUCH_LATE_PL_WINDOW: f64 = 12.0 * FRAME_SEC; // +200.00 ms
pub const TOUCH_LATE_GH_WINDOW: f64 = 13.0 * FRAME_SEC; // +216.67 ms
pub const TOUCH_LATE_GM_WINDOW: f64 = 14.0 * FRAME_SEC; // +233.33 ms
pub const TOUCH_LATE_GL_WINDOW: f64 = 15.0 * FRAME_SEC; // +250.00 ms
pub const TOUCH_GOOD_WINDOW: f64 = 18.0 * FRAME_SEC; // +300.00 ms

/// Official SDGB_160 SlideOut timing windows (relative to `t0 = slide_end - lastWaitTime`,
/// with late side expanded by `+lastWaitTime`):
/// - Critical: `[-14f, +14f + ext]`
/// - Fast Great: `[-26f, -14f)` (Break sub-tiers at `-18f`, `-22f`, `-26f`)
/// - Late Great: `(+14f + ext, +26f + ext]` (Break sub-tiers at `+17f`, `+20f`, `+26f`)
/// - Fast Good: `< -26f` (never misses on early completion!)
/// - Late Good: `(+26f + ext, +36f + ext]`
pub const SLIDE_FAST_CP_WINDOW: f64 = 14.0 * FRAME_SEC; // -233.33 ms
pub const SLIDE_FAST_GH_WINDOW: f64 = 18.0 * FRAME_SEC; // -300.00 ms
pub const SLIDE_FAST_GM_WINDOW: f64 = 22.0 * FRAME_SEC; // -366.67 ms
pub const SLIDE_FAST_GL_WINDOW: f64 = 26.0 * FRAME_SEC; // -433.33 ms

pub const SLIDE_LATE_CP_BASE: f64 = 14.0 * FRAME_SEC; // +233.33 ms (+ ext)
pub const SLIDE_LATE_GH_BASE: f64 = 17.0 * FRAME_SEC; // +283.33 ms (+ ext)
pub const SLIDE_LATE_GM_BASE: f64 = 20.0 * FRAME_SEC; // +333.33 ms (+ ext)
pub const SLIDE_LATE_GL_BASE: f64 = 26.0 * FRAME_SEC; // +433.33 ms (+ ext)
pub const SLIDE_GOOD_WINDOW: f64 = 36.0 * FRAME_SEC; // +600.00 ms (+ ext)

/// Official SDGB_160 Hold / TouchHold head & tail grace periods (`NoteJudge.cs`).
pub const HOLD_HEAD_GRACE_SEC: f64 = 6.0 * FRAME_SEC; // 100.00 ms
pub const HOLD_TAIL_GRACE_SEC: f64 = 12.0 * FRAME_SEC; // 200.00 ms
pub const TOUCH_HOLD_HEAD_GRACE_SEC: f64 = 15.0 * FRAME_SEC; // 250.00 ms
pub const TOUCH_HOLD_TAIL_GRACE_SEC: f64 = 12.0 * FRAME_SEC; // 200.00 ms

/// Evaluates timing difference `delta = hit_time - target_time` for Tap / Hold Head / Slide Star.
pub fn judge_tap(delta: f64, is_ex: bool) -> Option<(Judgment, FastLate)> {
    let abs_d = delta.abs();
    if abs_d > TAP_GOOD_WINDOW {
        return None;
    }
    let fl = if abs_d <= TAP_CP_WINDOW {
        FastLate::Exact
    } else if delta < 0.0 {
        FastLate::Fast
    } else {
        FastLate::Late
    };
    if is_ex {
        return Some((Judgment::CriticalPerfect, FastLate::Exact));
    }
    let j = if abs_d <= TAP_CP_WINDOW {
        Judgment::CriticalPerfect
    } else if abs_d <= TAP_PH_WINDOW {
        Judgment::PerfectHigh
    } else if abs_d <= TAP_PL_WINDOW {
        Judgment::PerfectLow
    } else if abs_d <= TAP_GH_WINDOW {
        Judgment::GreatHigh
    } else if abs_d <= TAP_GM_WINDOW {
        Judgment::GreatMid
    } else if abs_d <= TAP_GL_WINDOW {
        Judgment::GreatLow
    } else {
        Judgment::Good
    };
    Some((j, fl))
}

/// Evaluates timing difference `delta = hit_time - target_time` for Touch / TouchHold head.
/// Official SDGB_160 Touch notes are asymmetric and have NO FAST Perfect/Great/Good:
/// `[-150ms, +150ms]` is Critical Perfect, `(+150ms, +300ms]` is Late Perfect / Great / Good.
pub fn judge_touch(delta: f64) -> Option<(Judgment, FastLate)> {
    if delta < -TOUCH_EARLY_WINDOW || delta > TOUCH_GOOD_WINDOW {
        return None;
    }
    if delta <= TOUCH_LATE_CP_WINDOW {
        return Some((Judgment::CriticalPerfect, FastLate::Exact));
    }
    let j = if delta <= TOUCH_LATE_PH_WINDOW {
        Judgment::PerfectHigh
    } else if delta <= TOUCH_LATE_PL_WINDOW {
        Judgment::PerfectLow
    } else if delta <= TOUCH_LATE_GH_WINDOW {
        Judgment::GreatHigh
    } else if delta <= TOUCH_LATE_GM_WINDOW {
        Judgment::GreatMid
    } else if delta <= TOUCH_LATE_GL_WINDOW {
        Judgment::GreatLow
    } else {
        Judgment::Good
    };
    Some((j, FastLate::Late))
}

/// Evaluates official SDGB_160 Slide completion timing relative to
/// `t0 = slide_end - last_wait_time` (`delta_from_t0 = complete_time - t0`) with late
/// expansion `ext = last_wait_time`.
pub fn judge_slide(
    delta_from_t0: f64,
    last_wait_time: f64,
    is_break: bool,
    is_ex: bool,
) -> (Judgment, FastLate) {
    let ext = last_wait_time.max(0.0);
    if is_ex {
        return if delta_from_t0 <= SLIDE_GOOD_WINDOW + ext {
            (Judgment::CriticalPerfect, FastLate::Exact)
        } else {
            (Judgment::Miss, FastLate::Late)
        };
    }

    if delta_from_t0 < -SLIDE_FAST_GL_WINDOW {
        // Early completion never misses in official Sinmai -> always Fast Good
        (Judgment::Good, FastLate::Fast)
    } else if delta_from_t0 < -SLIDE_FAST_CP_WINDOW {
        if is_break {
            let j = if delta_from_t0 >= -SLIDE_FAST_GH_WINDOW {
                Judgment::GreatHigh
            } else if delta_from_t0 >= -SLIDE_FAST_GM_WINDOW {
                Judgment::GreatMid
            } else {
                Judgment::GreatLow
            };
            (j, FastLate::Fast)
        } else {
            (Judgment::GreatHigh, FastLate::Fast)
        }
    } else if delta_from_t0 <= SLIDE_LATE_CP_BASE + ext {
        (Judgment::CriticalPerfect, FastLate::Exact)
    } else if delta_from_t0 <= SLIDE_LATE_GL_BASE + ext {
        if is_break {
            let j = if delta_from_t0 <= SLIDE_LATE_GH_BASE + ext {
                Judgment::GreatHigh
            } else if delta_from_t0 <= SLIDE_LATE_GM_BASE + ext {
                Judgment::GreatMid
            } else {
                Judgment::GreatLow
            };
            (j, FastLate::Late)
        } else {
            (Judgment::GreatHigh, FastLate::Late)
        }
    } else if delta_from_t0 <= SLIDE_GOOD_WINDOW + ext {
        (Judgment::Good, FastLate::Late)
    } else {
        (Judgment::Miss, FastLate::Late)
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CategoryCounts {
    pub critical: u32,
    pub perfect: u32,
    pub great: u32,
    pub good: u32,
    pub miss: u32,
}

impl CategoryCounts {
    pub fn record(&mut self, j: Judgment) {
        match j {
            Judgment::CriticalPerfect => self.critical += 1,
            Judgment::PerfectHigh | Judgment::PerfectLow => self.perfect += 1,
            Judgment::GreatHigh | Judgment::GreatMid | Judgment::GreatLow => self.great += 1,
            Judgment::Good => self.good += 1,
            Judgment::Miss => self.miss += 1,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ScoreSnapshot {
    /// Additive achievement rate (0.0000 ..= 101.0000)
    pub achievement: f64,
    /// Subtractive from 101% (or 100% if no breaks): live theoretical max still reachable
    pub achievement_sub_101: f64,
    /// Subtractive from 100% (base-only ceiling)
    pub achievement_sub_100: f64,
    /// Base portion (0..100)
    pub base_pct: f64,
    /// Break bonus portion (0..1)
    pub break_bonus_pct: f64,
    /// Official rank string (SSS+, SSS, SS+, ..., D)
    pub rank: String,
    /// Clear lamp (AP+, AP, FC+, FC, NONE)
    pub clear_lamp: String,
    /// Current combo & max combo
    pub combo: u32,
    pub max_combo: u32,
    /// DX Score (3/2/1/0 per note) & max DX score & star level (0..5)
    pub dx_score: u32,
    pub max_dx_score: u32,
    pub dx_stars: u8,
    /// Classic Finale raw score
    pub classic_score: u64,
    pub max_classic_score: u64,
    /// Fast / Late counters (non-CP judged hits)
    pub fast_count: u32,
    pub late_count: u32,
    /// Total notes and judged notes
    pub total_notes: u32,
    pub judged_notes: u32,
    /// Total counts
    pub total: CategoryCounts,
    /// Per-note-type breakdown (matching official maimai DX result screen!)
    pub tap: CategoryCounts,
    pub hold: CategoryCounts,
    pub slide: CategoryCounts,
    pub touch: CategoryCounts,
    pub brk: CategoryCounts,
}

#[derive(Debug, Clone)]
pub struct ScoreTracker {
    pub max_base: f64,
    pub earned_base: f64,
    pub lost_base: f64,

    pub break_count: u32,
    pub max_break_bonus: f64,
    pub earned_break_bonus: f64,
    pub lost_break_bonus: f64,

    pub total_notes: u32,
    pub judged_notes: u32,
    pub combo: u32,
    pub max_combo: u32,

    pub dx_score: u32,
    pub max_dx_score: u32,
    pub classic_score: u64,
    pub max_classic_score: u64,

    pub fast_count: u32,
    pub late_count: u32,

    pub total: CategoryCounts,
    pub tap: CategoryCounts,
    pub hold: CategoryCounts,
    pub slide: CategoryCounts,
    pub touch: CategoryCounts,
    pub brk: CategoryCounts,
}

impl ScoreTracker {
    pub fn from_notes(notes: &[ChartNote]) -> Self {
        let mut max_base = 0.0f64;
        let mut break_count = 0u32;
        let mut max_classic = 0u64;

        for n in notes {
            let bw = note_base_weight(n);
            max_base += bw;
            if n.is_break {
                break_count += 1;
                max_classic += 2600;
            } else {
                max_classic += bw as u64;
            }
        }

        let total_notes = notes.len() as u32;
        Self {
            max_base,
            earned_base: 0.0,
            lost_base: 0.0,
            break_count,
            max_break_bonus: (break_count as f64) * 100.0,
            earned_break_bonus: 0.0,
            lost_break_bonus: 0.0,
            total_notes,
            judged_notes: 0,
            combo: 0,
            max_combo: 0,
            dx_score: 0,
            max_dx_score: total_notes * 3,
            classic_score: 0,
            max_classic_score: max_classic,
            fast_count: 0,
            late_count: 0,
            total: CategoryCounts::default(),
            tap: CategoryCounts::default(),
            hold: CategoryCounts::default(),
            slide: CategoryCounts::default(),
            touch: CategoryCounts::default(),
            brk: CategoryCounts::default(),
        }
    }

    pub fn record(&mut self, note: &ChartNote, j: Judgment, fl: FastLate) {
        self.judged_notes += 1;
        self.total.record(j);

        if note.is_break {
            self.brk.record(j);
            let earned_b = j.break_base_points();
            self.earned_base += earned_b;
            self.lost_base += 2500.0 - earned_b;

            let earned_bonus = j.break_bonus_points();
            self.earned_break_bonus += earned_bonus;
            self.lost_break_bonus += 100.0 - earned_bonus;

            self.classic_score += j.break_classic_points();
        } else {
            match note.kind {
                NoteKind::Tap => self.tap.record(j),
                NoteKind::Hold | NoteKind::TouchHold => self.hold.record(j),
                NoteKind::Slide => self.slide.record(j),
                NoteKind::Touch => self.touch.record(j),
            }
            let bw = note_base_weight(note);
            let earned_b = bw * j.normal_base_mult();
            self.earned_base += earned_b;
            self.lost_base += bw - earned_b;
            self.classic_score += earned_b.round() as u64;
        }

        self.dx_score += j.dx_points();

        if j.breaks_combo() {
            self.combo = 0;
        } else {
            self.combo += 1;
            if self.combo > self.max_combo {
                self.max_combo = self.combo;
            }
        }

        if j != Judgment::CriticalPerfect && j != Judgment::Miss {
            match fl {
                FastLate::Fast => self.fast_count += 1,
                FastLate::Late => self.late_count += 1,
                FastLate::Exact => {}
            }
        }
    }

    pub fn snapshot(&self) -> ScoreSnapshot {
        let base_pct = if self.max_base > 0.0 {
            (self.earned_base / self.max_base) * 100.0
        } else {
            0.0
        };
        let break_bonus_pct = if self.max_break_bonus > 0.0 {
            (self.earned_break_bonus / self.max_break_bonus) * 1.0
        } else {
            0.0
        };
        let achievement = base_pct + break_bonus_pct;

        let lost_base_pct = if self.max_base > 0.0 {
            (self.lost_base / self.max_base) * 100.0
        } else {
            0.0
        };
        let lost_bonus_pct = if self.max_break_bonus > 0.0 {
            (self.lost_break_bonus / self.max_break_bonus) * 1.0
        } else {
            0.0
        };
        let ceiling_101 = if self.max_base > 0.0 {
            100.0 + if self.break_count > 0 { 1.0 } else { 0.0 }
        } else {
            0.0
        };
        let achievement_sub_101 = (ceiling_101 - lost_base_pct - lost_bonus_pct).max(0.0);
        let achievement_sub_100 = (100.0 - lost_base_pct - lost_bonus_pct).max(0.0);

        let dx_ratio = if self.max_dx_score > 0 {
            (self.dx_score as f64) / (self.max_dx_score as f64)
        } else {
            0.0
        };
        let dx_stars = if dx_ratio >= 0.97 {
            5
        } else if dx_ratio >= 0.95 {
            4
        } else if dx_ratio >= 0.93 {
            3
        } else if dx_ratio >= 0.90 {
            2
        } else if dx_ratio >= 0.85 {
            1
        } else {
            0
        };

        let clear_lamp = if self.total_notes > 0 && self.judged_notes == self.total_notes {
            if self.total.miss == 0
                && self.total.good == 0
                && self.total.great == 0
                && self.total.perfect == 0
            {
                "AP+"
            } else if self.total.miss == 0 && self.total.good == 0 && self.total.great == 0 {
                "AP"
            } else if self.total.miss == 0 && self.total.good == 0 {
                "FC+"
            } else if self.total.miss == 0 {
                "FC"
            } else {
                "CLEAR"
            }
        } else if self.total.miss == 0 && self.judged_notes > 0 {
            if self.total.good == 0 && self.total.great == 0 && self.total.perfect == 0 {
                "AP+"
            } else if self.total.good == 0 && self.total.great == 0 {
                "AP"
            } else if self.total.good == 0 {
                "FC+"
            } else {
                "FC"
            }
        } else {
            "NONE"
        };

        ScoreSnapshot {
            achievement,
            achievement_sub_101,
            achievement_sub_100,
            base_pct,
            break_bonus_pct,
            rank: achievement_to_rank(achievement).to_string(),
            clear_lamp: clear_lamp.to_string(),
            combo: self.combo,
            max_combo: self.max_combo,
            dx_score: self.dx_score,
            max_dx_score: self.max_dx_score,
            dx_stars,
            classic_score: self.classic_score,
            max_classic_score: self.max_classic_score,
            fast_count: self.fast_count,
            late_count: self.late_count,
            total_notes: self.total_notes,
            judged_notes: self.judged_notes,
            total: self.total.clone(),
            tap: self.tap.clone(),
            hold: self.hold.clone(),
            slide: self.slide.clone(),
            touch: self.touch.clone(),
            brk: self.brk.clone(),
        }
    }
}

pub fn note_base_weight(note: &ChartNote) -> f64 {
    if note.is_break {
        2500.0
    } else {
        match note.kind {
            NoteKind::Tap | NoteKind::Touch => 500.0,
            NoteKind::Hold | NoteKind::TouchHold => 1000.0,
            NoteKind::Slide => 1500.0,
        }
    }
}

pub fn achievement_to_rank(ach: f64) -> &'static str {
    if ach >= 100.5 {
        "SSS+"
    } else if ach >= 100.0 {
        "SSS"
    } else if ach >= 99.5 {
        "SS+"
    } else if ach >= 99.0 {
        "SS"
    } else if ach >= 98.0 {
        "S+"
    } else if ach >= 97.0 {
        "S"
    } else if ach >= 94.0 {
        "AAA"
    } else if ach >= 90.0 {
        "AA"
    } else if ach >= 80.0 {
        "A"
    } else if ach >= 75.0 {
        "BBB"
    } else if ach >= 70.0 {
        "BB"
    } else if ach >= 60.0 {
        "B"
    } else if ach >= 50.0 {
        "C"
    } else {
        "D"
    }
}
