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

/// Official Sinmai / MajdataPlay ordered ITO sensor hit zone (`SlideArea`).
/// Supports `A1..A8` (bits 0..7), `B1..B8` (bits 8..15), `C` (bit 16), and `D1..D8` (bits 17..24, used by WiFi).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SlideHitArea {
    /// Bitmask of accepted ITO sensors for this checkpoint (`IncludedAreas`).
    pub sensor_mask: u64,
    /// Normalized arrow progress `0.0..=1.0` cleared when entering this zone (`ArrowProgressWhenOn / bars`).
    pub push_u: f32,
    /// Normalized arrow progress `0.0..=1.0` cleared when leaving this zone (`ArrowProgressWhenFinished / bars`).
    pub release_u: f32,
    /// Official anti-cheese flag (`!IsSkippable`): if true, this zone cannot be skipped until touched.
    pub no_skip: bool,
    /// Whether this zone is the terminal zone of the slide (completes immediately on press rather than release).
    #[serde(default)]
    pub is_last: bool,
}

/// Official per-segment `SlideTable` specification for standalone and chained (`ConnectSlide`) slides.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlideSegmentSpec {
    /// Ordered official `SlideArea` hit zones for this segment.
    pub areas: Vec<SlideHitArea>,
    /// Official MajdataPlay arrow/bar count (`bars`) for this segment.
    pub bars: u16,
    /// Official MajdataPlay Modern `Const` (`lastWaitTime` fraction of this segment's duration).
    pub const_frac: f32,
    /// Normalized start arc-length position `0.0..=1.0` along the combined slide polyline.
    pub seg_start_u: f32,
    /// Normalized end arc-length position `0.0..=1.0` along the combined slide polyline.
    pub seg_end_u: f32,
}

/// Official WiFi (`SlideFan`) `Const` fraction (`lastWaitTime` = `duration * WIFI_SLIDE_CONST`).
pub const WIFI_SLIDE_CONST: f32 = 0.162_870;

/// Official WiFi (`SlideFan`) bar weight for Star `RotateSpeed` (`NoteLoader.cs`).
pub const WIFI_BAR_WEIGHT: f32 = 20.0;

/// Precomputed smooth polyline + official 1:1 `SlideTable` HitAreas & per-segment specs for a slide track.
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
    /// Flattened ordered ITO sensor hit areas (kept for inspection/legacy tests)
    pub hit_areas: Vec<SlideHitArea>,
    /// Official per-segment `ConnectSlide` sub-queue specs (len == segments.len())
    pub segment_specs: Vec<SlideSegmentSpec>,
    /// Official 3 independent HitArea lanes for WiFi (`w`) slides: [left, center, right]
    pub wifi_hit_lanes: Option<[Vec<SlideHitArea>; 3]>,
    /// Official `Const` fraction of the final segment (or `WIFI_SLIDE_CONST` for WiFi)
    pub last_zone_fraction: f32,
    /// Total `sum(bars + 1)` bar weight across segments (`20.0` for WiFi), for Star `RotateSpeed`
    pub total_bar_weight: f32,
    /// Ordered representative points for each HitArea (kept for debug/legacy compatibility)
    pub checkpoints: Vec<Point2>,
    /// Per-segment cumulative normalized arc-length end positions (len == segments.len())
    pub segment_end_u: Vec<f32>,
}

#[inline]
const fn bit_a(idx: u8) -> u64 {
    1u64 << (idx % 8)
}

#[inline]
const fn bit_b(idx: u8) -> u64 {
    1u64 << (8 + (idx % 8))
}

#[inline]
const fn bit_c() -> u64 {
    1u64 << 16
}

#[inline]
const fn bit_d(idx: u8) -> u64 {
    1u64 << (17 + (idx % 8))
}

#[inline]
const fn bit_e(idx: u8) -> u64 {
    1u64 << (25 + (idx % 8))
}

/// Official MajdataPlay 33-sensor `TOUCH_GROUPS` adjacency bitmask (`NoteLoader.cs`).
/// Used for BFS connected-component partitioning of simultaneous `TouchGroup` & `TouchHoldGroup`.
pub fn touch_sensor_neighbors_mask(sensor: u8) -> u64 {
    if sensor < 8 {
        // A[i]: { D[i], D[next], E[i], E[next], B[i] }
        let i = sensor;
        let next = (i + 1) % 8;
        bit_d(i) | bit_d(next) | bit_e(i) | bit_e(next) | bit_b(i)
    } else if sensor < 16 {
        // B[i]: { E[i], E[next], B[prev], B[next], A[i], C }
        let i = sensor - 8;
        let prev = (i + 7) % 8;
        let next = (i + 1) % 8;
        bit_e(i) | bit_e(next) | bit_b(prev) | bit_b(next) | bit_a(i) | bit_c()
    } else if sensor == 16 {
        // C: { B[0..8] }
        0xFFu64 << 8
    } else if sensor < 25 {
        // D[i]: { A[i], A[prev], E[i] }
        let i = sensor - 17;
        let prev = (i + 7) % 8;
        bit_a(i) | bit_a(prev) | bit_e(i)
    } else if (sensor as usize) < SENSOR_COUNT {
        // E[i]: { D[i], A[i], A[prev], B[i], B[prev] }
        let i = sensor - 25;
        let prev = (i + 7) % 8;
        bit_d(i) | bit_a(i) | bit_a(prev) | bit_b(i) | bit_b(prev)
    } else {
        0
    }
}

