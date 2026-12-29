use serde::{Deserialize, Serialize};
use std::f32::consts::{FRAC_PI_2, FRAC_PI_4, PI, TAU};

/// Total logical touch sensors:
/// 0..8   : A1..A8 (outer ring, aligned with buttons 1..8)
/// 8..16  : B1..B8 (inner ring, aligned with buttons 1..8)
/// 16     : C      (center circle)
/// 17..25 : D1..D8 (outer ring, between buttons: D1 at 12 o'clock)
/// 25..33 : E1..E8 (mid ring, between buttons: E1 at 12 o'clock)
pub const SENSOR_COUNT: usize = 33;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Point2 {
    pub x: f32,
    pub y: f32,
}

impl Point2 {
    pub const fn new(x: f32, y: f32) -> Self {
        Self { x, y }
    }

    pub fn lerp(self, other: Self, t: f32) -> Self {
        Self {
            x: self.x + (other.x - self.x) * t,
            y: self.y + (other.y - self.y) * t,
        }
    }

    pub fn dist(self, other: Self) -> f32 {
        (self.x - other.x).hypot(self.y - other.y)
    }

    pub fn dist_sq(self, other: Self) -> f32 {
        let dx = self.x - other.x;
        let dy = self.y - other.y;
        dx * dx + dy * dy
    }
}

/// Angle in radians (Canvas2D convention: 0 = right, +PI/2 = down, -PI/2 = top)
/// for button index `btn` in 0..8 (simai 1..8).
pub fn button_angle(btn: u8) -> f32 {
    -FRAC_PI_2 + ((btn % 8) as f32 + 0.5) * FRAC_PI_4
}

/// Unit-circle position on the judgment ring (r = 1.0) for button `btn` (0..8).
pub fn button_pos(btn: u8) -> Point2 {
    let a = button_angle(btn);
    Point2::new(a.cos(), a.sin())
}

/// Mirror button index horizontally (left <-> right: 1<->8, 2<->7, 3<->6, 4<->5).
pub fn mirror_button_h(btn: u8) -> u8 {
    7 - (btn % 8)
}

/// Mirror button index vertically (top <-> bottom: 1<->4, 2<->3, 5<->8, 6<->7).
pub fn mirror_button_v(btn: u8) -> u8 {
    match btn % 8 {
        0 => 3,
        1 => 2,
        2 => 1,
        3 => 0,
        4 => 7,
        5 => 6,
        6 => 5,
        _ => 4,
    }
}

/// Touch zone identifier matching simai syntax (A1..A8, B1..B8, C, D1..D8, E1..E8).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct TouchZone {
    /// Sensor index in 0..33
    pub sensor: u8,
}

impl TouchZone {
    pub fn from_group_index(group: char, index_1based: u8) -> Option<Self> {
        let g = group.to_ascii_uppercase();
        if g == 'C' {
            return Some(Self { sensor: 16 });
        }
        if !(1..=8).contains(&index_1based) {
            return None;
        }
        let i = index_1based - 1;
        let sensor = match g {
            'A' => i,
            'B' => 8 + i,
            'D' => 17 + i,
            'E' => 25 + i,
            _ => return None,
        };
        Some(Self { sensor })
    }

    pub fn name(self) -> &'static str {
        const NAMES: [&str; SENSOR_COUNT] = [
            "A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8",
            "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8",
            "C",
            "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8",
            "E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8",
        ];
        NAMES.get(self.sensor as usize).copied().unwrap_or("C")
    }

    pub fn pos(self) -> Point2 {
        sensor_pos(self.sensor)
    }

    pub fn mirror_h(self) -> Self {
        let s = self.sensor;
        let mapped = if s < 8 {
            mirror_button_h(s)
        } else if s < 16 {
            8 + mirror_button_h(s - 8)
        } else if s == 16 {
            16
        } else if s < 25 {
            // D1 (0) stays D1, D5 (4) stays D5, D2(1)<->D8(7), D3(2)<->D7(6), D4(3)<->D6(5)
            let d = s - 17;
            17 + ((8 - d) % 8)
        } else {
            let e = s - 25;
            25 + ((8 - e) % 8)
        };
        Self { sensor: mapped }
    }

    pub fn mirror_v(self) -> Self {
        let s = self.sensor;
        let mapped = if s < 8 {
            mirror_button_v(s)
        } else if s < 16 {
            8 + mirror_button_v(s - 8)
        } else if s == 16 {
            16
        } else if s < 25 {
            // D1(0)<->D5(4), D2(1)<->D4(3), D3(2) stays, D6(5)<->D8(7), D7(6) stays
            let d = s - 17;
            let mv = match d {
                0 => 4,
                1 => 3,
                2 => 2,
                3 => 1,
                4 => 0,
                5 => 7,
                6 => 6,
                _ => 5,
            };
            17 + mv
        } else {
            let e = s - 25;
            let mv = match e {
                0 => 4,
                1 => 3,
                2 => 2,
                3 => 1,
                4 => 0,
                5 => 7,
                6 => 6,
                _ => 5,
            };
            25 + mv
        };
        Self { sensor: mapped }
    }
}

