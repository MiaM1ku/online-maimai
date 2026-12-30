use serde::{Deserialize, Serialize};
use std::f32::consts::{FRAC_PI_2, FRAC_PI_4, FRAC_PI_8, PI, TAU};

/// Total logical touch sensors:
/// 0..8   : A1..A8 (outer ring, aligned with buttons 1..8)
/// 8..16  : B1..B8 (inner ring, aligned with buttons 1..8)
/// 16     : C      (center octagon, logical union of physical C1 and C2)
/// 17..25 : D1..D8 (outer ring, between buttons: D1 at 12 o'clock)
/// 25..33 : E1..E8 (mid ring, between buttons: E1 at 12 o'clock)
pub const SENSOR_COUNT: usize = 33;

/// Official SDGB_160 base ITO polygons (`MouseTouchPanel`) in normalized Canvas2D coordinates
/// (`+X` right, `+Y` down, judgment ring radius `R = 480 px = 1.0`).
/// Base polygons correspond to index 0 (`A1`, `B1`, `D1`, `E1`) and are rotated CW by `i * 45°`.
pub const BASE_POLY_A1: [(f32, f32); 8] = [
    (0.1710, -1.1053),
    (0.3488, -1.0610),
    (0.5028, -0.9972),
    (0.6598, -0.9028),
    (0.4251, -0.5919),
    (0.3288, -0.5935),
    (0.1863, -0.6525),
    (0.1171, -0.7195),
];

pub const BASE_POLY_B1: [(f32, f32); 7] = [
    (0.1272, -0.5794),
    (0.3197, -0.4997),
    (0.3195, -0.3441),
    (0.2672, -0.2914),
    (0.1206, -0.2912),
    (0.0170, -0.3950),
    (0.0173, -0.4693),
];

/// Logical union octagon of official `C1` (right half) and `C2` (left half), radial range `0..0.2291 R`.
pub const BASE_POLY_C: [(f32, f32); 8] = [
    (-0.0886, -0.2100),
    (0.0886, -0.2100),
    (0.2115, -0.0871),
    (0.2115, 0.0879),
    (0.0886, 0.2108),
    (-0.0886, 0.2108),
    (-0.2115, 0.0879),
    (-0.2115, -0.0871),
];

pub const BASE_POLY_D1: [(f32, f32); 6] = [
    (-0.1375, -1.1106),
    (0.0, -1.1189),
    (0.1375, -1.1106),
    (0.0875, -0.7522),
    (0.0, -0.8293),
    (-0.0875, -0.7522),
];

pub const BASE_POLY_E1: [(f32, f32); 4] = [
    (0.0, -0.7931),
    (0.1473, -0.6458),
    (0.0, -0.4985),
    (-0.1473, -0.6458),
];

/// Official SDGB_160 `p`/`q` inner circle radius: `sin(pi/8) = 0.38268343` (`183.73 / 480`).
pub const INNER_LOOP_RADIUS: f32 = 0.382_683_43;

/// Official SDGB_160 `pp`/`qq` off-center grand circle center distance: `220 / 480`.
pub const GRAND_LOOP_CENTER_DIST: f32 = 220.0 / 480.0;

/// Official SDGB_160 `pp`/`qq` off-center grand circle radius: `223 / 480`.
pub const GRAND_LOOP_RADIUS: f32 = 223.0 / 480.0;