/// Mirrors a 0-based `A`/`B`/`C` sensor bitmask around Button 1 (`A1` axis, `idx = 0`):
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

/// Rotates any 33-sensor (`A`/`B`/`C`/`D`/`E`) bitmask CW by `offset` (`0..8`), preserving `C`.
fn rotate_sensor_mask(mask: u64, offset: u8) -> u64 {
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
        if (mask & bit_d(k)) != 0 {
            out |= bit_d(rk);
        }
        if (mask & bit_e(k)) != 0 {
            out |= bit_e(rk);
        }
    }
    out
}

/// Representative geometric centroid of an ITO sensor mask (`A`/`B`/`C`/`D`/`E`).
fn mask_centroid(mask: u64) -> Point2 {
    let mut sx = 0.0f32;
    let mut sy = 0.0f32;
    let mut cnt = 0.0f32;
    for s in 0..SENSOR_COUNT as u8 {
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

#[derive(Debug, Clone, Copy)]
struct RawTableZone {
    mask: u64,
    on: u16,
    fin: u16,
    no_skip: bool,
}

const fn z(mask: u64, on: u16, fin: u16) -> RawTableZone {
    RawTableZone {
        mask,
        on,
        fin,
        no_skip: false,
    }
}

const fn z_ns(mask: u64, on: u16, fin: u16) -> RawTableZone {
    RawTableZone {
        mask,
        on,
        fin,
        no_skip: true,
    }
}

// 1-based simai sensor constants (A1..A8, B1..B8, C, D5, D6) for 1:1 readability against SlideTables.cs
const A1: u64 = bit_a(0);
const A2: u64 = bit_a(1);
const A3: u64 = bit_a(2);
const A4: u64 = bit_a(3);
const A5: u64 = bit_a(4);
const A6: u64 = bit_a(5);
const A7: u64 = bit_a(6);
const A8: u64 = bit_a(7);
const B1: u64 = bit_b(0);
const B2: u64 = bit_b(1);
const B3: u64 = bit_b(2);
const B4: u64 = bit_b(3);
const B5: u64 = bit_b(4);
const B6: u64 = bit_b(5);
const B7: u64 = bit_b(6);
const B8: u64 = bit_b(7);
const SC: u64 = bit_c();
const D5: u64 = bit_d(4);
const D6: u64 = bit_d(5);

#[derive(Debug, Clone, Copy)]
struct BaseSlideTable {
    bars: u16,
    const_frac: f32,
    zones: &'static [RawTableZone],
}

// Exact 1:1 official MajdataPlay SlideTables.cs (all 41 shapes, verified against all 42 official prefabs)
const TBL_CIRCLE2: BaseSlideTable = BaseSlideTable {
    bars: 7,
    const_frac: 0.465,
    zones: &[z_ns(A1, 0, 3), z(A2, 5, 7)],
};
const TBL_CIRCLE3: BaseSlideTable = BaseSlideTable {
    bars: 15,
    const_frac: 0.233,
    zones: &[z(A1, 0, 3), z_ns(A2, 7, 11), z(A3, 13, 15)],
};
const TBL_CIRCLE4: BaseSlideTable = BaseSlideTable {
    bars: 23,
    const_frac: 0.155,
    zones: &[z(A1, 0, 3), z(A2, 7, 11), z(A3, 14, 19), z(A4, 21, 23)],
};
const TBL_CIRCLE5: BaseSlideTable = BaseSlideTable {
    bars: 31,
    const_frac: 0.116,
    zones: &[
        z(A1, 0, 3),
        z(A2, 7, 11),
        z(A3, 14, 19),
        z(A4, 23, 27),
        z(A5, 29, 31),
    ],
};
const TBL_CIRCLE6: BaseSlideTable = BaseSlideTable {
    bars: 39,
    const_frac: 0.093,
    zones: &[
        z(A1, 0, 3),
        z(A2, 7, 11),
        z(A3, 14, 19),
        z(A4, 23, 27),
        z(A5, 31, 35),
        z(A6, 37, 39),
    ],
};
const TBL_CIRCLE7: BaseSlideTable = BaseSlideTable {
    bars: 47,
    const_frac: 0.078,
    zones: &[
        z(A1, 0, 3),
        z(A2, 7, 11),
        z(A3, 14, 19),
        z(A4, 23, 27),
        z(A5, 31, 35),
        z(A6, 39, 43),
        z(A7, 45, 47),
    ],
};
const TBL_CIRCLE8: BaseSlideTable = BaseSlideTable {
    bars: 55,
    const_frac: 0.066,
    zones: &[
        z(A1, 0, 3),
        z(A2, 7, 11),
        z(A3, 14, 19),
        z(A4, 23, 27),
        z(A5, 31, 35),
        z(A6, 39, 43),
        z(A7, 46, 51),
        z(A8, 53, 55),
    ],
};
const TBL_CIRCLE1: BaseSlideTable = BaseSlideTable {
    bars: 63,
    const_frac: 0.058,
    zones: &[
        z(A1, 0, 3),
        z(A2, 7, 11),
        z(A3, 14, 19),
        z(A4, 23, 27),
        z(A5, 31, 35),
        z(A6, 39, 43),
        z(A7, 46, 51),
        z(A8, 54, 59),
        z(A1, 61, 63),
    ],
};

const TBL_LINE3: BaseSlideTable = BaseSlideTable {
    bars: 13,
    const_frac: 0.182,
    zones: &[z(A1, 0, 3), z_ns(A2 | B2, 6, 9), z(A3, 10, 13)],
};
const TBL_LINE4: BaseSlideTable = BaseSlideTable {
    bars: 18,
    const_frac: 0.190,
    zones: &[z(A1, 0, 4), z(B2, 6, 9), z(B3, 11, 14), z(A4, 15, 18)],
};
const TBL_LINE5: BaseSlideTable = BaseSlideTable {
    bars: 19,
    const_frac: 0.152,
    zones: &[
        z(A1, 0, 4),
        z(B1, 5, 7),
        z(SC, 10, 12),
        z(B5, 13, 16),
        z(A5, 17, 19),
    ],
};
const TBL_LINE6: BaseSlideTable = BaseSlideTable {
    bars: 18,
    const_frac: 0.190,
    zones: &[z(A1, 0, 4), z(B8, 6, 9), z(B7, 11, 14), z(A6, 15, 18)],
};
const TBL_LINE7: BaseSlideTable = BaseSlideTable {
    bars: 13,
    const_frac: 0.182,
    zones: &[z(A1, 0, 3), z_ns(A8 | B8, 6, 9), z(A7, 10, 13)],
};

const TBL_V1: BaseSlideTable = BaseSlideTable {
    bars: 20,
    const_frac: 0.185,
    zones: &[
        z(A1, 0, 3),
        z(B1, 4, 7),
        z(SC, 8, 13),
        z(B1, 14, 16),
        z(A1, 17, 19),
    ],
};
const TBL_V2: BaseSlideTable = BaseSlideTable {
    bars: 19,
    const_frac: 0.150,
    zones: &[
        z(A1, 0, 3),
        z(B1, 4, 7),
        z(SC, 8, 13),
        z(B2, 14, 16),
        z(A2, 17, 19),
    ],
};
const TBL_V3: BaseSlideTable = BaseSlideTable {
    bars: 19,
    const_frac: 0.158,
    zones: &[
        z(A1, 0, 3),
        z(B1, 4, 7),
        z(SC, 8, 13),
        z(B3, 14, 16),
        z(A3, 17, 19),
    ],
};
const TBL_V4: BaseSlideTable = BaseSlideTable {
    bars: 19,
    const_frac: 0.158,
    zones: &[
        z(A1, 0, 3),
        z(B1, 4, 7),
        z(SC, 8, 13),
        z(B4, 14, 16),
        z(A4, 17, 19),
    ],
};
const TBL_V6: BaseSlideTable = BaseSlideTable {
    bars: 19,
    const_frac: 0.158,
    zones: &[
        z(A1, 0, 3),
        z(B1, 4, 7),
        z(SC, 8, 13),
        z(B6, 14, 16),
        z(A6, 17, 19),
    ],
};
const TBL_V7: BaseSlideTable = BaseSlideTable {
    bars: 19,
    const_frac: 0.158,
    zones: &[
        z(A1, 0, 3),
        z(B1, 4, 7),
        z(SC, 8, 13),
        z(B7, 14, 16),
        z(A7, 17, 19),
    ],
};
const TBL_V8: BaseSlideTable = BaseSlideTable {
    bars: 19,
    const_frac: 0.154,
    zones: &[
        z(A1, 0, 3),
        z(B1, 4, 7),
        z(SC, 8, 13),
        z(B8, 14, 16),
        z(A8, 17, 19),
    ],
};

const TBL_PPQQ1: BaseSlideTable = BaseSlideTable {
    bars: 35,
    const_frac: 0.065,
    zones: &[
        z(A1, 0, 3),
        z(B1, 5, 7),
        z(SC, 10, 13),
        z(B4, 15, 17),
        z(A3, 21, 26),
        z(A2, 29, 32),
        z(A1, 33, 35),
    ],
};
const TBL_PPQQ2: BaseSlideTable = BaseSlideTable {
    bars: 28,
    const_frac: 0.086,
    zones: &[
        z(A1, 0, 3),
        z(B1, 5, 7),
        z(SC, 9, 13),
        z(B4, 14, 17),
        z(A3, 20, 25),
        z(A2, 26, 28),
    ],
};
const TBL_PPQQ3: BaseSlideTable = BaseSlideTable {
    bars: 22,
    const_frac: 0.157,
    zones: &[
        z(A1, 0, 3),
        z(B1, 4, 7),
        z(SC, 9, 13),
        z(B4, 14, 17),
        z(A3, 19, 22),
    ],
};
const TBL_PPQQ4: BaseSlideTable = BaseSlideTable {
    bars: 49,
    const_frac: 0.065,
    zones: &[
        z(A1, 0, 3),
        z(B1, 5, 7),
        z(SC, 9, 13),
        z(B4, 14, 17),
        z(A3, 20, 25),
        z(A2, 28, 33),
        z(B1, 34, 37),
        z(SC, 39, 43),
        z(B4, 44, 46),
        z(A4, 47, 49),
    ],
};
const TBL_PPQQ5: BaseSlideTable = BaseSlideTable {
    bars: 49,
    const_frac: 0.065,
    zones: &[
        z(A1, 0, 3),
        z(B1, 5, 7),
        z(SC, 9, 13),
        z(B4, 14, 17),
        z(A3, 20, 25),
        z(A2, 28, 33),
        z(B1, 34, 37),
        z(SC, 39, 43),
        z(B5, 44, 46),
        z(A5, 47, 49),
    ],
};
const TBL_PPQQ6: BaseSlideTable = BaseSlideTable {
    bars: 48,
    const_frac: 0.067,
    zones: &[
        z(A1, 0, 3),
        z(B1, 5, 7),
        z(SC, 9, 13),
        z(B4, 14, 17),
        z(A3, 20, 25),
        z(A2, 28, 33),
        z(B1, 34, 37),
        z(SC | B8, 38, 40),
        z(B7 | B6, 42, 44),
        z(A6, 46, 48),
    ],
};
const TBL_PPQQ7: BaseSlideTable = BaseSlideTable {
    bars: 46,
    const_frac: 0.079,
    zones: &[
        z(A1, 0, 3),
        z(B1, 5, 7),
        z(SC, 9, 13),
        z(B4, 14, 17),
        z(A3, 20, 25),
        z(A2, 28, 33),
        z(B1, 34, 37),
        z(B8, 38, 42),
        z(A7, 43, 46),
    ],
};
const TBL_PPQQ8: BaseSlideTable = BaseSlideTable {
    bars: 41,
    const_frac: 0.0626,
    zones: &[
        z(A1, 0, 3),
        z(B1, 5, 7),
        z(SC, 9, 13),
        z(B4, 14, 17),
        z(A3, 20, 25),
        z(A2, 28, 33),
        z(B1 | A1, 35, 37),
        z(A8, 38, 41),
    ],
};

const TBL_L2: BaseSlideTable = BaseSlideTable {
    bars: 32,
    const_frac: 0.100,
    zones: &[
        z(A1, 0, 3),
        z_ns(B8 | A8, 6, 10),
        z(A7, 12, 19),
        z(B8, 21, 24),
        z(B1, 25, 28),
        z(A2, 29, 32),
    ],
};
const TBL_L3: BaseSlideTable = BaseSlideTable {
    bars: 34,
    const_frac: 0.104,
    zones: &[
        z(A1, 0, 3),
        z_ns(B8 | A8, 6, 10),
        z(A7, 12, 18),
        z(B7, 20, 22),
        z(SC, 25, 27),
        z(B3, 28, 31),
        z(A3, 32, 34),
    ],
};
const TBL_L4: BaseSlideTable = BaseSlideTable {
    bars: 32,
    const_frac: 0.098,
    zones: &[
        z(A1, 0, 3),
        z_ns(B8 | A8, 6, 10),
        z(A7, 12, 19),
        z(B6, 21, 24),
        z(B5, 25, 28),
        z(A4, 29, 32),
    ],
};
const TBL_L5: BaseSlideTable = BaseSlideTable {
    bars: 28,
    const_frac: 0.105,
    zones: &[
        z(A1, 0, 3),
        z_ns(B8 | A8, 6, 10),
        z(A7, 12, 18),
        z_ns(B6 | A6, 21, 24),
        z(A5, 27, 28),
    ],
};

const TBL_S: BaseSlideTable = BaseSlideTable {
    bars: 30,
    const_frac: 0.130,
    zones: &[
        z(A1, 0, 4),
        z(B8, 7, 9),
        z(B7, 10, 12),
        z(SC, 14, 17),
        z(B3, 19, 21),
        z(B4, 22, 25),
        z(A5, 27, 30),
    ],
};

const TBL_PQ1: BaseSlideTable = BaseSlideTable {
    bars: 33,
    const_frac: 0.095,
    zones: &[
        z(A1, 0, 4),
        z(B8, 5, 8),
        z(B7, 9, 11),
        z(B6, 12, 14),
        z(B5, 15, 17),
        z(B4, 19, 21),
        z(B3, 22, 24),
        z(B2, 25, 29),
        z(A1, 30, 33),
    ],
};
const TBL_PQ2: BaseSlideTable = BaseSlideTable {
    bars: 30,
    const_frac: 0.112,
    zones: &[
        z(A1, 0, 4),
        z(B8, 5, 8),
        z(B7, 9, 11),
        z(B6, 12, 14),
        z(B5, 16, 18),
        z(B4, 19, 21),
        z(B3, 22, 26),
        z(A2, 27, 30),
    ],
};
const TBL_PQ3: BaseSlideTable = BaseSlideTable {
    bars: 27,
    const_frac: 0.125,
    zones: &[
        z(A1, 0, 4),
        z(B8, 5, 8),
        z(B7, 9, 11),
        z(B6, 12, 14),
        z(B5, 16, 18),
        z(B4, 20, 23),
        z(A3, 25, 27),
    ],
};
const TBL_PQ4: BaseSlideTable = BaseSlideTable {
    bars: 24,
    const_frac: 0.139,
    zones: &[
        z(A1, 0, 4),
        z(B8, 5, 8),
        z(B7, 9, 11),
        z(B6, 12, 14),
        z(B5, 16, 20),
        z(A4, 22, 24),
    ],
};
const TBL_PQ5: BaseSlideTable = BaseSlideTable {
    bars: 21,
    const_frac: 0.160,
    zones: &[
        z(A1, 0, 4),
        z(B8, 5, 8),
        z(B7, 9, 12),
        z(B6, 14, 17),
        z(A5, 19, 21),
    ],
};
const TBL_PQ6: BaseSlideTable = BaseSlideTable {
    bars: 42,
    const_frac: 0.080,
    zones: &[
        z(A1, 0, 4),
        z(B8, 5, 8),
        z(B7, 9, 11),
        z(B6, 13, 15),
        z(B5, 16, 18),
        z(B4, 19, 21),
        z(B3, 22, 24),
        z(B2, 25, 27),
        z(B1, 28, 30),
        z(B8, 31, 33),
        z(B7, 35, 38),
        z(A6, 40, 42),
    ],
};
const TBL_PQ7: BaseSlideTable = BaseSlideTable {
    bars: 40,
    const_frac: 0.084,
    zones: &[
        z(A1, 0, 4),
        z(B8, 7, 9),
        z(B7, 10, 12),
        z(B6, 13, 15),
        z(B5, 16, 18),
        z(B4, 20, 22),
        z(B3, 23, 25),
        z(B2, 26, 28),
        z(B1, 30, 32),
        z(B8, 33, 36),
        z(A7, 37, 40),
    ],
};
const TBL_PQ8: BaseSlideTable = BaseSlideTable {
    bars: 36,
    const_frac: 0.0895,
    zones: &[
        z(A1, 0, 4),
        z(B8, 5, 8),
        z(B7, 9, 11),
        z(B6, 12, 14),
        z(B5, 15, 17),
        z(B4, 19, 21),
        z(B3, 22, 24),
        z(B2, 25, 27),
        z(B1, 28, 32),
        z(A8, 33, 36),
    ],
};

// Fallback tables for non-standard adjacent straight slides (`line2`, `line8`, degenerate `line1`)
const TBL_LINE2_FALLBACK: BaseSlideTable = BaseSlideTable {
    bars: 7,
    const_frac: 0.465,
    zones: &[z_ns(A1, 0, 3), z(A2, 5, 7)],
};
const TBL_LINE8_FALLBACK: BaseSlideTable = BaseSlideTable {
    bars: 7,
    const_frac: 0.465,
    zones: &[z_ns(A1, 0, 3), z(A8, 5, 7)],
};
const TBL_LINE1_FALLBACK: BaseSlideTable = BaseSlideTable {
    bars: 7,
    const_frac: 0.465,
    zones: &[z(A1, 0, 7)],
};

#[inline]
const fn mirror_rel1(k: u8) -> u8 {
    if k == 1 {
        1
    } else {
        10 - k
    }
}

fn circle_table_by_rel1(rel1: u8) -> &'static BaseSlideTable {
    match rel1 {
        1 => &TBL_CIRCLE1,
        2 => &TBL_CIRCLE2,
        3 => &TBL_CIRCLE3,
        4 => &TBL_CIRCLE4,
        5 => &TBL_CIRCLE5,
        6 => &TBL_CIRCLE6,
        7 => &TBL_CIRCLE7,
        _ => &TBL_CIRCLE8,
    }
}

fn line_table_by_rel1(rel1: u8) -> &'static BaseSlideTable {
    match rel1 {
        1 => &TBL_LINE1_FALLBACK,
        2 => &TBL_LINE2_FALLBACK,
        3 => &TBL_LINE3,
        4 => &TBL_LINE4,
        5 => &TBL_LINE5,
        6 => &TBL_LINE6,
        7 => &TBL_LINE7,
        _ => &TBL_LINE8_FALLBACK,
    }
}