/// Center position of sensor `sensor` (0..33) in normalized screen coordinates.
pub fn sensor_pos(sensor: u8) -> Point2 {
    if sensor < 8 {
        // A1..A8
        let a = button_angle(sensor);
        Point2::new(a.cos() * 0.84, a.sin() * 0.84)
    } else if sensor < 16 {
        // B1..B8
        let a = button_angle(sensor - 8);
        Point2::new(a.cos() * 0.45, a.sin() * 0.45)
    } else if sensor == 16 {
        // C
        Point2::new(0.0, 0.0)
    } else if sensor < 25 {
        // D1..D8 (D1 at 12 o'clock = -PI/2)
        let i = sensor - 17;
        let a = -FRAC_PI_2 + (i as f32) * FRAC_PI_4;
        Point2::new(a.cos() * 0.86, a.sin() * 0.86)
    } else {
        // E1..E8 (E1 at 12 o'clock = -PI/2)
        let i = sensor - 25;
        let a = -FRAC_PI_2 + (i as f32) * FRAC_PI_4;
        Point2::new(a.cos() * 0.61, a.sin() * 0.61)
    }
}

/// Squared distance from point `p` to line segment `[a, b]`.
pub fn dist_point_to_segment_sq(p: Point2, a: Point2, b: Point2) -> f32 {
    let abx = b.x - a.x;
    let aby = b.y - a.y;
    let ab_len_sq = abx * abx + aby * aby;
    if ab_len_sq <= 1e-8 {
        return p.dist_sq(a);
    }
    let t = (((p.x - a.x) * abx + (p.y - a.y) * aby) / ab_len_sq).clamp(0.0, 1.0);
    let proj = Point2::new(a.x + abx * t, a.y + aby * t);
    p.dist_sq(proj)
}

/// Evaluates inner-screen ITO capacitive sensors (bits 0..33) for a finger at `(x, y)`.
/// Strictly bounded to the inner glass screen (`r <= 1.08`), so pressing physical outer bezel
/// buttons (`r >= 1.12`) never accidentally triggers inner `A`/`D` Touch notes!
pub fn hit_test_inner_sensors(x: f32, y: f32, finger_radius: f32) -> u64 {
    let r = x.hypot(y);
    if r > 1.08 {
        return 0;
    }

    let mut mask: u64 = 0;

    // 1. Primary exact geometric sector matching the drawn 33 ITO polygons:
    if r <= 0.27 {
        mask |= 1u64 << 16; // C
    } else if r <= 0.62 {
        let cw = (y.atan2(x) + FRAC_PI_2).rem_euclid(TAU);
        let b_idx = ((cw / FRAC_PI_4).floor() as u8) % 8;
        mask |= 1u64 << (8 + b_idx); // B1..B8
        // Check E1..E8 diamonds near r ~ 0.62 between buttons
        if r >= 0.49 {
            let e_idx = (((cw + FRAC_PI_4 * 0.5).rem_euclid(TAU) / FRAC_PI_4).floor() as u8) % 8;
            let ep = sensor_pos(25 + e_idx);
            if (x - ep.x).powi(2) + (y - ep.y).powi(2) <= (0.14 + finger_radius).powi(2) {
                mask |= 1u64 << (25 + e_idx);
            }
        }
    } else {
        // Outer screen ring (0.62..1.08): A1..A8 sectors + D1..D8 boundary wedges
        let cw = (y.atan2(x) + FRAC_PI_2).rem_euclid(TAU);
        let sector_f = cw / FRAC_PI_4;
        let a_idx = (sector_f.floor() as u8) % 8;
        let frac = sector_f - sector_f.floor(); // 0..1 within the 45 deg button sector
        // Narrow wedge near sector boundary (< 0.17 or > 0.83) activates D-sensor between buttons
        if frac < 0.17 {
            mask |= 1u64 << (17 + a_idx); // D1..D8
        } else if frac > 0.83 {
            mask |= 1u64 << (17 + ((a_idx + 1) % 8));
        } else {
            mask |= 1u64 << a_idx; // A1..A8
        }
    }

    // 2. Capacitive finger-contact spread across immediately adjacent sensors
    let r_sensor = (0.13 + finger_radius).powi(2);
    let r_center = (0.23 + finger_radius).powi(2);
    for s in 0..SENSOR_COUNT as u8 {
        let p = sensor_pos(s);
        let d2 = (x - p.x).powi(2) + (y - p.y).powi(2);
        let thresh = if s == 16 { r_center } else { r_sensor };
        if d2 <= thresh {
            mask |= 1u64 << s;
        }
    }

    mask
}

