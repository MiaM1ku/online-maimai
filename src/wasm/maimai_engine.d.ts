/* tslint:disable */
/* eslint-disable */
export class WasmMaiEngine {
  free(): void;
  /**
   * Loads a `maidata.txt` string and selects `diff_slot` (2=BASIC, 3=ADV, 4=EXP, 5=MAS, 6=Re:MAS).
   * Returns JSON-serialized `SimaiSong` metadata.
   */
  load_maidata(maidata_text: string, diff_slot: number): string;
  /**
   * Returns JSON metadata + summary stats for the active chart.
   */
  get_chart_info(): string;
  /**
   * Returns precomputed slide polylines once per chart load/mirror change so per-frame
   * snapshots never re-serialize static slide geometry.
   */
  get_slide_paths(): string;
  /**
   * Updates engine settings from a JSON string matching `EngineSettings`.
   */
  update_settings(settings_json: string): void;
  /**
   * Returns static geometry of all 33 touch sensors `[x, y, ...]` for rendering the sensor overlay.
   */
  static get_sensor_layout(): string;
  /**
   * Switches difficulty on the already-loaded song.
   */
  select_difficulty(diff_slot: number): string;
  constructor();
  /**
   * Seeks playback to `time_sec` (resets score for section practice / A-B loop).
   */
  seek(time_sec: number): void;
  /**
   * Steps one frame with legacy `[x, y, ...]` touch coordinates and returns JSON `FrameSnapshot`.
   */
  step(song_time: number, dt: number, touch_xy: Float32Array, key_button_mask: number): string;
  /**
   * Steps one frame with rich coalesced multi-touch sweep segments
   * `[x0, y0, x1, y1, just_pressed, ...]` (5 floats per segment) for zero-tunneling slides
   * and clean outer-button vs inner-screen input separation.
   */
  step_rich(song_time: number, dt: number, touch_segments: Float32Array, key_button_mask: number): string;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly __wbg_wasmmaiengine_free: (a: number, b: number) => void;
  readonly wasmmaiengine_get_chart_info: (a: number) => [number, number, number, number];
  readonly wasmmaiengine_get_sensor_layout: () => [number, number, number, number];
  readonly wasmmaiengine_get_slide_paths: (a: number) => [number, number, number, number];
  readonly wasmmaiengine_load_maidata: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly wasmmaiengine_new: () => number;
  readonly wasmmaiengine_seek: (a: number, b: number) => void;
  readonly wasmmaiengine_select_difficulty: (a: number, b: number) => [number, number, number, number];
  readonly wasmmaiengine_step: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
  readonly wasmmaiengine_step_rich: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
  readonly wasmmaiengine_update_settings: (a: number, b: number, c: number) => [number, number];
  readonly __wbindgen_export_0: WebAssembly.Table;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __externref_table_dealloc: (a: number) => void;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