fn v_table_by_rel1(rel1: u8) -> &'static BaseSlideTable {
    match rel1 {
        1 => &TBL_V1,
        2 => &TBL_V2,
        3 => &TBL_V3,
        4 => &TBL_V4,
        5 => &TBL_LINE5,
        6 => &TBL_V6,
        7 => &TBL_V7,
        _ => &TBL_V8,
    }
}

fn pq_table_by_rel1(rel1: u8) -> &'static BaseSlideTable {
    match rel1 {
        1 => &TBL_PQ1,
        2 => &TBL_PQ2,
        3 => &TBL_PQ3,
        4 => &TBL_PQ4,
        5 => &TBL_PQ5,
        6 => &TBL_PQ6,
        7 => &TBL_PQ7,
        _ => &TBL_PQ8,
    }
}

fn ppqq_table_by_rel1(rel1: u8) -> &'static BaseSlideTable {
    match rel1 {
        1 => &TBL_PPQQ1,
        2 => &TBL_PPQQ2,
        3 => &TBL_PPQQ3,
        4 => &TBL_PPQQ4,
        5 => &TBL_PPQQ5,
        6 => &TBL_PPQQ6,
        7 => &TBL_PPQQ7,
        _ => &TBL_PPQQ8,
    }
}

fn l_table_by_rel1(rel1: u8) -> Option<&'static BaseSlideTable> {
    match rel1 {
        2 => Some(&TBL_L2),
        3 => Some(&TBL_L3),
        4 => Some(&TBL_L4),
        5 => Some(&TBL_L5),
        _ => None,
    }
}