/// Evaluates which outer button sector `0..8` a point `(x, y)` lies in, returning `Some(btn)`
/// when `r` is in `[min_r, max_r]`.
pub fn button_sector_at(x: f32, y: f32, min_r: f32, max_r: f32) -> Option<u8> {
    let r = x.hypot(y);
    if r < min_r || r > max_r {
        return None;
    }
    let cw = (y.atan2(x) + FRAC_PI_2).rem_euclid(TAU);
    Some(((cw / FRAC_PI_4).floor() as u8) % 8)
}

/// Combined legacy helper (used in unit tests): evaluates inner sensors + outer button bitmask.
pub fn hit_test_point(x: f32, y: f32, finger_radius: f32) -> u64 {
    let mut mask = hit_test_inner_sensors(x, y, finger_radius);
    if let Some(btn) = button_sector_at(x, y, 0.56, 2.25) {
        mask |= 1u64 << (33 + btn);
    }
    mask
}

/// Slide shape variants from simai specification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SlideShape {
    /// `-` straight line
    Straight,
    /// `^` shortest arc along ring
    ArcShort,
    /// `<` simai left-arc (CCW from 1,2,7,8; CW from 3,4,5,6)
    ArcLeft,
    /// `>` simai right-arc (CW from 1,2,7,8; CCW from 3,4,5,6)
    ArcRight,
    /// `v` straight through center
    CenterV,
    /// `V` grand V through intermediate ring button `mid_btn`
    GrandV,
    /// `p` inner CCW loop
    LoopCCW,
    /// `q` inner CW loop
    LoopCW,
    /// `pp` grand CCW loop
    GrandLoopCCW,
    /// `qq` grand CW loop
    GrandLoopCW,
    /// `s` thunderbolt S
    ThunderS,
    /// `z` thunderbolt Z
    ThunderZ,
    /// `w` WiFi fan (3-lane fan to opposite 3 buttons)
    Wifi,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SlideSegment {
    pub shape: SlideShape,
    pub start_btn: u8,
    pub end_btn: u8,
    /// Only used by `GrandV` (`V`).
    pub mid_btn: Option<u8>,
}

impl SlideSegment {
    pub fn mirror_h(self) -> Self {
        let shape = match self.shape {
            SlideShape::ArcLeft => SlideShape::ArcRight,
            SlideShape::ArcRight => SlideShape::ArcLeft,
            SlideShape::LoopCCW => SlideShape::LoopCW,
            SlideShape::LoopCW => SlideShape::LoopCCW,
            SlideShape::GrandLoopCCW => SlideShape::GrandLoopCW,
            SlideShape::GrandLoopCW => SlideShape::GrandLoopCCW,
            SlideShape::ThunderS => SlideShape::ThunderZ,
            SlideShape::ThunderZ => SlideShape::ThunderS,
            other => other,
        };
        Self {
            shape,
            start_btn: mirror_button_h(self.start_btn),
            end_btn: mirror_button_h(self.end_btn),
            mid_btn: self.mid_btn.map(mirror_button_h),
        }
    }