/// Official SDGB_160 `s`/`z` thunderbolt inner vertex radius: `tan(pi/8) = sqrt(2) - 1 = 0.41421356`.
pub const THUNDER_VERTEX_RADIUS: f32 = 0.414_213_56;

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

    /// Rotates point clockwise in Canvas2D (`+Y` down) by `angle_rad`.
    pub fn rotate_cw(self, angle_rad: f32) -> Self {
        let (s, c) = angle_rad.sin_cos();
        Self {
            x: self.x * c - self.y * s,
            y: self.x * s + self.y * c,
        }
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

/// Official SDGB_160 `TouchStartPosY` visual center position of sensor `sensor` (0..33)
/// in normalized screen coordinates (`R = 480 px = 1.0`):
/// - C: 0.0000 R (0 px)
/// - B: 0.4583 R (220 px)
/// - E: 0.6458 R (310 px)
/// - A: 0.8333 R (400 px)
/// - D: 0.8542 R (410 px)
pub fn sensor_pos(sensor: u8) -> Point2 {
    if sensor < 8 {
        let a = button_angle(sensor);
        const R_A: f32 = 400.0 / 480.0;
        Point2::new(a.cos() * R_A, a.sin() * R_A)
    } else if sensor < 16 {
        let a = button_angle(sensor - 8);
        const R_B: f32 = 220.0 / 480.0;
        Point2::new(a.cos() * R_B, a.sin() * R_B)
    } else if sensor == 16 {
        Point2::new(0.0, 0.0)
    } else if sensor < 25 {
        let i = sensor - 17;
        let a = -FRAC_PI_2 + (i as f32) * FRAC_PI_4;
        const R_D: f32 = 410.0 / 480.0;
        Point2::new(a.cos() * R_D, a.sin() * R_D)
    } else {
        let i = sensor - 25;
        let a = -FRAC_PI_2 + (i as f32) * FRAC_PI_4;
        const R_E: f32 = 310.0 / 480.0;
        Point2::new(a.cos() * R_E, a.sin() * R_E)
    }
}

/// Returns the exact SDGB_160 `MouseTouchPanel` polygon vertices for sensor `sensor` (0..33).
pub fn sensor_polygon(sensor: u8) -> Vec<Point2> {
    if sensor < 8 {
        let rot = (sensor as f32) * FRAC_PI_4;
        BASE_POLY_A1
            .iter()
            .map(|&(x, y)| Point2::new(x, y).rotate_cw(rot))
            .collect()
    } else if sensor < 16 {
        let rot = ((sensor - 8) as f32) * FRAC_PI_4;
        BASE_POLY_B1
            .iter()
            .map(|&(x, y)| Point2::new(x, y).rotate_cw(rot))
            .collect()
    } else if sensor == 16 {
        BASE_POLY_C.iter().map(|&(x, y)| Point2::new(x, y)).collect()
    } else if sensor < 25 {
        let rot = ((sensor - 17) as f32) * FRAC_PI_4;
        BASE_POLY_D1
            .iter()
            .map(|&(x, y)| Point2::new(x, y).rotate_cw(rot))
            .collect()
    } else if (sensor as usize) < SENSOR_COUNT {
        let rot = ((sensor - 25) as f32) * FRAC_PI_4;
        BASE_POLY_E1
            .iter()
            .map(|&(x, y)| Point2::new(x, y).rotate_cw(rot))
            .collect()
    } else {
        Vec::new()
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

/// Ray-casting point-in-polygon test against a closed vertex ring `poly`.
fn point_in_poly_slice(p: Point2, poly: &[(f32, f32)], rot: f32) -> bool {
    // Instead of rotating every polygon vertex, inverse-rotate the query point by `-rot`!
    let q = if rot.abs() > 1e-6 {
        p.rotate_cw(-rot)
    } else {
        p
    };
    let n = poly.len();
    let mut inside = false;
    let mut j = n - 1;
    for i in 0..n {
        let (xi, yi) = poly[i];
        let (xj, yj) = poly[j];
        let intersect = ((yi > q.y) != (yj > q.y))
            && (q.x < (xj - xi) * (q.y - yi) / ((yj - yi) + 1e-12) + xi);
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// Checks if point `p` is inside polygon `poly` (rotated CW by `rot`) OR within `radius_sq`
/// of any polygon edge (for capacitive finger-pad contact spread).
fn hit_test_rotated_poly(p: Point2, poly: &[(f32, f32)], rot: f32, radius_sq: f32) -> bool {
    let q = if rot.abs() > 1e-6 {
        p.rotate_cw(-rot)
    } else {
        p
    };
    let n = poly.len();
    // 1. Exact point-in-polygon test
    let mut inside = false;
    let mut j = n - 1;
    for i in 0..n {
        let (xi, yi) = poly[i];
        let (xj, yj) = poly[j];
        let intersect = ((yi > q.y) != (yj > q.y))
            && (q.x < (xj - xi) * (q.y - yi) / ((yj - yi) + 1e-12) + xi);
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    if inside {
        return true;
    }
    if radius_sq <= 0.0 {
        return false;
    }
    // 2. Capacitive finger contact margin to polygon boundary
    let mut prev = Point2::new(poly[n - 1].0, poly[n - 1].1);
    for &(vx, vy) in poly {
        let curr = Point2::new(vx, vy);
        if dist_point_to_segment_sq(q, prev, curr) <= radius_sq {
            return true;
        }
        prev = curr;
    }
    false
}

/// Evaluates inner-screen ITO capacitive sensors (bits 0..33) for a finger at `(x, y)`
/// using the exact official SDGB_160 `MouseTouchPanel` polygons.
/// Strictly bounded to the inner glass screen (`r <= 1.12`), so pressing physical outer bezel
/// buttons (`r >= 1.138`) never accidentally triggers inner `A`/`D` Touch notes!
pub fn hit_test_inner_sensors(x: f32, y: f32, finger_radius: f32) -> u64 {
    let r = x.hypot(y);
    if r > 1.12 {
        return 0;
    }

    let p = Point2::new(x, y);
    let fr = finger_radius.max(0.0);
    let r_sq = fr * fr;
    let mut mask: u64 = 0;

    // C (bit 16): radial 0 .. 0.2291 R
    if r <= 0.235 + fr && hit_test_rotated_poly(p, &BASE_POLY_C, 0.0, r_sq) {
        mask |= 1u64 << 16;
    }

    // B1..B8 (bits 8..16): radial 0.3152 .. 0.5932 R
    if r >= (0.310 - fr).max(0.0) && r <= 0.600 + fr {
        for i in 0..8u8 {
            if hit_test_rotated_poly(p, &BASE_POLY_B1, (i as f32) * FRAC_PI_4, r_sq) {
                mask |= 1u64 << (8 + i);
            }
        }
    }

    // E1..E8 (bits 25..33): radial 0.4985 .. 0.7931 R
    if r >= (0.495 - fr).max(0.0) && r <= 0.798 + fr {
        for i in 0..8u8 {
            if hit_test_rotated_poly(p, &BASE_POLY_E1, (i as f32) * FRAC_PI_4, r_sq) {
                mask |= 1u64 << (25 + i);
            }
        }
    }

    // A1..A8 (bits 0..8): radial 0.6785 .. 1.1185 R
    if r >= (0.670 - fr).max(0.0) {
        for i in 0..8u8 {
            if hit_test_rotated_poly(p, &BASE_POLY_A1, (i as f32) * FRAC_PI_4, r_sq) {
                mask |= 1u64 << i;
            }
        }
    }

    // D1..D8 (bits 17..25): radial 0.7573 .. 1.1190 R
    if r >= (0.750 - fr).max(0.0) {
        for i in 0..8u8 {
            if hit_test_rotated_poly(p, &BASE_POLY_D1, (i as f32) * FRAC_PI_4, r_sq) {
                mask |= 1u64 << (17 + i);
            }
        }
    }

    // Guarantee exact interior match even if finger_radius == 0
    if mask == 0 && r <= 0.23 && point_in_poly_slice(p, &BASE_POLY_C, 0.0) {
        mask |= 1u64 << 16;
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

/// Slide shape variants from simai / official SDGB_160 specification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SlideShape {
    /// `-` straight line (`Slide_Straight`)
    Straight,
    /// `^` shortest arc along ring (`Slide_Circle_L/R`)
    ArcShort,
    /// `<` simai left-arc (CCW from 1,2,7,8; CW from 3,4,5,6)
    ArcLeft,
    /// `>` simai right-arc (CW from 1,2,7,8; CCW from 3,4,5,6)
    ArcRight,
    /// `v` straight through center (`Slide_Corner`)
    CenterV,
    /// `V` grand V through intermediate ring button `mid_btn` (`Slide_Skip_L/R`)
    GrandV,
    /// `p` inner CCW loop (`Slide_Curve_L`)
    LoopCCW,
    /// `q` inner CW loop (`Slide_Curve_R`)
    LoopCW,
    /// `pp` grand CCW loop (`Slide_Bend_L`)
    GrandLoopCCW,
    /// `qq` grand CW loop (`Slide_Bend_R`)
    GrandLoopCW,
    /// `s` thunderbolt S (`Slide_Thunder_L`)
    ThunderS,
    /// `z` thunderbolt Z (`Slide_Thunder_R`)
    ThunderZ,
    /// `w` WiFi fan (`Slide_Fan`, 3-lane fan to opposite 3 buttons)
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

pub fn is_top_half(btn: u8) -> bool {
    matches!(btn % 8, 0 | 1 | 6 | 7)
}

impl SlideSegment {
    /// Resolves degenerate 0-degree (360° self-loop `1^1`) and 180-degree (`1^5`) `ArcShort`
    /// into an explicit CW arc direction so H-Mirror and V-Mirror reflect both trajectory and
    /// HitAreas symmetrically (CW -> CCW).
    fn resolve_ambiguous_arc_short(self) -> Self {
        if self.shape == SlideShape::ArcShort
            && matches!((self.end_btn + 8 - self.start_btn) % 8, 0 | 4)
        {
            let explicit_cw = if is_top_half(self.start_btn) {
                SlideShape::ArcRight
            } else {
                SlideShape::ArcLeft
            };
            Self {
                shape: explicit_cw,
                ..self
            }
        } else {
            self
        }
    }

    pub fn mirror_h(self) -> Self {
        let s = self.resolve_ambiguous_arc_short();
        let shape = match s.shape {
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
            start_btn: mirror_button_h(s.start_btn),
            end_btn: mirror_button_h(s.end_btn),
            mid_btn: s.mid_btn.map(mirror_button_h),
        }
    }

    pub fn mirror_v(self) -> Self {
        let s = self.resolve_ambiguous_arc_short();
        let shape = match s.shape {
            // Vertical mirror swaps top buttons (0,1,6,7) <-> bottom buttons (3,2,5,4),
            // which automatically flips CW <-> CCW for `<` and `>` while keeping the symbol!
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
            start_btn: mirror_button_v(s.start_btn),
            end_btn: mirror_button_v(s.end_btn),
            mid_btn: s.mid_btn.map(mirror_button_v),
        }
    }
}

/// Official Sinmai ordered ITO sensor hit zone (`SlideManager.HitArea`).
/// Only `A1..A8` (bits 0..7), `B1..B8` (bits 8..15), and `C` (bit 16) are used.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SlideHitArea {
    /// Bitmask of accepted ITO sensors for this checkpoint (`A`, `B`, or `C`).
    pub sensor_mask: u64,
    /// Normalized path progress `0.0..=1.0` cleared when entering this zone.
    pub push_u: f32,
    /// Normalized path progress `0.0..=1.0` cleared when leaving this zone.
    pub release_u: f32,
    /// Official anti-cheese flag: if true, this zone cannot be skipped (e.g. `GrandV` zone 1).
    pub no_skip: bool,
}

/// Precomputed smooth polyline + official ordered ITO sensor HitAreas for a slide track.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlidePath {
    /// Sampled points along the track (or center lane for WiFi)
    pub points: Vec<Point2>,
    /// Cumulative arc length at each point (same len as `points`)
    pub cum_lengths: Vec<f32>,
    /// Total arc length
    pub total_length: f32,
    /// For WiFi slides, the two outer fan tracks (left and right lanes)
    pub wifi_side_lanes: Option<(Vec<Point2>, Vec<Point2>)>,
    /// Official SDGB_160 ordered A/B/C ITO sensor hit areas for standard & chained slides
    pub hit_areas: Vec<SlideHitArea>,
    /// Official SDGB_160 3 independent HitArea lanes for WiFi (`w`) slides: [left, center, right]
    pub wifi_hit_lanes: Option<[Vec<SlideHitArea>; 3]>,
    /// Exact fraction of total arc length spent traversing the final `HitArea` (for `lastWaitTime`)
    pub last_zone_fraction: f32,
    /// Ordered representative points for each HitArea (kept for debug/legacy compatibility)
    pub checkpoints: Vec<Point2>,
    /// Optional per-segment cumulative normalized arc-length end positions (len == segments.len())
    pub segment_end_u: Vec<f32>,
}

#[inline]
fn bit_a(idx: u8) -> u64 {
    1u64 << (idx % 8)
}

#[inline]
fn bit_b(idx: u8) -> u64 {
    1u64 << (8 + (idx % 8))
}

#[inline]
const fn bit_c() -> u64 {
    1u64 << 16
}

/// Mirrors a 0-based `A`/`B`/`C` sensor bitmask around Button 1 (`idx = 0`):
/// `0->0, 1<->7, 2<->6, 3<->5, 4->4`, preserving `C`.
fn mirror_abc_mask_around_0(mask: u64) -> u64 {
    let mut out = mask & bit_c();
    for k in 0..8u8 {
        let mk = (8 - k) % 8;
        if (mask & bit_a(k)) != 0 {
            out |= bit_a(mk);
        }
        if (mask & bit_b(k)) != 0 {
            out |= bit_b(mk);
        }
    }
    out
}

/// Rotates a 0-based `A`/`B`/`C` sensor bitmask CW by `offset` (`0..8`), preserving `C`.
fn rotate_abc_mask(mask: u64, offset: u8) -> u64 {
    let mut out = mask & bit_c();
    let off = offset % 8;
    for k in 0..8u8 {
        let rk = (k + off) % 8;
        if (mask & bit_a(k)) != 0 {
            out |= bit_a(rk);
        }
        if (mask & bit_b(k)) != 0 {
            out |= bit_b(rk);
        }
    }
    out
}

/// Representative geometric centroid of an `A`/`B`/`C` sensor mask.
fn mask_centroid(mask: u64) -> Point2 {
    let mut sx = 0.0f32;
    let mut sy = 0.0f32;
    let mut cnt = 0.0f32;
    for s in 0..17u8 {
        if (mask & (1u64 << s)) != 0 {
            let p = sensor_pos(s);
            sx += p.x;
            sy += p.y;
            cnt += 1.0;
        }
    }
    if cnt > 0.0 {
        Point2::new(sx / cnt, sy / cnt)
    } else {
        Point2::new(0.0, 0.0)
    }
}

/// Builds raw `(sensor_mask, no_skip)` sequence for a `Straight` segment starting at `start_btn`.
fn straight_hit_masks(start_btn: u8, end_btn: u8) -> Vec<(u64, bool)> {
    let rel = (end_btn + 8 - start_btn) % 8;
    let base: Vec<u64> = match rel {
        0 => vec![bit_a(0)],
        1 => vec![bit_a(0), bit_a(1)],
        2 => vec![bit_a(0), bit_a(1) | bit_b(1), bit_a(2)],
        3 => vec![bit_a(0), bit_b(1), bit_b(2), bit_a(3)],
        4 => vec![bit_a(0), bit_b(0), bit_c(), bit_b(4), bit_a(4)],
        5 => vec![bit_a(0), bit_b(7), bit_b(6), bit_a(5)],
        6 => vec![bit_a(0), bit_a(7) | bit_b(7), bit_a(6)],
        _ => vec![bit_a(0), bit_a(7)],
    };
    base.into_iter()
        .map(|m| (rotate_abc_mask(m, start_btn), false))
        .collect()
}

/// Official SDGB_160 `U_Curve` (`p` = CCW) base hit masks from button 1 (`btn = 0`).
fn u_curve_ccw_base(rel: u8) -> Vec<u64> {
    match rel % 8 {
        4 => vec![bit_a(0), bit_b(7), bit_b(6), bit_b(5), bit_a(4)],
        3 => vec![bit_a(0), bit_b(7), bit_b(6), bit_b(5), bit_b(4), bit_a(3)],
        2 => vec![
            bit_a(0), bit_b(7), bit_b(6), bit_b(5), bit_b(4), bit_b(3), bit_a(2),
        ],
        1 => vec![
            bit_a(0), bit_b(7), bit_b(6), bit_b(5), bit_b(4), bit_b(3), bit_b(2), bit_a(1),
        ],
        0 => vec![
            bit_a(0), bit_b(7), bit_b(6), bit_b(5), bit_b(4), bit_b(3), bit_b(2), bit_b(1),
            bit_a(0),
        ],
        7 => vec![
            bit_a(0), bit_b(7), bit_b(6), bit_b(5), bit_b(4), bit_b(3), bit_b(2), bit_b(1),
            bit_b(0), bit_a(7),
        ],
        6 => vec![
            bit_a(0), bit_b(7), bit_b(6), bit_b(5), bit_b(4), bit_b(3), bit_b(2), bit_b(1),
            bit_b(0), bit_b(7), bit_a(6),
        ],
        // rel == 5 (`1p6`, full extra CCW turn, 12 zones)
        _ => vec![
            bit_a(0), bit_b(7), bit_b(6), bit_b(5), bit_b(4), bit_b(3), bit_b(2), bit_b(1),
            bit_b(0), bit_b(7), bit_b(6), bit_a(5),
        ],
    }
}

/// Official SDGB_160 `CUP_Curve` (`pp` = CCW) base hit masks from button 1 (`btn = 0`).
fn cup_curve_ccw_base(rel: u8) -> Vec<u64> {
    match rel % 8 {
        2 => vec![bit_a(0), bit_b(0), bit_c(), bit_b(3) | bit_b(2), bit_a(2)],
        1 => vec![bit_a(0), bit_b(0), bit_c(), bit_b(3), bit_a(2), bit_a(1)],
        0 => vec![
            bit_a(0), bit_b(0), bit_c(), bit_b(3), bit_a(2), bit_a(1), bit_a(0),
        ],
        7 => vec![
            bit_a(0),
            bit_b(0),
            bit_c(),
            bit_b(3),
            bit_a(2),
            bit_a(1),
            bit_a(0) | bit_b(0),
            bit_a(7),
        ],
        6 => vec![
            bit_a(0), bit_b(0), bit_c(), bit_b(3), bit_a(2), bit_a(1), bit_b(0), bit_b(7),
            bit_a(6),
        ],
        5 => vec![
            bit_a(0), bit_b(0), bit_c(), bit_b(3), bit_a(2), bit_a(1), bit_b(0), bit_c(),
            bit_b(5), bit_a(5),
        ],
        4 => vec![
            bit_a(0), bit_b(0), bit_c(), bit_b(3), bit_a(2), bit_a(1), bit_b(0), bit_c(),
            bit_b(4), bit_a(4),
        ],
        // rel == 3 (`1pp4`, 10 zones)
        _ => vec![
            bit_a(0), bit_b(0), bit_c(), bit_b(3), bit_a(2), bit_a(1), bit_b(0), bit_c(),
            bit_b(3), bit_a(3),
        ],
    }
}

/// Builds the official SDGB_160 `(sensor_mask, no_skip)` sequence for a single `SlideSegment`.
pub fn segment_hit_masks(seg: SlideSegment) -> Vec<(u64, bool)> {
    let s = seg.start_btn % 8;
    let e = seg.end_btn % 8;
    match seg.shape {
        SlideShape::Straight => straight_hit_masks(s, e),
        SlideShape::ArcShort => {
            let cw_steps = (e + 8 - s) % 8;
            let ccw = cw_steps > 4;
            circle_hit_masks(s, e, ccw)
        }
        SlideShape::ArcLeft => circle_hit_masks(s, e, is_top_half(s)),
        SlideShape::ArcRight => circle_hit_masks(s, e, !is_top_half(s)),
        SlideShape::CenterV => {
            vec![
                (bit_a(s), false),
                (bit_b(s), false),
                (bit_c(), false),
                (bit_b(e), false),
                (bit_a(e), false),
            ]
        }
        SlideShape::GrandV => {
            let mid = seg.mid_btn.unwrap_or((s + 2) % 8) % 8;
            let mut leg1 = straight_hit_masks(s, mid);
            // Official anti-cheese (`IsExtraSlideCheck`): GrandV zone 1 (between start and vertex)
            // cannot be skipped before reaching the vertex `A<mid>`.
            if leg1.len() >= 3 {
                leg1[1].1 = true;
            }
            let leg2 = straight_hit_masks(mid, e);
            if !leg1.is_empty() && !leg2.is_empty() && leg1.last().unwrap().0 == leg2[0].0 {
                leg1.extend_from_slice(&leg2[1..]);
            } else {
                leg1.extend_from_slice(&leg2);
            }
            leg1
        }
        SlideShape::LoopCCW => {
            let rel = (e + 8 - s) % 8;
            u_curve_ccw_base(rel)
                .into_iter()
                .map(|m| (rotate_abc_mask(m, s), false))
                .collect()
        }
        SlideShape::LoopCW => {
            let rel_cw = (s + 8 - e) % 8;
            u_curve_ccw_base(rel_cw)
                .into_iter()
                .map(|m| (rotate_abc_mask(mirror_abc_mask_around_0(m), s), false))
                .collect()
        }
        SlideShape::GrandLoopCCW => {
            let rel = (e + 8 - s) % 8;
            cup_curve_ccw_base(rel)
                .into_iter()
                .map(|m| (rotate_abc_mask(m, s), false))
                .collect()
        }
        SlideShape::GrandLoopCW => {
            let rel_cw = (s + 8 - e) % 8;
            cup_curve_ccw_base(rel_cw)
                .into_iter()
                .map(|m| (rotate_abc_mask(mirror_abc_mask_around_0(m), s), false))
                .collect()
        }
        SlideShape::ThunderS => {
            // 1s5: A1 -> B8 -> B7 -> C -> B3 -> B4 -> A5
            let mut base = [
                bit_a(0),
                bit_b(7),
                bit_b(6),
                bit_c(),
                bit_b(2),
                bit_b(3),
                bit_a((e + 8 - s) % 8),
            ];
            if (e + 8 - s) % 8 == 4 {
                base[6] = bit_a(4);
            }
            base.into_iter()
                .map(|m| (rotate_abc_mask(m, s), false))
                .collect()
        }
        SlideShape::ThunderZ => {
            // 1z5: A1 -> B2 -> B3 -> C -> B7 -> B6 -> A5 (exact mirror of 1s5)
            let mut base = [
                bit_a(0),
                bit_b(1),
                bit_b(2),
                bit_c(),
                bit_b(6),
                bit_b(5),
                bit_a((e + 8 - s) % 8),
            ];
            if (e + 8 - s) % 8 == 4 {
                base[6] = bit_a(4);
            }
            base.into_iter()
                .map(|m| (rotate_abc_mask(m, s), false))
                .collect()
        }
        SlideShape::Wifi => {
            // Center lane for SlideHitArea list: A1 -> B1 -> C -> [B5, A5]
            vec![
                (bit_a(s), false),
                (bit_b(s), false),
                (bit_c(), false),
                (bit_b(e) | bit_a(e), false),
            ]
        }
    }
}

fn circle_hit_masks(start_btn: u8, end_btn: u8, ccw: bool) -> Vec<(u64, bool)> {
    let mut out = Vec::new();
    if ccw {
        let mut steps = (start_btn + 8 - end_btn) % 8;
        if steps == 0 {
            steps = 8;
        }
        for k in 0..=steps {
            out.push((bit_a((start_btn + 8 - (k % 8)) % 8), false));
        }
    } else {
        let mut steps = (end_btn + 8 - start_btn) % 8;
        if steps == 0 {
            steps = 8;
        }
        for k in 0..=steps {
            out.push((bit_a((start_btn + k) % 8), false));
        }
    }
    out
}

/// Official SDGB_160 3 independent WiFi (`SlideFan`) sensor lanes:
/// - Lane 0 (CCW/left side `(end + 1) % 8`, e.g. B6 for `1w5`): `A1 -> B8 -> B7 -> A6`
/// - Lane 1 (Center `end`, e.g. B5 for `1w5`): `A1 -> B1 -> C -> [B5, A5]`
/// - Lane 2 (CW/right side `(end + 7) % 8`, e.g. B4 for `1w5`): `A1 -> B2 -> B3 -> A4`
fn build_wifi_hit_lanes(seg: SlideSegment) -> [Vec<SlideHitArea>; 3] {
    let s = seg.start_btn % 8;
    let e = seg.end_btn % 8;
    let left_end = (e + 1) % 8;
    let right_end = (e + 7) % 8;
    let lane_left_masks = [
        bit_a(s),
        bit_b((s + 7) % 8) | bit_b(s),
        bit_b((s + 6) % 8) | bit_b(left_end),
        bit_a(left_end) | bit_b(left_end),
    ];
    let lane_center_masks = [bit_a(s), bit_b(s), bit_c(), bit_b(e) | bit_a(e)];
    let lane_right_masks = [
        bit_a(s),
        bit_b((s + 1) % 8) | bit_b(s),
        bit_b((s + 2) % 8) | bit_b(right_end),
        bit_a(right_end) | bit_b(right_end),
    ];

    let make_lane = |masks: [u64; 4]| -> Vec<SlideHitArea> {
        // WiFi 4-zone push/release u boundaries along the fan
        let push_us = [0.0f32, 0.22, 0.50, 0.78];
        let rel_us = [0.18f32, 0.44, 0.72, 1.0];
        (0..4)
            .map(|k| SlideHitArea {
                sensor_mask: masks[k],
                push_u: push_us[k],
                release_u: rel_us[k],
                no_skip: false,
            })
            .collect()
    };

    [
        make_lane(lane_left_masks),
        make_lane(lane_center_masks),
        make_lane(lane_right_masks),
    ]
}

/// Assigns monotonic `(push_u, release_u)` arc-length fractions to an ordered list of HitAreas
/// along a sampled polyline `(points, cum_lengths, total_length)`.
fn assign_hit_area_progress(
    raw: &[(u64, bool)],
    points: &[Point2],
    cum_lengths: &[f32],
    total_length: f32,
) -> (Vec<SlideHitArea>, f32) {
    let n = raw.len();
    if n == 0 {
        return (Vec::new(), 0.15);
    }
    if n == 1 {
        return (
            vec![SlideHitArea {
                sensor_mask: raw[0].0,
                push_u: 0.0,
                release_u: 1.0,
                no_skip: raw[0].1,
            }],
            0.25,
        );
    }

    let p_len = points.len();
    let inv_len = 1.0 / total_length.max(1e-4);

    // Precompute sensor mask at every polyline sample once
    let sample_masks: Vec<u64> = points
        .iter()
        .map(|p| hit_test_inner_sensors(p.x, p.y, 0.04))
        .collect();

    // Find monotonic center index along polyline for each HitArea[k]
    let mut center_u = vec![0.0f32; n];
    center_u[0] = 0.0;
    center_u[n - 1] = 1.0;

    let mut cursor = 0usize;
    for k in 1..(n - 1) {
        let mask = raw[k].0;
        let expected_idx = ((k as f32 / (n - 1) as f32) * (p_len - 1) as f32).round() as usize;
        // Constrain search window around cursor..expected_idx+margin so multi-pass loops (`1p6`, `1pp5`)
        // pick the exact chronological pass through repeated sensors!
        let max_jump = ((p_len as f32 / (n - 1) as f32) * 2.2).ceil().max(8.0) as usize;
        let search_start = cursor.min(p_len.saturating_sub(1));
        let search_end = (search_start + max_jump)
            .max(expected_idx + 4)
            .min(p_len.saturating_sub(1));

        // 1. Prefer contiguous run of samples actually inside `mask`
        let mut first_hit: Option<usize> = None;
        let mut last_hit: Option<usize> = None;
        for j in search_start..=search_end {
            if (sample_masks[j] & mask) != 0 {
                if first_hit.is_none() {
                    first_hit = Some(j);
                }
                last_hit = Some(j);
            } else if first_hit.is_some() {
                break;
            }
        }

        let best_idx = if let (Some(a), Some(b)) = (first_hit, last_hit) {
            (a + b) / 2
        } else {
            // 2. Fallback: closest sample in window to sensor centroid
            let c = mask_centroid(mask);
            let mut bi = expected_idx.clamp(search_start, search_end);
            let mut bd2 = f32::MAX;
            for j in search_start..=search_end {
                let d2 = points[j].dist_sq(c);
                if d2 < bd2 {
                    bd2 = d2;
                    bi = j;
                }
            }
            bi
        };

        cursor = best_idx.max(cursor);
        let u = (cum_lengths[cursor] * inv_len).clamp(center_u[k - 1], 0.98);
        center_u[k] = u;
    }

    // Ensure strictly non-decreasing & smoothly separated center_u
    for k in 1..(n - 1) {
        if center_u[k] <= center_u[k - 1] + 1e-4 {
            let fallback = (k as f32) / ((n - 1) as f32);
            center_u[k] = fallback.max(center_u[k - 1] + 0.01).min(0.98);
        }
    }

    // Compute exact entry into final HitArea by walking backwards from the end of the polyline
    let last_mask = raw[n - 1].0;
    let mut enter_last_idx = p_len.saturating_sub(1);
    while enter_last_idx > 0 && (sample_masks[enter_last_idx - 1] & last_mask) != 0 {
        enter_last_idx -= 1;
    }
    let last_enter_u = if enter_last_idx < p_len.saturating_sub(1) {
        cum_lengths[enter_last_idx] * inv_len
    } else {
        (center_u[n - 2] + 1.0) * 0.5
    };
    let last_zone_fraction = (1.0 - last_enter_u).clamp(0.05, 0.42);

    let mut areas = Vec::with_capacity(n);
    for k in 0..n {
        let push_u = if k == 0 {
            0.0
        } else if k == n - 1 {
            last_enter_u.clamp(center_u[k - 1], 0.98)
        } else {
            ((center_u[k - 1] + center_u[k]) * 0.5).clamp(0.0, 0.98)
        };
        let release_u = if k + 1 == n {
            1.0
        } else {
            ((center_u[k] + center_u[k + 1]) * 0.5).clamp(push_u, 1.0)
        };
        areas.push(SlideHitArea {
            sensor_mask: raw[k].0,
            push_u,
            release_u,
            no_skip: raw[k].1,
        });
    }

    (areas, last_zone_fraction)
}

impl SlidePath {
    pub fn build(segments: &[SlideSegment]) -> Self {
        let mut points: Vec<Point2> = Vec::new();
        let mut wifi_side_lanes = None;
        let mut wifi_hit_lanes = None;
        let mut combined_masks: Vec<(u64, bool)> = Vec::new();
        let mut seg_point_ends: Vec<usize> = Vec::with_capacity(segments.len());

        for (seg_idx, seg) in segments.iter().enumerate() {
            let seg_pts = sample_segment(*seg);
            if seg.shape == SlideShape::Wifi {
                let p0 = button_pos(seg.start_btn);
                let left_end = button_pos((seg.end_btn + 7) % 8);
                let right_end = button_pos((seg.end_btn + 1) % 8);
                let lane_l = sample_line(p0, left_end, 16);
                let lane_r = sample_line(p0, right_end, 16);
                wifi_side_lanes = Some((lane_l, lane_r));
                wifi_hit_lanes = Some(build_wifi_hit_lanes(*seg));
            }
            if seg_idx > 0 && !points.is_empty() && !seg_pts.is_empty() {
                points.extend_from_slice(&seg_pts[1..]);
            } else {
                points.extend_from_slice(&seg_pts);
            }
            seg_point_ends.push(points.len().saturating_sub(1));

            // Concatenate official HitAreas, deduplicating the shared junction `A<joint>`
            let seg_masks = segment_hit_masks(*seg);
            if !combined_masks.is_empty()
                && !seg_masks.is_empty()
                && combined_masks.last().unwrap().0 == seg_masks[0].0
            {
                combined_masks.extend_from_slice(&seg_masks[1..]);
            } else {
                combined_masks.extend_from_slice(&seg_masks);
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
            seg_point_ends = vec![1];
        }

        let mut cum_lengths = Vec::with_capacity(points.len());
        let mut total = 0.0f32;
        cum_lengths.push(0.0);
        for i in 1..points.len() {
            total += points[i - 1].dist(points[i]);
            cum_lengths.push(total);
        }
        let total_length = total.max(1e-4);

        let segment_end_u: Vec<f32> = seg_point_ends
            .iter()
            .map(|&idx| (cum_lengths[idx.min(cum_lengths.len() - 1)] / total_length).clamp(0.0, 1.0))
            .collect();

        let (hit_areas, last_zone_fraction) =
            assign_hit_area_progress(&combined_masks, &points, &cum_lengths, total_length);

        let checkpoints: Vec<Point2> = hit_areas
            .iter()
            .map(|ha| mask_centroid(ha.sensor_mask))
            .collect();

        Self {
            points,
            cum_lengths,
            total_length,
            wifi_side_lanes,
            hit_areas,
            wifi_hit_lanes,
            last_zone_fraction,
            checkpoints,
            segment_end_u,
        }
    }

    /// Evaluates `(position, tangent_angle_rad)` at normalized progress `u` in `0.0..=1.0`.
    pub fn sample_at(&self, u: f32) -> (Point2, f32) {
        let u = u.clamp(0.0, 1.0);
        let target = u * self.total_length;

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

fn sample_arc(
    start_angle: f32,
    delta_angle: f32,
    radius: f32,
    center: Point2,
    steps: usize,
) -> Vec<Point2> {
    (0..=steps)
        .map(|i| {
            let a = start_angle + delta_angle * (i as f32 / steps as f32);
            Point2::new(center.x + a.cos() * radius, center.y + a.sin() * radius)
        })
        .collect()
}

fn sample_segment(seg: SlideSegment) -> Vec<Point2> {
    let p_start = button_pos(seg.start_btn);
    let p_end = button_pos(seg.end_btn);
    let a_start = button_angle(seg.start_btn);
    let a_end = button_angle(seg.end_btn);

    match seg.shape {
        SlideShape::Straight | SlideShape::Wifi => sample_line(p_start, p_end, 24),
        SlideShape::CenterV => {
            let mut pts = sample_line(p_start, Point2::new(0.0, 0.0), 14);
            let leg2 = sample_line(Point2::new(0.0, 0.0), p_end, 14);
            pts.extend_from_slice(&leg2[1..]);
            pts
        }
        SlideShape::GrandV => {
            let mid = seg.mid_btn.unwrap_or((seg.start_btn + 2) % 8);
            let p_mid = button_pos(mid);
            let mut pts = sample_line(p_start, p_mid, 16);
            let leg2 = sample_line(p_mid, p_end, 16);
            pts.extend_from_slice(&leg2[1..]);
            pts
        }
        SlideShape::ArcShort => {
            let mut diff = (a_end - a_start).rem_euclid(TAU);
            if diff > PI + 1e-4 {
                diff -= TAU;
            }
            if diff.abs() < 1e-4 {
                diff = TAU;
            }
            let steps = ((diff.abs() / FRAC_PI_4).ceil() as usize * 8).max(16);
            sample_arc(a_start, diff, 1.0, Point2::new(0.0, 0.0), steps)
        }
        SlideShape::ArcLeft | SlideShape::ArcRight => {
            // Official simai / SDGB_160 convention:
            // `<` from top half (1,2,7,8 -> 0,1,6,7): CCW (-); from bottom half (3,4,5,6 -> 2,3,4,5): CW (+)
            // `>` from top half (1,2,7,8): CW (+); from bottom half (3,4,5,6): CCW (-)
            let ccw = match seg.shape {
                SlideShape::ArcLeft => is_top_half(seg.start_btn),
                SlideShape::ArcRight => !is_top_half(seg.start_btn),
                _ => false,
            };
            let delta = if ccw {
                let mut d = (a_start - a_end).rem_euclid(TAU);
                if d < 1e-4 {
                    d = TAU;
                }
                -d // negative = CCW in Canvas2D (+Y down)
            } else {
                let mut d = (a_end - a_start).rem_euclid(TAU);
                if d < 1e-4 {
                    d = TAU;
                }
                d // positive = CW in Canvas2D (+Y down)
            };
            let steps = ((delta.abs() / FRAC_PI_4).ceil() as usize * 8).max(16);
            sample_arc(a_start, delta, 1.0, Point2::new(0.0, 0.0), steps)
        }
        SlideShape::LoopCCW | SlideShape::LoopCW => {
            // Exact official SDGB_160 `U_Curve` (`p`/`q`):
            // center = (0, 0), r = sin(pi/8) = 0.38268343, acos(r) = 3*pi/8.
            // Exact C1 tangent entry & tangent exit!
            let r = INNER_LOOP_RADIUS;
            let offset = 3.0 * FRAC_PI_8;
            let ccw = seg.shape == SlideShape::LoopCCW;

            let (a_in, a_out, sweep) = if ccw {
                let ai = a_start - offset;
                let ao = a_end + offset;
                let mut sw = -((ai - ao).rem_euclid(TAU));
                if sw.abs() < 1e-3 {
                    // `(end + 8 - start) % 8 == 5` (e.g. `1p6`): full -360 deg loop
                    sw = -TAU;
                }
                (ai, ao, sw)
            } else {
                let ai = a_start + offset;
                let ao = a_end - offset;
                let mut sw = (ao - ai).rem_euclid(TAU);
                if sw.abs() < 1e-3 {
                    // `(start + 8 - end) % 8 == 5` (e.g. `1q4`): full +360 deg loop
                    sw = TAU;
                }
                (ai, ao, sw)
            };

            let p_in = Point2::new(a_in.cos() * r, a_in.sin() * r);
            let p_out = Point2::new(a_out.cos() * r, a_out.sin() * r);

            let mut pts = sample_line(p_start, p_in, 12);
            let arc_steps = ((sweep.abs() / FRAC_PI_4).ceil() as usize * 8).max(16);
            let arc = sample_arc(a_in, sweep, r, Point2::new(0.0, 0.0), arc_steps);
            pts.extend_from_slice(&arc[1..]);
            let exit = sample_line(p_out, p_end, 12);
            pts.extend_from_slice(&exit[1..]);
            pts
        }
        SlideShape::GrandLoopCCW | SlideShape::GrandLoopCW => {
            // Exact official SDGB_160 `CUP_Curve` (`pp`/`qq`):
            // c_angle = a_start ± 3*pi/8, c_dist = 220/480, r = 223/480.
            // Exact C1 tangent entry & tangent exit!
            let ccw = seg.shape == SlideShape::GrandLoopCCW;
            let c_angle = a_start + if ccw { 3.0 * FRAC_PI_8 } else { -3.0 * FRAC_PI_8 };
            let center = Point2::new(
                c_angle.cos() * GRAND_LOOP_CENTER_DIST,
                c_angle.sin() * GRAND_LOOP_CENTER_DIST,
            );
            let r = GRAND_LOOP_RADIUS;

            let ds = p_start.dist(center).max(r);
            let de = p_end.dist(center).max(r);
            let as0 = (p_start.y - center.y).atan2(p_start.x - center.x);
            let ae0 = (p_end.y - center.y).atan2(p_end.x - center.x);
            let os = (r / ds).min(1.0).acos();
            let oe = (r / de).min(1.0).acos();

            let (a_in, a_out, sweep) = if ccw {
                let ai = as0 - os;
                let ao = ae0 + oe;
                let mut sw = -((ai - ao).rem_euclid(TAU));
                let rel_end = (seg.end_btn + 8 - seg.start_btn) % 8;
                if rel_end == 3 || rel_end == 4 {
                    // Full extra CCW turn (`1pp4` = -410.8 deg, `1pp5` = -364.9 deg)
                    sw -= TAU;
                }
                (ai, ao, sw)
            } else {
                let ai = as0 + os;
                let ao = ae0 - oe;
                let mut sw = (ao - ai).rem_euclid(TAU);
                let rel_end_cw = (seg.start_btn + 8 - seg.end_btn) % 8;
                if rel_end_cw == 3 || rel_end_cw == 4 {
                    // Full extra CW turn (`1qq6` = +410.8 deg, `1qq5` = +364.9 deg)
                    sw += TAU;
                }
                (ai, ao, sw)
            };

            let p_in = Point2::new(center.x + a_in.cos() * r, center.y + a_in.sin() * r);
            let p_out = Point2::new(center.x + a_out.cos() * r, center.y + a_out.sin() * r);

            let mut pts = sample_line(p_start, p_in, 12);
            let arc_steps = ((sweep.abs() / FRAC_PI_4).ceil() as usize * 8).max(20);
            let arc = sample_arc(a_in, sweep, r, center, arc_steps);
            pts.extend_from_slice(&arc[1..]);
            let exit = sample_line(p_out, p_end, 12);
            pts.extend_from_slice(&exit[1..]);
            pts
        }
        SlideShape::ThunderS | SlideShape::ThunderZ => {
            // Exact official SDGB_160 `Thunder` (`s`/`z`):
            // v1, v2 at r = tan(pi/8) = sqrt(2) - 1 = 0.41421356, angles a_start ∓ pi/2 and ± pi/2.
            let r_t = THUNDER_VERTEX_RADIUS;
            let (a1, a2) = if seg.shape == SlideShape::ThunderS {
                (a_start - FRAC_PI_2, a_start + FRAC_PI_2)
            } else {
                (a_start + FRAC_PI_2, a_start - FRAC_PI_2)
            };
            let v1 = Point2::new(a1.cos() * r_t, a1.sin() * r_t);
            let v2 = Point2::new(a2.cos() * r_t, a2.sin() * r_t);
            let mut pts = sample_line(p_start, v1, 12);
            let l2 = sample_line(v1, v2, 12);
            let l3 = sample_line(v2, p_end, 12);
            pts.extend_from_slice(&l2[1..]);
            pts.extend_from_slice(&l3[1..]);
            pts
        }
    }
}