fn instantiate_table(table: &BaseSlideTable, start_btn: u8, is_mirror: bool) -> (Vec<SlideHitArea>, u16, f32) {
    let inv_bars = 1.0 / (table.bars.max(1) as f32);
    let areas = table
        .zones
        .iter()
        .map(|rz| {
            let m0 = if is_mirror {
                mirror_abc_mask_around_0(rz.mask)
            } else {
                rz.mask
            };
            let mask = rotate_sensor_mask(m0, start_btn);
            SlideHitArea {
                sensor_mask: mask,
                push_u: (rz.on as f32 * inv_bars).clamp(0.0, 1.0),
                release_u: (rz.fin as f32 * inv_bars).clamp(0.0, 1.0),
                no_skip: rz.no_skip,
                is_last: false,
            }
        })
        .collect();
    (areas, table.bars, table.const_frac)
}

/// Instantiates the exact official MajdataPlay `SlideTable` (`areas`, `bars`, `const_frac`)
/// for any `SlideSegment`.
pub fn segment_slide_table(seg: SlideSegment) -> (Vec<SlideHitArea>, u16, f32) {
    let s = seg.start_btn % 8;
    let e = seg.end_btn % 8;
    let rel1 = ((e + 8 - s) % 8) + 1; // 1..=8

    match seg.shape {
        SlideShape::Straight => instantiate_table(line_table_by_rel1(rel1), s, false),
        SlideShape::ArcShort => {
            if rel1 <= 5 {
                instantiate_table(circle_table_by_rel1(rel1), s, false)
            } else {
                instantiate_table(circle_table_by_rel1(mirror_rel1(rel1)), s, true)
            }
        }
        SlideShape::ArcRight => {
            if is_top_half(s) {
                instantiate_table(circle_table_by_rel1(rel1), s, false)
            } else {
                instantiate_table(circle_table_by_rel1(mirror_rel1(rel1)), s, true)
            }
        }
        SlideShape::ArcLeft => {
            if !is_top_half(s) {
                instantiate_table(circle_table_by_rel1(rel1), s, false)
            } else {
                instantiate_table(circle_table_by_rel1(mirror_rel1(rel1)), s, true)
            }
        }
        SlideShape::CenterV => instantiate_table(v_table_by_rel1(rel1), s, false),
        SlideShape::LoopCCW => instantiate_table(pq_table_by_rel1(rel1), s, false),
        SlideShape::LoopCW => instantiate_table(pq_table_by_rel1(mirror_rel1(rel1)), s, true),
        SlideShape::GrandLoopCCW => instantiate_table(ppqq_table_by_rel1(rel1), s, false),
        SlideShape::GrandLoopCW => {
            instantiate_table(ppqq_table_by_rel1(mirror_rel1(rel1)), s, true)
        }
        SlideShape::ThunderS => instantiate_table(&TBL_S, s, false),
        SlideShape::ThunderZ => instantiate_table(&TBL_S, s, true),
        SlideShape::GrandV => {
            let mid = seg.mid_btn.unwrap_or((s + 2) % 8) % 8;
            let turn1 = ((mid + 8 - s) % 8) + 1;
            if turn1 == 7 {
                if let Some(tbl) = l_table_by_rel1(rel1) {
                    return instantiate_table(tbl, s, false);
                }
            } else if turn1 == 3 {
                if let Some(tbl) = l_table_by_rel1(mirror_rel1(rel1)) {
                    return instantiate_table(tbl, s, true);
                }
            }
            // Fallback for non-standard custom `V`: concatenate Straight(start->mid) + Straight(mid->end)
            let (mut a1, b1, _) = segment_slide_table(SlideSegment {
                shape: SlideShape::Straight,
                start_btn: s,
                end_btn: mid,
                mid_btn: None,
            });
            let (a2, b2, c2) = segment_slide_table(SlideSegment {
                shape: SlideShape::Straight,
                start_btn: mid,
                end_btn: e,
                mid_btn: None,
            });
            let total_bars = (b1 + b2).max(1);
            let f1 = b1 as f32 / total_bars as f32;
            let f2 = b2 as f32 / total_bars as f32;
            for a in &mut a1 {
                a.push_u *= f1;
                a.release_u *= f1;
            }
            let skip_first = !a1.is_empty() && !a2.is_empty() && a1.last().unwrap().sensor_mask == a2[0].sensor_mask;
            for a in a2.into_iter().skip(if skip_first { 1 } else { 0 }) {
                a1.push(SlideHitArea {
                    sensor_mask: a.sensor_mask,
                    push_u: (f1 + a.push_u * f2).clamp(0.0, 1.0),
                    release_u: (f1 + a.release_u * f2).clamp(0.0, 1.0),
                    no_skip: a.no_skip,
                    is_last: false,
                });
            }
            (a1, total_bars, (c2 * f2).clamp(0.05, 0.45))
        }
        SlideShape::Wifi => {
            // Center lane reference (WiFi uses `build_wifi_hit_lanes` for its 3 independent lanes)
            let inv = 1.0 / 11.0;
            let areas = vec![
                SlideHitArea {
                    sensor_mask: rotate_sensor_mask(A1, s),
                    push_u: 0.0,
                    release_u: 0.0,
                    no_skip: false,
                    is_last: false,
                },
                SlideHitArea {
                    sensor_mask: rotate_sensor_mask(B1, s),
                    push_u: 2.0 * inv,
                    release_u: 2.0 * inv,
                    no_skip: false,
                    is_last: false,
                },
                SlideHitArea {
                    sensor_mask: SC,
                    push_u: 4.0 * inv,
                    release_u: 4.0 * inv,
                    no_skip: false,
                    is_last: false,
                },
                SlideHitArea {
                    sensor_mask: rotate_sensor_mask(A5 | B5, s),
                    push_u: 7.0 * inv,
                    release_u: 7.0 * inv,
                    no_skip: false,
                    is_last: true,
                },
            ];
            (areas, 11, WIFI_SLIDE_CONST)
        }
    }
}