    pub fn mirror_v(self) -> Self {
        let shape = match self.shape {
            // Notice: `<` and `>` flip top/bottom halves, which naturally reverses CW/CCW
            // in simai! Wait: vertically mirroring a CW arc makes it a CCW arc.
            // Because top buttons (0,1,6,7) map to bottom buttons (3,2,5,4), keeping ArcLeft/ArcRight
            // actually flips CW<->CCW automatically!
            SlideShape::ArcLeft => SlideShape::ArcLeft,
            SlideShape::ArcRight => SlideShape::ArcRight,
            SlideShape::LoopCCW => SlideShape::LoopCW,
            SlideShape::LoopCW => SlideShape::LoopCCW,
            SlideShape::GrandLoopCCW => SlideShape::GrandLoopCW,
            SlideShape::GrandLoopCW => SlideShape::GrandLoopCCW,
            SlideShape::ThunderS => SlideShape::ThunderZ,
            SlideShape::ThunderZ => SlideShape::ThunderS,
            other => other,
        };
        Self {
            shape,
            start_btn: mirror_button_v(self.start_btn),
            end_btn: mirror_button_v(self.end_btn),
            mid_btn: self.mid_btn.map(mirror_button_v),
        }
    }
}

/// Precomputed smooth polyline for a slide track (or primary lane of WiFi) with arc-length lookup.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlidePath {
    /// Sampled points along the track
    pub points: Vec<Point2>,
    /// Cumulative arc length at each point (same len as `points`)
    pub cum_lengths: Vec<f32>,
    /// Total arc length
    pub total_length: f32,
    /// For WiFi slides, the two outer fan tracks (left and right lanes)
    pub wifi_side_lanes: Option<(Vec<Point2>, Vec<Point2>)>,
    /// Ordered checkpoint points that the player's finger sweeps through
    pub checkpoints: Vec<Point2>,
}

impl SlidePath {
    pub fn build(segments: &[SlideSegment]) -> Self {
        let mut points: Vec<Point2> = Vec::new();
        let mut wifi_side_lanes = None;

        for (seg_idx, seg) in segments.iter().enumerate() {
            let seg_pts = sample_segment(*seg);
            if seg.shape == SlideShape::Wifi {
                let p0 = button_pos(seg.start_btn);
                let left_end = button_pos((seg.end_btn + 7) % 8);
                let right_end = button_pos((seg.end_btn + 1) % 8);
                let lane_l = sample_line(p0, left_end, 16);
                let lane_r = sample_line(p0, right_end, 16);
                wifi_side_lanes = Some((lane_l, lane_r));
            }
            if seg_idx > 0 && !points.is_empty() && !seg_pts.is_empty() {
                points.extend_from_slice(&seg_pts[1..]);
            } else {
                points.extend_from_slice(&seg_pts);
            }
        }

        if points.len() < 2 {
            let p0 = segments
                .first()
                .map(|s| button_pos(s.start_btn))
                .unwrap_or(Point2::new(0.0, -1.0));
            let p1 = segments
                .last()
                .map(|s| button_pos(s.end_btn))
                .unwrap_or(Point2::new(0.0, 1.0));
            points = vec![p0, p1];
        }

        let mut cum_lengths = Vec::with_capacity(points.len());
        let mut total = 0.0f32;
        cum_lengths.push(0.0);
        for i in 1..points.len() {
            total += points[i - 1].dist(points[i]);
            cum_lengths.push(total);
        }

        let mut path = Self {
            points,
            cum_lengths,
            total_length: total.max(1e-4),
            wifi_side_lanes,
            checkpoints: Vec::new(),
        };

        // Generate evenly spaced checkpoints along the slide path (4 to 9 checkpoints depending on length)
        let cp_count = ((path.total_length / 0.42).round() as usize).clamp(4, 10);
        let mut checkpoints = Vec::with_capacity(cp_count);
        for i in 0..cp_count {
            let t = if cp_count <= 1 {
                1.0
            } else {
                (i as f32) / ((cp_count - 1) as f32)
            };
            // Start first checkpoint slightly after head (0.06) and end at final target (1.0)
            let u = 0.06 + t * 0.94;
            let (pt, _) = path.sample_at(u);
            checkpoints.push(pt);
        }
        path.checkpoints = checkpoints;
        path
    }

