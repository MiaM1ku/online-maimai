export type NoteKind = 'Tap' | 'Hold' | 'Slide' | 'Touch' | 'TouchHold';

export type Judgment =
  | 'CriticalPerfect'
  | 'PerfectHigh'
  | 'PerfectLow'
  | 'GreatHigh'
  | 'GreatMid'
  | 'GreatLow'
  | 'Good'
  | 'Miss';

export type FastLate = 'Exact' | 'Fast' | 'Late';

export type SoundEvent =
  | 'Answer'
  | 'Tap'
  | 'TapGreat'
  | 'TapGood'
  | 'Break'
  | 'Ex'
  | 'Touch'
  | 'Slide'
  | 'SlideBreak'
  | 'Firework'
  | 'Miss';

export interface CategoryCounts {
  critical: number;
  perfect: number;
  great: number;
  good: number;
  miss: number;
}

export interface ScoreSnapshot {
  achievement: number;
  achievement_sub_101: number;
  achievement_sub_100: number;
  base_pct: number;
  break_bonus_pct: number;
  rank: string;
  clear_lamp: string;
  combo: number;
  max_combo: number;
  dx_score: number;
  max_dx_score: number;
  dx_stars: number;
  classic_score: number;
  max_classic_score: number;
  fast_count: number;
  late_count: number;
  total_notes: number;
  judged_notes: number;
  total: CategoryCounts;
  tap: CategoryCounts;
  hold: CategoryCounts;
  slide: CategoryCounts;
  touch: CategoryCounts;
  brk: CategoryCounts;
}

export interface RenderNote {
  id: number;
  kind: NoteKind;
  time: number;
  button: number;
  x: number;
  y: number;
  progress: number;
  tail_progress: number;
  hold_ratio: number;
  is_holding: boolean;
  is_break: boolean;
  is_ex: boolean;
  is_each: boolean;
  is_star: boolean;
  has_fireworks: boolean;
  star_angle: number;
  slide_star_u: number;
  slide_cleared_u: number;
  slide_alpha: number;
}

export interface SlidePathExport {
  id: number;
  is_wifi: boolean;
  points: number[];
  wifi_left: number[];
  wifi_right: number[];
}

export interface JudgeEffect {
  x: number;
  y: number;
  label: string;
  judgment: Judgment;
  fast_late: FastLate;
  is_break: boolean;
  break_score: number;
  button: number | null;
  has_fireworks: boolean;
  age: number;
  is_slide?: boolean;
  slide_angle?: number;
  is_touch?: boolean;
}

export interface TouchReserveHint {
  sensor: number;
  x: number;
  y: number;
  is_each: boolean;
  is_hold: boolean;
  count: number;
}

export interface FrameSnapshot {
  time: number;
  duration: number;
  finished: boolean;
  active_sensor_mask_lo: number;
  active_sensor_mask_hi: number;
  active_button_mask: number;
  score: ScoreSnapshot;
  notes: RenderNote[];
  effects: JudgeEffect[];
  sounds: SoundEvent[];
  touch_reserves?: TouchReserveHint[];
}

export interface DifficultyInfo {
  slot: number;
  name: string;
  level: string;
  designer: string;
  raw_inote: string;
}

export interface SimaiSong {
  title: string;
  artist: string;
  whole_bpm: number;
  first_offset: number;
  difficulties: DifficultyInfo[];
}

export interface ChartInfo {
  title: string;
  artist: string;
  difficulty_name: string;
  level: string;
  designer: string;
  bpm: number;
  duration: number;
  total_notes: number;
  break_count: number;
  max_dx_score: number;
}

export interface SensorMeta {
  index: number;
  name: string;
  x: number;
  y: number;
}

export type CenterDisplayMode = 'ach_add' | 'ach_sub_101' | 'combo' | 'dx_score';
export type MediaRouteMode = 'auto' | 'cn' | 'intl';

export interface PlayerSettings {
  note_speed: number;
  touch_speed: number;
  offset_a_ms: number;
  offset_b_ms: number;
  slide_offset_ms: number;
  slide_hit_scale: number;
  show_outer_frame: boolean;
  show_outer_buttons: boolean;
  playback_speed: number;
  auto_play: boolean;
  h_mirror: boolean;
  v_mirror: boolean;
  show_sensors: boolean;
  show_fast_late: boolean;
  show_touch_points: boolean;
  show_bga: boolean;
  show_fps: boolean;
  note_scale: number;
  bg_dim: number;
  center_display: CenterDisplayMode;
  vol_bgm: number;
  vol_answer: number;
  vol_judge: number;
  vol_slide: number;
  media_route: MediaRouteMode;
  remote_library_url: string;
}

export const REMOTE_MEDIA_BASE_URL: string = (
  (import.meta.env.VITE_MEDIA_BASE_URL_CN as string | undefined)?.trim() ||
  (import.meta.env.VITE_MEDIA_BASE_URL as string | undefined)?.trim() ||
  ''
).replace(/\/+$/, '');

export const REMOTE_MEDIA_BASE_URL_INTL: string = (
  (import.meta.env.VITE_MEDIA_BASE_URL_INTL as string | undefined)?.trim() || ''
).replace(/\/+$/, '');

export const DEFAULT_SETTINGS: PlayerSettings = {
  note_speed: 6.5,
  touch_speed: 7.0,
  offset_a_ms: 0,
  offset_b_ms: 0,
  slide_offset_ms: 0,
  slide_hit_scale: 1.3,
  show_outer_frame: true,
  show_outer_buttons: true,
  playback_speed: 1.0,
  auto_play: false,
  h_mirror: false,
  v_mirror: false,
  show_sensors: false,
  show_fast_late: true,
  show_touch_points: true,
  show_bga: true,
  show_fps: true,
  note_scale: 1.05,
  bg_dim: 0.65,
  center_display: 'ach_add',
  vol_bgm: 0.75,
  vol_answer: 0.55,
  vol_judge: 0.85,
  vol_slide: 0.8,
  media_route: 'auto',
  remote_library_url: REMOTE_MEDIA_BASE_URL || REMOTE_MEDIA_BASE_URL_INTL,
};

export interface SongLevelEntry {
  slot: number;
  name: string;
  level: string;
  levelId?: number;
  constant?: number;
  designer?: string;
  maxNotes?: number;
}

export interface LibrarySong {
  id: string;
  musicId?: number;
  source: 'builtin' | 'local' | 'remote';
  title: string;
  sortName?: string;
  artist: string;
  bpm: number;
  genreId?: number;
  genre?: string;
  versionId?: number;
  version?: string;
  chartType?: 'DX' | 'STD' | 'UTAGE';
  counterpartId?: string;
  utageKanji?: string;
  utageComment?: string;
  maidata: string;
  levels: SongLevelEntry[];
  synthPreset?: number;
  /** For local IndexedDB songs */
  audioBlob?: Blob;
  bgBlob?: Blob;
  videoBlob?: Blob;
  /** For remote static library songs */
  remoteTrackUrl?: string;
  remoteBgUrl?: string;
  remoteVideoUrl?: string;
  remoteMaidataUrl?: string;
  addedAt: number;
}

export interface PersonalBest {
  achievement: number;
  rank: string;
  clear_lamp: string;
  dx_score: number;
  max_dx_score: number;
  dx_stars: number;
  updatedAt: number;
}