/// Returns `(sensor_mask, no_skip)` sequence for a single `SlideSegment` (helper for tests/diagnostics).
pub fn segment_hit_masks(seg: SlideSegment) -> Vec<(u64, bool)> {
    segment_slide_table(seg)
        .0
        .into_iter()
        .map(|a| (a.sensor_mask, a.no_skip))
        .collect()
}

/// Official MajdataPlay `WIFISLIDE_JUDGE_QUEUE` (Modern, `bars = 11`, `Const = 0.162870`):
/// - Lane 0 (`Left`):   `A1(0/0) -> B8(2/2) -> B7(4/4) -> A6|D6(7/7, isLast)`
/// - Lane 1 (`Center`): `A1(0/0) -> B1(2/2) -> C(4/4)  -> A5|B5(7/7, isLast)`
/// - Lane 2 (`Right`):  `A1(0/0) -> B2(2/2) -> B3(4/4) -> A4|D5(7/7, isLast)`
fn build_wifi_hit_lanes(seg: SlideSegment) -> [Vec<SlideHitArea>; 3] {
    let s = seg.start_btn % 8;
    let inv = 1.0 / 11.0;

    let make_lane = |masks: [u64; 4]| -> Vec<SlideHitArea> {
        let progs = [0.0f32, 2.0 * inv, 4.0 * inv, 7.0 * inv];
        (0..4)
            .map(|k| SlideHitArea {
                sensor_mask: rotate_sensor_mask(masks[k], s),
                push_u: progs[k],
                release_u: progs[k],
                no_skip: false,
                is_last: k == 3,
            })
            .collect()
    };

    [
        make_lane([A1, B8, B7, A6 | D6]),
        make_lane([A1, B1, SC, A5 | B5]),
        make_lane([A1, B2, B3, A4 | D5]),
    ]
}