    /// Evaluates `(position, tangent_angle_rad)` at normalized progress `u` in `0.0..=1.0`.
    pub fn sample_at(&self, u: f32) -> (Point2, f32) {
        let u = u.clamp(0.0, 1.0);
        let target = u * self.total_length;

        // Binary search in cum_lengths
        let idx = match self
            .cum_lengths
            .binary_search_by(|v| v.partial_cmp(&target).unwrap_or(std::cmp::Ordering::Equal))
        {
            Ok(i) => i.min(self.points.len().saturating_sub(2)),
            Err(i) => i.saturating_sub(1).min(self.points.len().saturating_sub(2)),
        };

        let l0 = self.cum_lengths[idx];
        let l1 = self.cum_lengths[idx + 1];
        let span = (l1 - l0).max(1e-6);
        let local_t = ((target - l0) / span).clamp(0.0, 1.0);
        let p0 = self.points[idx];
        let p1 = self.points[idx + 1];
        let pos = p0.lerp(p1, local_t);
        let angle = (p1.y - p0.y).atan2(p1.x - p0.x);
        (pos, angle)
    }
}

fn sample_line(a: Point2, b: Point2, steps: usize) -> Vec<Point2> {
    (0..=steps)
        .map(|i| a.lerp(b, i as f32 / steps as f32))
        .collect()
}

fn sample_arc(start_angle: f32, delta_angle: f32, radius: f32, center: Point2, steps: usize) -> Vec<Point2> {
    (0..=steps)
        .map(|i| {
            let a = start_angle + delta_angle * (i as f32 / steps as f32);
            Point2::new(center.x + a.cos() * radius, center.y + a.sin() * radius)
        })
        .collect()
}

fn is_top_half(btn: u8) -> bool {
    matches!(btn % 8, 0 | 1 | 6 | 7)
}

