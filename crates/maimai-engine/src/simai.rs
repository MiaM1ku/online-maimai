use crate::geometry::{
    mirror_button_h, mirror_button_v, touch_sensor_neighbors_mask, SlidePath, SlideSegment,
    SlideShape, TouchZone,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum NoteKind {
    Tap,
    Hold,
    Slide,
    Touch,
    TouchHold,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChartNote {
    pub id: u32,
    pub kind: NoteKind,
    /// Target hit time in seconds (Tap/Hold head/Slide star/Touch/TouchHold start)
    pub time: f64,
    /// Button 0..8 for Tap/Hold/Slide; unused for Touch/TouchHold
    pub button: u8,
    /// Touch zone for Touch/TouchHold
    pub touch_zone: Option<TouchZone>,
    /// Hold duration in seconds (for Hold and TouchHold)
    pub hold_duration: f64,
    /// Slide start delay after star tap (seconds)
    pub slide_delay: f64,
    /// Slide travel duration (seconds)
    pub slide_duration: f64,
    /// Slide segments (for Slide)
    pub slide_segments: Vec<SlideSegment>,
    /// Precomputed smooth path + checkpoints (for Slide)
    pub slide_path: Option<SlidePath>,
    /// Break note flag
    pub is_break: bool,
    /// EX note flag
    pub is_ex: bool,
    /// Simultaneous (EACH) yellow color flag
    pub is_each: bool,
    /// Force star visual on Tap (or Slide head)
    pub is_star: bool,
    /// Slide without visible/judged star tap (`?` or `!` or secondary chain head)
    pub is_slide_no_head: bool,
    /// Slide appears instantaneously at full opacity (`!` modifier vs normal `?` fade-in)
    #[serde(default)]
    pub is_slide_instant: bool,
    /// Optional per-segment durations when custom simai chain specifies per-segment brackets
    #[serde(default)]
    pub slide_seg_durations: Vec<f64>,
    /// Fireworks effect on Touch/TouchHold (`f`)
    pub has_fireworks: bool,
    /// Break flag specifically on the slide body (for `*` or `b` after duration)
    pub is_slide_break: bool,
    /// Local BPM at this note (for fallback star spin speed)
    pub bpm: f64,
    /// Total bar weight `sum(seg.bars + 1)` (`20.0` for WiFi) attached to Slide head stars
    /// for official `RotateSpeed = min(9.25711 * total_slide_len / total_dur, 1080) deg/s`.
    #[serde(default)]
    pub slide_bar_weight: f32,
    /// Standalone `$$` fake-rotating star tap (`440 deg/s` vs `$` non-rotating `0 deg/s`)
    #[serde(default)]
    pub is_fake_rotate: bool,
    /// Official `TouchGroup` ID for simultaneous (`<=2ms`) connected `Touch` + `TouchHold` notes (>=2)
    #[serde(default)]
    pub touch_group_id: Option<u32>,
    /// Official `TouchHoldGroup` ID for simultaneous (`<=2ms`) connected `TouchHold` notes (>=2)
    #[serde(default)]
    pub touch_hold_group_id: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DifficultyInfo {
    pub slot: u8,
    pub name: String,
    pub level: String,
    pub designer: String,
    pub raw_inote: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimaiSong {
    pub title: String,
    pub artist: String,
    pub whole_bpm: f64,
    pub first_offset: f64,
    pub difficulties: Vec<DifficultyInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedChart {
    pub title: String,
    pub artist: String,
    pub difficulty_name: String,
    pub level: String,
    pub designer: String,
    pub bpm: f64,
    pub duration: f64,
    pub notes: Vec<ChartNote>,
}

/// Parses a `maidata.txt` file into song metadata + available difficulties.
pub fn parse_maidata(text: &str) -> SimaiSong {
    let mut fields: HashMap<String, String> = HashMap::new();
    let mut current_key: Option<String> = None;
    let mut current_val = String::new();

    for raw_line in text.lines() {
        let line = raw_line.trim_end_matches('\r');
        if let Some(rest) = line.strip_prefix('&') {
            if let Some(eq) = rest.find('=') {
                if let Some(k) = current_key.take() {
                    fields.insert(k, current_val.trim().to_string());
                    current_val.clear();
                }
                let key = rest[..eq].trim().to_ascii_lowercase();
                let val = rest[eq + 1..].to_string();
                current_key = Some(key);
                current_val.push_str(&val);
                continue;
            }
        }
        if current_key.is_some() {
            if !current_val.is_empty() {
                current_val.push('\n');
            }
            current_val.push_str(line);
        }
    }
    if let Some(k) = current_key.take() {
        fields.insert(k, current_val.trim().to_string());
    }

    let title = fields
        .get("title")
        .cloned()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Untitled Chart".to_string());
    let artist = fields
        .get("artist")
        .cloned()
        .unwrap_or_else(|| "Unknown Artist".to_string());
    let whole_bpm = fields
        .get("wholebpm")
        .or_else(|| fields.get("bpm"))
        .and_then(|s| s.trim().parse::<f64>().ok())
        .filter(|b| *b > 0.0)
        .unwrap_or(120.0);
    let first_offset = fields
        .get("first")
        .and_then(|s| s.trim().parse::<f64>().ok())
        .unwrap_or(0.0);
    let default_des = fields.get("des").cloned().unwrap_or_default();

    let slot_names = [
        (1u8, "EASY"),
        (2, "BASIC"),
        (3, "ADVANCED"),
        (4, "EXPERT"),
        (5, "MASTER"),
        (6, "Re:MASTER"),
        (7, "ORIGINAL"),
    ];

    let mut difficulties = Vec::new();
    for (slot, default_name) in slot_names {
        let inote_key = format!("inote_{}", slot);
        if let Some(raw_inote) = fields.get(&inote_key) {
            if !raw_inote.trim().is_empty() {
                let level = fields
                    .get(&format!("lv_{}", slot))
                    .cloned()
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "?".to_string());
                let designer = fields
                    .get(&format!("des_{}", slot))
                    .cloned()
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| default_des.clone());
                difficulties.push(DifficultyInfo {
                    slot,
                    name: default_name.to_string(),
                    level,
                    designer,
                    raw_inote: raw_inote.clone(),
                });
            }
        }
    }

    // Fallback: if someone pasted raw simai notes without `&inote_N=`
    if difficulties.is_empty() && !text.trim().is_empty() && !text.contains("&inote_") {
        difficulties.push(DifficultyInfo {
            slot: 5,
            name: "MASTER".to_string(),
            level: "?".to_string(),
            designer: default_des,
            raw_inote: text.to_string(),
        });
    }

    SimaiSong {
        title,
        artist,
        whole_bpm,
        first_offset,
        difficulties,
    }
}

/// Parses a single difficulty's simai note string into timed `ParsedChart`.
pub fn parse_simai_chart(
    song: &SimaiSong,
    diff_slot: u8,
    h_mirror: bool,
    v_mirror: bool,
) -> Result<ParsedChart, String> {
    let diff = song
        .difficulties
        .iter()
        .find(|d| d.slot == diff_slot)
        .or_else(|| song.difficulties.first())
        .ok_or_else(|| "No chart difficulty found in maidata".to_string())?;

    let mut notes = parse_inote(&diff.raw_inote, song.whole_bpm, song.first_offset)?;

    // Apply mirroring if requested
    if h_mirror || v_mirror {
        for note in &mut notes {
            if h_mirror {
                note.button = mirror_button_h(note.button);
                note.touch_zone = note.touch_zone.map(|z| z.mirror_h());
                for seg in &mut note.slide_segments {
                    *seg = seg.mirror_h();
                }
            }
            if v_mirror {
                note.button = mirror_button_v(note.button);
                note.touch_zone = note.touch_zone.map(|z| z.mirror_v());
                for seg in &mut note.slide_segments {
                    *seg = seg.mirror_v();
                }
            }
            if note.kind == NoteKind::Slide && !note.slide_segments.is_empty() {
                note.slide_path = Some(SlidePath::build(&note.slide_segments));
            }
        }
    }

    // Sort by time, then deterministic id
    notes.sort_by(|a, b| {
        a.time
            .partial_cmp(&b.time)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.id.cmp(&b.id))
    });

    // Assign sequential IDs & detect EACH (simultaneous notes within 1ms)
    for (i, n) in notes.iter_mut().enumerate() {
        n.id = i as u32;
    }

    let len = notes.len();
    let mut i = 0;
    while i < len {
        let mut j = i + 1;
        while j < len && (notes[j].time - notes[i].time).abs() < 0.002 {
            j += 1;
        }
        // Count independent heads at this timestamp:
        // - all non-Slide notes (Tap, Hold, Touch, TouchHold — including Slide head stars)
        // - any no-head Slide (`?` / `!`) that does NOT have a matching Tap star on the same button
        let mut active_count = 0usize;
        for k in i..j {
            if notes[k].kind != NoteKind::Slide {
                active_count += 1;
            } else {
                let has_head_tap = (i..j).any(|m| {
                    notes[m].kind == NoteKind::Tap
                        && notes[m].is_star
                        && notes[m].button == notes[k].button
                });
                if !has_head_tap {
                    active_count += 1;
                }
            }
        }
        if active_count >= 2 {
            for note in &mut notes[i..j] {
                note.is_each = true;
            }
        }
        i = j;
    }

    // Assign official `TouchGroup` & `TouchHoldGroup` IDs via BFS over 33-sensor `TOUCH_GROUPS`
    assign_touch_groups(&mut notes);

    // Compute total chart duration (last note end + 2.5s outro)
    let mut max_time = 5.0f64;
    for n in &notes {
        let end_t = match n.kind {
            NoteKind::Tap | NoteKind::Touch => n.time,
            NoteKind::Hold | NoteKind::TouchHold => n.time + n.hold_duration,
            NoteKind::Slide => n.time + n.slide_delay + n.slide_duration,
        };
        if end_t > max_time {
            max_time = end_t;
        }
    }

    Ok(ParsedChart {
        title: song.title.clone(),
        artist: song.artist.clone(),
        difficulty_name: diff.name.clone(),
        level: diff.level.clone(),
        designer: diff.designer.clone(),
        bpm: song.whole_bpm,
        duration: max_time + 2.5,
        notes,
    })
}

fn parse_inote(raw: &str, initial_bpm: f64, first_offset: f64) -> Result<Vec<ChartNote>, String> {
    // Strip comments (// to end of line) and whitespace
    let mut cleaned = String::with_capacity(raw.len());
    for line in raw.lines() {
        let code = match line.find("//") {
            Some(idx) => &line[..idx],
            None => line,
        };
        for ch in code.chars() {
            if !ch.is_whitespace() {
                cleaned.push(ch);
            }
        }
    }

    let mut notes: Vec<ChartNote> = Vec::new();
    let mut next_id = 0u32;
    let mut bpm = if initial_bpm > 0.0 { initial_bpm } else { 120.0 };
    let mut divisor = 4.0f64;
    let mut custom_step_sec: Option<f64> = None;
    let mut current_time = first_offset.max(0.0);

    // Split on top-level commas (outside `()`, `{}`, `[]`)
    let tokens = split_top_level(&cleaned, ',');

    for raw_tok in tokens {
        let mut s = raw_tok.as_str();
        if s.is_empty() {
            current_time += step_duration(bpm, divisor, custom_step_sec);
            continue;
        }

        // Stop at End marker 'E' (when standalone, not E1..E8 touch!)
        if s == "E" {
            break;
        }

        // Consume leading BPM `(150)` and divisor `{8}` / `{#0.5}` tags (may appear multiple times or interleaved)
        loop {
            if s.starts_with('(') {
                if let Some(close) = s.find(')') {
                    let inner = &s[1..close];
                    if let Ok(new_bpm) = inner.parse::<f64>() {
                        if new_bpm > 0.0 {
                            bpm = new_bpm;
                        }
                    }
                    s = &s[close + 1..];
                    continue;
                }
            }
            if s.starts_with('{') {
                if let Some(close) = s.find('}') {
                    let inner = &s[1..close];
                    if let Some(sec_str) = inner.strip_prefix('#') {
                        if let Ok(sec) = sec_str.parse::<f64>() {
                            if sec >= 0.0 {
                                custom_step_sec = Some(sec);
                            }
                        }
                    } else if let Ok(div) = inner.parse::<f64>() {
                        if div > 0.0 {
                            divisor = div;
                            custom_step_sec = None;
                        }
                    }
                    s = &s[close + 1..];
                    continue;
                }
            }
            break;
        }

        if s == "E" {
            break;
        }

        if !s.is_empty() {
            // Handle pseudo-each backtick `` ` `` (slight offset of ~1/60s or 16ms)
            let pseudo_groups = split_top_level(s, '`');
            for (p_idx, p_group) in pseudo_groups.iter().enumerate() {
                let t = current_time + (p_idx as f64) * (1.0 / 60.0);
                // Split simultaneous notes by `/`
                let sim_items = split_top_level(p_group, '/');
                for item in sim_items {
                    if item.is_empty() {
                        continue;
                    }
                    // Handle shorthand simultaneous taps like `15` or `1234` (only pure digits 1..8)
                    if item.len() >= 2 && item.chars().all(|c| ('1'..='8').contains(&c)) {
                        for c in item.chars() {
                            let btn = (c as u8) - b'1';
                            notes.push(make_tap(next_id, t, btn, false, false, false, bpm));
                            next_id += 1;
                        }
                        continue;
                    }
                    parse_note_item(&item, t, bpm, &mut next_id, &mut notes);
                }
            }
        }

        current_time += step_duration(bpm, divisor, custom_step_sec);
    }

    Ok(notes)
}

fn step_duration(bpm: f64, divisor: f64, custom_step_sec: Option<f64>) -> f64 {
    if let Some(sec) = custom_step_sec {
        sec
    } else {
        (60.0 / bpm) * (4.0 / divisor)
    }
}

fn split_top_level(input: &str, delim: char) -> Vec<String> {
    let mut out = Vec::new();
    let mut buf = String::new();
    let mut paren = 0i32;
    let mut brace = 0i32;
    let mut bracket = 0i32;

    for ch in input.chars() {
        match ch {
            '(' => paren += 1,
            ')' => paren = (paren - 1).max(0),
            '{' => brace += 1,
            '}' => brace = (brace - 1).max(0),
            '[' => bracket += 1,
            ']' => bracket = (bracket - 1).max(0),
            c if c == delim && paren == 0 && brace == 0 && bracket == 0 => {
                out.push(std::mem::take(&mut buf));
                continue;
            }
            _ => {}
        }
        buf.push(ch);
    }
    out.push(buf);
    out
}

fn make_tap(
    id: u32,
    time: f64,
    button: u8,
    is_break: bool,
    is_ex: bool,
    is_star: bool,
    bpm: f64,
) -> ChartNote {
    ChartNote {
        id,
        kind: NoteKind::Tap,
        time,
        button,
        touch_zone: None,
        hold_duration: 0.0,
        slide_delay: 0.0,
        slide_duration: 0.0,
        slide_segments: Vec::new(),
        slide_path: None,
        is_break,
        is_ex,
        is_each: false,
        is_star,
        is_slide_no_head: false,
        is_slide_instant: false,
        slide_seg_durations: Vec::new(),
        has_fireworks: false,
        is_slide_break: false,
        bpm,
        slide_bar_weight: 0.0,
        is_fake_rotate: false,
        touch_group_id: None,
        touch_hold_group_id: None,
    }
}

fn parse_note_item(
    item: &str,
    time: f64,
    bpm: f64,
    next_id: &mut u32,
    out: &mut Vec<ChartNote>,
) {
    let bytes = item.as_bytes();
    if bytes.is_empty() {
        return;
    }

    // 1. Touch or TouchHold: starts with A, B, C, D, E
    let first_ch = (bytes[0] as char).to_ascii_uppercase();
    if matches!(first_ch, 'A' | 'B' | 'C' | 'D' | 'E') {
        let (zone, rest) = if first_ch == 'C' {
            let mut idx = 1;
            if idx < bytes.len() && (bytes[idx] == b'1' || bytes[idx] == b'2') {
                idx += 1;
            }
            (TouchZone { sensor: 16 }, &item[idx..])
        } else if bytes.len() >= 2 && (b'1'..=b'8').contains(&bytes[1]) {
            let num = bytes[1] - b'0';
            match TouchZone::from_group_index(first_ch, num) {
                Some(z) => (z, &item[2..]),
                None => return,
            }
        } else {
            return;
        };

        let has_fireworks = rest.contains('f') || rest.contains('F');
        let is_hold = rest.contains('h') || rest.contains('H');
        if is_hold {
            let hold_dur = extract_bracket(rest)
                .map(|b| parse_duration_bracket(b, bpm).1)
                .unwrap_or(0.0);
            out.push(ChartNote {
                id: *next_id,
                kind: NoteKind::TouchHold,
                time,
                button: 0,
                touch_zone: Some(zone),
                hold_duration: hold_dur,
                slide_delay: 0.0,
                slide_duration: 0.0,
                slide_segments: Vec::new(),
                slide_path: None,
                is_break: false,
                is_ex: false,
                is_each: false,
                is_star: false,
                is_slide_no_head: false,
                is_slide_instant: false,
                slide_seg_durations: Vec::new(),
                has_fireworks,
                is_slide_break: false,
                bpm,
                slide_bar_weight: 0.0,
                is_fake_rotate: false,
                touch_group_id: None,
                touch_hold_group_id: None,
            });
            *next_id += 1;
        } else {
            out.push(ChartNote {
                id: *next_id,
                kind: NoteKind::Touch,
                time,
                button: 0,
                touch_zone: Some(zone),
                hold_duration: 0.0,
                slide_delay: 0.0,
                slide_duration: 0.0,
                slide_segments: Vec::new(),
                slide_path: None,
                is_break: false,
                is_ex: false,
                is_each: false,
                is_star: false,
                is_slide_no_head: false,
                is_slide_instant: false,
                slide_seg_durations: Vec::new(),
                has_fireworks,
                is_slide_break: false,
                bpm,
                slide_bar_weight: 0.0,
                is_fake_rotate: false,
                touch_group_id: None,
                touch_hold_group_id: None,
            });
            *next_id += 1;
        }
        return;
    }

    // 2. Outer button note: starts with 1..8 (optionally preceded by `*`)
    let mut s = item;
    let mut force_star = false;
    if let Some(stripped) = s.strip_prefix('*') {
        force_star = true;
        s = stripped;
    }
    let b0 = match s.as_bytes().first().copied() {
        Some(b) if (b'1'..=b'8').contains(&b) => b,
        _ => return,
    };
    let start_btn = b0 - b'1';
    let rest = &s[1..];

    // Check if this is a Slide (contains any slide shape character)
    if contains_slide_shape(rest) {
        parse_slide_item(start_btn, rest, time, bpm, next_id, out);
        return;
    }

    // Check if this is a Hold (contains `h`)
    if rest.contains('h') || rest.contains('H') {
        let is_break = rest.contains('b') || rest.contains('B');
        let is_ex = rest.contains('x') || rest.contains('X');
        let hold_dur = extract_bracket(rest)
            .map(|b| parse_duration_bracket(b, bpm).1)
            .unwrap_or(0.0);
        out.push(ChartNote {
            id: *next_id,
            kind: NoteKind::Hold,
            time,
            button: start_btn,
            touch_zone: None,
            hold_duration: hold_dur,
            slide_delay: 0.0,
            slide_duration: 0.0,
            slide_segments: Vec::new(),
            slide_path: None,
            is_break,
            is_ex,
            is_each: false,
            is_star: false,
            is_slide_no_head: false,
            is_slide_instant: false,
            slide_seg_durations: Vec::new(),
            has_fireworks: false,
            is_slide_break: false,
            bpm,
            slide_bar_weight: 0.0,
            is_fake_rotate: false,
            touch_group_id: None,
            touch_hold_group_id: None,
        });
        *next_id += 1;
        return;
    }

    // Otherwise: standard Tap (with optional b, x, $, $$, @)
    let is_break = rest.contains('b') || rest.contains('B');
    let is_ex = rest.contains('x') || rest.contains('X');
    let is_fake_rotate = rest.contains("$$");
    let is_star = force_star || rest.contains('$');
    let mut tap = make_tap(*next_id, time, start_btn, is_break, is_ex, is_star, bpm);
    tap.is_fake_rotate = is_fake_rotate;
    out.push(tap);
    *next_id += 1;
}

fn contains_slide_shape(s: &str) -> bool {
    let mut in_bracket = false;
    for ch in s.chars() {
        if ch == '[' {
            in_bracket = true;
            continue;
        }
        if ch == ']' {
            in_bracket = false;
            continue;
        }
        if !in_bracket
            && matches!(
                ch,
                '-' | '^' | '<' | '>' | 'v' | 'V' | 'p' | 'q' | 's' | 'z' | 'w'
            )
        {
            return true;
        }
    }
    false
}

fn parse_slide_item(
    start_btn: u8,
    rest: &str,
    time: f64,
    bpm: f64,
    next_id: &mut u32,
    out: &mut Vec<ChartNote>,
) {
    // Extract head modifiers before the first slide shape char
    let shape_pos = rest
        .char_indices()
        .find(|(_, c)| {
            matches!(
                c,
                '-' | '^' | '<' | '>' | 'v' | 'V' | 'p' | 'q' | 's' | 'z' | 'w'
            )
        })
        .map(|(i, _)| i)
        .unwrap_or(rest.len());

    let head_mods = &rest[..shape_pos];
    let body_all = &rest[shape_pos..];

    let head_break = head_mods.contains('b') || head_mods.contains('B');
    let head_ex = head_mods.contains('x') || head_mods.contains('X');
    let is_instant = head_mods.contains('!');
    let no_head = head_mods.contains('?') || is_instant;

    // Multiple slides from the same head are separated by `*`
    let tracks = split_top_level(body_all, '*');
    let mut built_tracks = Vec::new();
    for track in tracks {
        if track.is_empty() {
            continue;
        }
        if let Some((segments, delay, duration, seg_durations, slide_break, slide_ex)) =
            parse_slide_track(start_btn, &track, bpm)
        {
            let path = SlidePath::build(&segments);
            built_tracks.push((
                segments,
                path,
                delay,
                duration,
                seg_durations,
                slide_break,
                slide_ex,
            ));
        }
    }

    // Emit the Star Tap head unless `?` or `!` suppresses it.
    // Attach the first slide's duration & bar weight so the approaching Star Tap rotates at the
    // exact official `RotateSpeed = min(9.25711 * total_slide_len / total_dur, 1080) deg/s`.
    if !no_head {
        let mut head = make_tap(
            *next_id,
            time,
            start_btn,
            head_break,
            head_ex,
            true,
            bpm,
        );
        if let Some((_, first_path, _, first_dur, _, _, _)) = built_tracks.first() {
            head.slide_duration = (*first_dur).max(0.05);
            head.slide_bar_weight = first_path.total_bar_weight;
        }
        out.push(head);
        *next_id += 1;
    }

    // Official SDGB_160 rule: multiple `*` slide branches sharing one head are EACH (yellow)!
    let multi_branch_each = built_tracks.len() >= 2;
    for (segments, path, delay, duration, seg_durations, slide_break, slide_ex) in built_tracks {
        out.push(ChartNote {
            id: *next_id,
            kind: NoteKind::Slide,
            time,
            button: start_btn,
            touch_zone: None,
            hold_duration: 0.0,
            slide_delay: delay,
            slide_duration: duration.max(0.05),
            slide_segments: segments,
            slide_path: Some(path),
            is_break: slide_break,
            is_ex: slide_ex,
            is_each: multi_branch_each,
            is_star: true,
            is_slide_no_head: no_head,
            is_slide_instant: is_instant,
            slide_seg_durations: seg_durations,
            has_fireworks: false,
            is_slide_break: slide_break,
            bpm,
            slide_bar_weight: 0.0,
            is_fake_rotate: false,
            touch_group_id: None,
            touch_hold_group_id: None,
        });
        *next_id += 1;
    }
}

fn parse_slide_track(
    initial_btn: u8,
    track: &str,
    bpm: f64,
) -> Option<(Vec<SlideSegment>, f64, f64, Vec<f64>, bool, bool)> {
    let mut segments = Vec::new();
    let mut seg_brackets: Vec<Option<f64>> = Vec::new();
    let mut cur_btn = initial_btn;
    let bytes = track.as_bytes();
    let mut i = 0usize;
    let mut total_delay: Option<f64> = None;
    let mut total_duration = 0.0f64;
    let mut is_break = false;
    let mut is_ex = false;

    while i < bytes.len() {
        let ch = bytes[i] as char;
        match ch {
            '[' => {
                // Parse bracket `[...]`
                if let Some(rel_close) = track[i..].find(']') {
                    let inner = &track[i + 1..i + rel_close];
                    let (delay, dur) = parse_duration_bracket(inner, bpm);
                    if total_delay.is_none() {
                        total_delay = Some(delay);
                    }
                    total_duration += dur;
                    if let Some(last_slot) = seg_brackets.last_mut() {
                        *last_slot = Some(last_slot.unwrap_or(0.0) + dur);
                    }
                    i += rel_close + 1;
                    continue;
                } else {
                    break;
                }
            }
            'b' | 'B' => {
                is_break = true;
                i += 1;
                continue;
            }
            'x' | 'X' => {
                is_ex = true;
                i += 1;
                continue;
            }
            '-' | '^' | '<' | '>' | 'v' | 's' | 'z' | 'w' => {
                let shape = match ch {
                    '-' => SlideShape::Straight,
                    '^' => SlideShape::ArcShort,
                    '<' => SlideShape::ArcLeft,
                    '>' => SlideShape::ArcRight,
                    'v' => SlideShape::CenterV,
                    's' => SlideShape::ThunderS,
                    'z' => SlideShape::ThunderZ,
                    _ => SlideShape::Wifi,
                };
                i += 1;
                if i < bytes.len() && (b'1'..=b'8').contains(&bytes[i]) {
                    let end_btn = bytes[i] - b'1';
                    i += 1;
                    segments.push(SlideSegment {
                        shape,
                        start_btn: cur_btn,
                        end_btn,
                        mid_btn: None,
                    });
                    seg_brackets.push(None);
                    cur_btn = end_btn;
                }
            }
            'p' | 'q' => {
                let is_double = i + 1 < bytes.len() && bytes[i + 1] == bytes[i];
                let shape = match (ch, is_double) {
                    ('p', false) => SlideShape::LoopCCW,
                    ('p', true) => SlideShape::GrandLoopCCW,
                    ('q', false) => SlideShape::LoopCW,
                    _ => SlideShape::GrandLoopCW,
                };
                i += if is_double { 2 } else { 1 };
                if i < bytes.len() && (b'1'..=b'8').contains(&bytes[i]) {
                    let end_btn = bytes[i] - b'1';
                    i += 1;
                    segments.push(SlideSegment {
                        shape,
                        start_btn: cur_btn,
                        end_btn,
                        mid_btn: None,
                    });
                    seg_brackets.push(None);
                    cur_btn = end_btn;
                }
            }
            'V' => {
                // Grand V: `V<mid><end>`
                i += 1;
                if i + 1 < bytes.len()
                    && (b'1'..=b'8').contains(&bytes[i])
                    && (b'1'..=b'8').contains(&bytes[i + 1])
                {
                    let mid_btn = bytes[i] - b'1';
                    let end_btn = bytes[i + 1] - b'1';
                    i += 2;
                    segments.push(SlideSegment {
                        shape: SlideShape::GrandV,
                        start_btn: cur_btn,
                        end_btn,
                        mid_btn: Some(mid_btn),
                    });
                    seg_brackets.push(None);
                    cur_btn = end_btn;
                }
            }
            _ => {
                i += 1;
            }
        }
    }

    if segments.is_empty() {
        return None;
    }

    let default_delay = 60.0 / bpm; // 1 beat wait before star starts moving (official maimai rule!)
    let delay = total_delay.unwrap_or(default_delay);
    let duration = if total_duration > 0.0 {
        total_duration
    } else {
        60.0 / bpm
    };

    // If every segment in a multi-segment chain specified its own explicit duration bracket
    // (e.g. `1-3[8:1]-5[4:1]`), preserve per-segment durations; otherwise leave empty so the
    // engine uses official `ConnectSlide` constant arc-length velocity across the whole chain.
    let explicit_per_seg =
        segments.len() >= 2 && seg_brackets.iter().all(|d| d.unwrap_or(0.0) > 0.0);
    let seg_durations = if explicit_per_seg {
        seg_brackets.into_iter().map(|d| d.unwrap_or(0.0)).collect()
    } else {
        Vec::new()
    };

    Some((segments, delay, duration, seg_durations, is_break, is_ex))
}

fn extract_bracket(s: &str) -> Option<&str> {
    let start = s.find('[')?;
    let end = s[start..].find(']')? + start;
    Some(&s[start + 1..end])
}

/// Parses simai duration brackets into `(delay_seconds, duration_seconds)`:
/// - `4:1`             -> default 1-beat delay, duration = 1 quarter-note
/// - `150#4:1`         -> override BPM=150: delay = 1 beat @150, duration = 1 quarter @150
/// - `0.5##1.0`        -> custom delay=0.5s, duration=1.0s
/// - `0.5##4:1`        -> custom delay=0.5s, duration=1 quarter @bpm
/// - `#0.75`           -> default 1-beat delay, duration=0.75s
fn parse_duration_bracket(inner: &str, current_bpm: f64) -> (f64, f64) {
    let default_delay = 60.0 / current_bpm.max(1.0);

    // Case 1: `delay##dur`
    if let Some((left, right)) = inner.split_once("##") {
        let delay = left.trim().parse::<f64>().unwrap_or(default_delay);
        let dur = if let Some((a, b)) = right.split_once(':') {
            beat_ratio_to_sec(a, b, current_bpm)
        } else {
            right.trim().parse::<f64>().unwrap_or(default_delay)
        };
        return (delay.max(0.0), dur.max(0.0));
    }

    // Case 2: `#seconds`
    if let Some(sec_str) = inner.strip_prefix('#') {
        let dur = sec_str.trim().parse::<f64>().unwrap_or(0.0);
        return (default_delay, dur.max(0.0));
    }

    // Case 3: `overrideBpm#div:count` or `overrideBpm#seconds`
    if let Some((bpm_str, right)) = inner.split_once('#') {
        let ov_bpm = bpm_str.trim().parse::<f64>().unwrap_or(current_bpm).max(1.0);
        let delay = 60.0 / ov_bpm;
        let dur = if let Some((a, b)) = right.split_once(':') {
            beat_ratio_to_sec(a, b, ov_bpm)
        } else {
            right.trim().parse::<f64>().unwrap_or(delay)
        };
        return (delay, dur.max(0.0));
    }

    // Case 4: `div:count`
    if let Some((a, b)) = inner.split_once(':') {
        return (default_delay, beat_ratio_to_sec(a, b, current_bpm));
    }

    // Fallback: direct number of seconds
    let dur = inner.trim().parse::<f64>().unwrap_or(default_delay);
    (default_delay, dur.max(0.0))
}

fn beat_ratio_to_sec(div_str: &str, count_str: &str, bpm: f64) -> f64 {
    let div = div_str.trim().parse::<f64>().unwrap_or(4.0).max(0.001);
    let count = count_str.trim().parse::<f64>().unwrap_or(1.0).max(0.0);
    (60.0 / bpm.max(1.0)) * (4.0 / div) * count
}

/// Partitions simultaneous (`<= 2ms`) `Touch` + `TouchHold` notes into BFS connected components
/// over the official 33-sensor `TOUCH_GROUPS` adjacency graph (`NoteLoader.AllocTouchGroup` /
/// `AllocTouchHoldGroup`). Components with `>= 2` members receive a shared group ID.
fn assign_touch_groups(notes: &mut [ChartNote]) {
    let len = notes.len();
    let mut next_touch_gid = 0u32;
    let mut next_hold_gid = 0u32;

    let mut i = 0;
    while i < len {
        let mut j = i + 1;
        while j < len && (notes[j].time - notes[i].time).abs() <= 0.002 {
            j += 1;
        }

        // 1. Head `TouchGroup` (both `Touch` and `TouchHold` participate together)
        let touch_indices: Vec<usize> = (i..j)
            .filter(|&k| {
                matches!(notes[k].kind, NoteKind::Touch | NoteKind::TouchHold)
                    && notes[k].touch_zone.is_some()
            })
            .collect();
        if touch_indices.len() >= 2 {
            let comps = bfs_sensor_components(&touch_indices, notes);
            for comp in comps {
                if comp.len() >= 2 {
                    let gid = next_touch_gid;
                    next_touch_gid += 1;
                    for idx in comp {
                        notes[idx].touch_group_id = Some(gid);
                    }
                }
            }
        }

        // 2. Body `TouchHoldGroup` (`TouchHold` only)
        let hold_indices: Vec<usize> = (i..j)
            .filter(|&k| notes[k].kind == NoteKind::TouchHold && notes[k].touch_zone.is_some())
            .collect();
        if hold_indices.len() >= 2 {
            let comps = bfs_sensor_components(&hold_indices, notes);
            for comp in comps {
                if comp.len() >= 2 {
                    let hgid = next_hold_gid;
                    next_hold_gid += 1;
                    for idx in comp {
                        notes[idx].touch_hold_group_id = Some(hgid);
                    }
                }
            }
        }

        i = j;
    }
}

fn bfs_sensor_components(indices: &[usize], notes: &[ChartNote]) -> Vec<Vec<usize>> {
    let m = indices.len();
    let mut visited = vec![false; m];
    let mut components = Vec::new();
    let mut queue = Vec::with_capacity(m);

    for start in 0..m {
        if visited[start] {
            continue;
        }
        visited[start] = true;
        queue.clear();
        queue.push(start);
        let mut comp = Vec::new();
        let mut q_head = 0;
        while q_head < queue.len() {
            let cur = queue[q_head];
            q_head += 1;
            let cur_note_idx = indices[cur];
            comp.push(cur_note_idx);
            let cur_sensor = notes[cur_note_idx].touch_zone.unwrap().sensor;
            let adj_mask = touch_sensor_neighbors_mask(cur_sensor) | (1u64 << cur_sensor);

            for other in 0..m {
                if visited[other] {
                    continue;
                }
                let other_sensor = notes[indices[other]].touch_zone.unwrap().sensor;
                if (adj_mask & (1u64 << other_sensor)) != 0 {
                    visited[other] = true;
                    queue.push(other);
                }
            }
        }
        components.push(comp);
    }

    components
}