impl SlidePath {
    pub fn build(segments: &[SlideSegment]) -> Self {
        let mut points: Vec<Point2> = Vec::new();
        let mut wifi_side_lanes = None;
        let mut wifi_hit_lanes = None;
        let mut seg_point_ends: Vec<usize> = Vec::with_capacity(segments.len());
        let mut raw_specs: Vec<(Vec<SlideHitArea>, u16, f32)> = Vec::with_capacity(segments.len());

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

            raw_specs.push(segment_slide_table(*seg));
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

        // Build official ConnectSlide per-segment sub-queues with exact `is_last` & `TotalJudgeQueueLen < 4` rules
        let seg_count = raw_specs.len();
        let mut segment_specs: Vec<SlideSegmentSpec> = Vec::with_capacity(seg_count);
        for (k, (mut areas, bars, const_frac)) in raw_specs.into_iter().enumerate() {
            let is_end = k + 1 == seg_count;
            for a in &mut areas {
                a.is_last = false;
            }
            if is_end {
                if let Some(last_area) = areas.last_mut() {
                    last_area.is_last = true;
                }
            }
            let seg_start_u = if k == 0 {
                0.0
            } else {
                segment_end_u.get(k - 1).copied().unwrap_or(0.0)
            };
            let seg_end_u = segment_end_u.get(k).copied().unwrap_or(1.0);
            segment_specs.push(SlideSegmentSpec {
                areas,
                bars,
                const_frac,
                seg_start_u,
                seg_end_u,
            });
        }

        // Official `SlideDrop.UpdateJudgeQueue` rule for chained slides (`K > 1`):
        // `total_judge_queue_len = sum_{k=0..K-2}(seg[k].len() - 1) + seg[K-1].len()`
        if seg_count > 1 {
            let total_judge_queue_len: usize = segment_specs[..seg_count - 1]
                .iter()
                .map(|s| s.areas.len().saturating_sub(1))
                .sum::<usize>()
                + segment_specs[seg_count - 1].areas.len();

            if total_judge_queue_len < 4 {
                if segment_specs[0].areas.len() >= 2 {
                    segment_specs[0].areas[0].no_skip = false;
                    segment_specs[0].areas[1].no_skip = true;
                }
                if segment_specs[seg_count - 1].areas.len() >= 2 {
                    segment_specs[seg_count - 1].areas[0].no_skip = true;
                    segment_specs[seg_count - 1].areas[1].no_skip = false;
                }
            } else {
                for spec in &mut segment_specs {
                    for area in &mut spec.areas {
                        area.no_skip = false;
                    }
                }
            }
        }

        // Flatten hit_areas for backward-compatible inspection & checkpoint visualization
        let mut hit_areas: Vec<SlideHitArea> = Vec::new();
        for spec in &segment_specs {
            let span = spec.seg_end_u - spec.seg_start_u;
            for (z_idx, a) in spec.areas.iter().enumerate() {
                if z_idx == 0
                    && !hit_areas.is_empty()
                    && hit_areas.last().unwrap().sensor_mask == a.sensor_mask
                {
                    continue;
                }
                hit_areas.push(SlideHitArea {
                    sensor_mask: a.sensor_mask,
                    push_u: (spec.seg_start_u + a.push_u * span).clamp(0.0, 1.0),
                    release_u: (spec.seg_start_u + a.release_u * span).clamp(0.0, 1.0),
                    no_skip: a.no_skip,
                    is_last: a.is_last,
                });
            }
        }

        let last_zone_fraction = if wifi_hit_lanes.is_some() {
            WIFI_SLIDE_CONST
        } else {
            segment_specs
                .last()
                .map(|s| s.const_frac)
                .unwrap_or(0.15)
        };

        let total_bar_weight = if wifi_hit_lanes.is_some() {
            WIFI_BAR_WEIGHT
        } else {
            segment_specs
                .iter()
                .map(|s| (s.bars as f32) + 1.0)
                .sum::<f32>()
                .max(1.0)
        };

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
            segment_specs,
            wifi_hit_lanes,
            last_zone_fraction,
            total_bar_weight,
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