fn sample_segment(seg: SlideSegment) -> Vec<Point2> {
    let p_start = button_pos(seg.start_btn);
    let p_end = button_pos(seg.end_btn);
    let a_start = button_angle(seg.start_btn);
    let a_end = button_angle(seg.end_btn);

    match seg.shape {
        SlideShape::Straight | SlideShape::Wifi => sample_line(p_start, p_end, 20),
        SlideShape::CenterV => {
            let mut pts = sample_line(p_start, Point2::new(0.0, 0.0), 12);
            let leg2 = sample_line(Point2::new(0.0, 0.0), p_end, 12);
            pts.extend_from_slice(&leg2[1..]);
            pts
        }
        SlideShape::GrandV => {
            let mid = seg.mid_btn.unwrap_or((seg.start_btn + 2) % 8);
            let p_mid = button_pos(mid);
            let mut pts = sample_line(p_start, p_mid, 14);
            let leg2 = sample_line(p_mid, p_end, 14);
            pts.extend_from_slice(&leg2[1..]);
            pts
        }
        SlideShape::ArcShort => {
            let mut diff = (a_end - a_start).rem_euclid(TAU);
            if diff > PI {
                diff -= TAU;
            }
            if diff.abs() < 1e-4 {
                diff = TAU;
            }
            let steps = ((diff.abs() / FRAC_PI_4).ceil() as usize * 6).max(12);
            sample_arc(a_start, diff, 1.0, Point2::new(0.0, 0.0), steps)
        }
        SlideShape::ArcLeft | SlideShape::ArcRight => {
            // Simai convention:
            // `<` from top half (1,2,7,8) -> CCW (-); from bottom half (3,4,5,6) -> CW (+)
            // `>` from top half (1,2,7,8) -> CW (+); from bottom half (3,4,5,6) -> CCW (-)
            let ccw = match seg.shape {
                SlideShape::ArcLeft => is_top_half(seg.start_btn),
                SlideShape::ArcRight => !is_top_half(seg.start_btn),
                _ => false,
            };
            let delta = if ccw {
                let mut d = (a_end - a_start).rem_euclid(TAU);
                if d < 1e-4 {
                    d = TAU;
                }
                d - TAU // negative = CCW in Canvas2D (+y down)
            } else {
                let mut d = (a_end - a_start).rem_euclid(TAU);
                if d < 1e-4 {
                    d = TAU;
                }
                d // positive = CW in Canvas2D
            };
            let steps = ((delta.abs() / FRAC_PI_4).ceil() as usize * 6).max(16);
            sample_arc(a_start, delta, 1.0, Point2::new(0.0, 0.0), steps)
        }
        SlideShape::LoopCCW | SlideShape::LoopCW => {
            // Smooth inner loop (r = 0.44): tangent entry -> inner arc -> tangent exit
            let r_inner = 0.44f32;
            let ccw = seg.shape == SlideShape::LoopCCW;
            let tangent_offset = (r_inner / 1.0f32).acos(); // angle from point to tangent point
            let a_in = if ccw {
                a_start + tangent_offset
            } else {
                a_start - tangent_offset
            };
            let a_out = if ccw {
                a_end - tangent_offset
            } else {
                a_end + tangent_offset
            };
            let p_in = Point2::new(a_in.cos() * r_inner, a_in.sin() * r_inner);
            let mut delta = if ccw {
                let mut d = (a_out - a_in).rem_euclid(TAU);
                if d < 0.2 {
                    d += TAU;
                }
                d - TAU
            } else {
                let mut d = (a_out - a_in).rem_euclid(TAU);
                if d < 0.2 {
                    d += TAU;
                }
                d
            };
            // Ensure full graceful loop when start == end
            if seg.start_btn == seg.end_btn {
                delta = if ccw { -TAU * 0.85 } else { TAU * 0.85 };
            }
            let mut pts = sample_line(p_start, p_in, 10);
            let arc_steps = ((delta.abs() / FRAC_PI_4).ceil() as usize * 6).max(16);
            let arc = sample_arc(a_in, delta, r_inner, Point2::new(0.0, 0.0), arc_steps);
            pts.extend_from_slice(&arc[1..]);
            let p_arc_end = *pts.last().unwrap_or(&p_in);
            let exit = sample_line(p_arc_end, p_end, 10);
            pts.extend_from_slice(&exit[1..]);
            pts
        }
        SlideShape::GrandLoopCCW | SlideShape::GrandLoopCW => {
            // Large off-center circle loop (pp / qq)
            let ccw = seg.shape == SlideShape::GrandLoopCCW;
            let c_angle = a_start + if ccw { -FRAC_PI_4 } else { FRAC_PI_4 };
            let center = Point2::new(c_angle.cos() * 0.30, c_angle.sin() * 0.30);
            let r_loop = 0.62f32;
            let a_in = (p_start.y - center.y).atan2(p_start.x - center.x);
            let a_out = (p_end.y - center.y).atan2(p_end.x - center.x);
            let mut delta = if ccw {
                let mut d = (a_out - a_in).rem_euclid(TAU);
                if d < 0.35 {
                    d += TAU;
                }
                d - TAU
            } else {
                let mut d = (a_out - a_in).rem_euclid(TAU);
                if d < 0.35 {
                    d += TAU;
                }
                d
            };
            if seg.start_btn == seg.end_btn {
                delta = if ccw { -TAU * 0.92 } else { TAU * 0.92 };
            }
            let p_in = Point2::new(center.x + a_in.cos() * r_loop, center.y + a_in.sin() * r_loop);
            let mut pts = sample_line(p_start, p_in, 6);
            let arc_steps = ((delta.abs() / FRAC_PI_4).ceil() as usize * 6).max(20);
            let arc = sample_arc(a_in, delta, r_loop, center, arc_steps);
            pts.extend_from_slice(&arc[1..]);
            let p_arc_end = *pts.last().unwrap_or(&p_in);
            let exit = sample_line(p_arc_end, p_end, 6);
            pts.extend_from_slice(&exit[1..]);
            pts
        }
        SlideShape::ThunderS | SlideShape::ThunderZ => {
            // Thunderbolt S/Z: 3-segment zigzag across the center
            let dir_x = p_end.x - p_start.x;
            let dir_y = p_end.y - p_start.y;
            let len = dir_x.hypot(dir_y).max(1e-4);
            let ux = dir_x / len;
            let uy = dir_y / len;
            // Perpendicular vector
            let sign = if seg.shape == SlideShape::ThunderS { 1.0 } else { -1.0 };
            let px = -uy * sign;
            let py = ux * sign;
            let mid1 = Point2::new(
                p_start.x + ux * (len * 0.34) + px * 0.36,
                p_start.y + uy * (len * 0.34) + py * 0.36,
            );
            let mid2 = Point2::new(
                p_start.x + ux * (len * 0.66) - px * 0.36,
                p_start.y + uy * (len * 0.66) - py * 0.36,
            );
            let mut pts = sample_line(p_start, mid1, 10);
            let l2 = sample_line(mid1, mid2, 10);
            let l3 = sample_line(mid2, p_end, 10);
            pts.extend_from_slice(&l2[1..]);
            pts.extend_from_slice(&l3[1..]);
            pts
        }
    }
}
