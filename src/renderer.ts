import { MaiSkinLoader } from './skin';
import type { SkinKey } from './skin';
import type {
  CenterDisplayMode,
  FrameSnapshot,
  JudgeEffect,
  PlayerSettings,
  RenderNote,
  SensorMeta,
  SlidePathExport,
  TouchReserveHint,
} from './types';

export interface TouchVisualPoint {
  id: number;
  x: number;
  y: number;
}

interface ChevronSample {
  u: number;
  x: number;
  y: number;
  angle: number;
}

interface WifiBarSample {
  index: number; // 0..10
  u: number;
  x: number;
  y: number;
  rad: number;
  dwNorm: number; // normalized to R = 1.0
  dhNorm: number;
}

interface CachedSlidePath {
  isWifi: boolean;
  main: ChevronSample[];
  wifiBars: WifiBarSample[];
  wifiStartX: number;
  wifiStartY: number;
  wifiLeftEndX: number;
  wifiLeftEndY: number;
  wifiCenterEndX: number;
  wifiCenterEndY: number;
  wifiRightEndX: number;
  wifiRightEndY: number;
}

// Exact official SDGB_160 WiFi bar positions along the center lane (`SlideFan` prefab `Fan1L..Fan11L`)
const WIFI_BAR_U: ReadonlyArray<number> = [
  0.0531, 0.1313, 0.2016, 0.2734, 0.3469, 0.4359, 0.5266, 0.6156, 0.7047, 0.7891, 0.8891,
];

// Exact official WiFi bar sprite dimensions (`wifi_0..10.png`) + scale delta
// normalized to `innerCirleBase = 44.45` (matching official maimai DX / web-mai-chart-x).
const WIFI_BAR_SPECS: ReadonlyArray<[number, number, number, number]> = [
  [111, 68, -3.0, 0.0],
  [160, 90, -3.5, -0.004],
  [204, 110, -4.6, -0.0035],
  [253, 136, -5.5, -0.004],
  [298, 154, -6.5, -0.003],
  [353, 179, -6.2, -0.003],
  [410, 205, -5.75, -0.003],
  [464, 226, -5.45, -0.003],
  [519, 251, -5.4, -0.004],
  [571, 271, -5.2, -0.003],
  [653, 313, -3.9, -0.003],
];
const WIFI_INNER_BASE = 44.45;
const WIFI_ANGLE_OFFSET = -1.176522; // -67.4 deg bisector alignment for official wifi_*.png

function buildWifiBars(
  startX: number,
  startY: number,
  endX: number,
  endY: number
): WifiBarSample[] {
  const dx = endX - startX;
  const dy = endY - startY;
  const totalLen = Math.hypot(dx, dy);
  if (totalLen < 1e-4) return [];
  const rot = Math.atan2(dy, dx);
  const rad = rot + WIFI_ANGLE_OFFSET;
  const bars: WifiBarSample[] = [];
  // Exact official SDGB_160 11-bar WiFi spacing along the start->end span
  for (let idx = 0; idx <= 10; idx++) {
    const [w, h, _distOffUnits, scaleDelta] = WIFI_BAR_SPECS[idx];
    const u = WIFI_BAR_U[idx];
    const sf = (0.096 + scaleDelta) / WIFI_INNER_BASE;
    bars.push({
      index: idx,
      u,
      x: startX + dx * u,
      y: startY + dy * u,
      rad,
      dwNorm: w * sf,
      dhNorm: h * sf,
    });
  }
  return bars;
}

interface SensorPoly {
  index: number;
  path: Path2D;
}

const BUTTON_ANGLES = Array.from(
  { length: 8 },
  (_, i) => -Math.PI / 2 + (i + 0.5) * (Math.PI / 4)
);

const BUTTON_KEYS = ['E', 'D', 'C', 'X', 'Z', 'A', 'Q', 'W'];

// Exact official MajdataPlay ring approach & animation constants (synced 1:1 with crates/maimai-engine)
const R_INNER = 1.225 / 4.8; // 0.2552083333
const RING_SCALE_FRAC = 0.51351178; // 3.7735849 / 7.3485849
const RING_MOVE_FRAC = 1 - RING_SCALE_FRAC; // 0.48648822
const RING_LINE_MIN_PROGRESS = RING_SCALE_FRAC * 0.3; // 0.1540535 (destScale > 0.3)
const BREAK_SHIMMER_PERIOD = 0.533333; // 32 frames @ 60fps (BreakShine.anim)
const TOUCHHOLD_CORNER_COLORS: ReadonlyArray<string> = [
  '#fb7185',
  '#facc15',
  '#4ade80',
  '#38bdf8',
];

function ringProgressToScale(progress: number): number {
  if (progress >= RING_SCALE_FRAC) return 1.0;
  return Math.max(0, Math.min(1, progress / RING_SCALE_FRAC));
}

function ringProgressToRadiusFrac(progress: number): number {
  if (progress <= RING_SCALE_FRAC) return R_INNER;
  const moveP = Math.max(0, Math.min(1, (progress - RING_SCALE_FRAC) / RING_MOVE_FRAC));
  return R_INNER + moveP * (1 - R_INNER);
}

function traceFivePointStar(ctx: CanvasRenderingContext2D, radius: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.46;
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
}

// Exact measured pixel ratio of the judgment ring inside `public/skin/outline.png` (980x980):
// ring radius = 480.5px, half-width = 490px -> 480.5 / 490 = 0.980612
const OUTLINE_DRAW_DIAMETER_RATIO = 2 / 0.980612;

// Exact 3-slice vertical boundaries for `HoldSkins/hold*.png` (122x200)
const HOLD_SRC_W = 122;
const HOLD_SRC_H = 200;
const HOLD_CAP_SRC = 42;
const HOLD_MID_SRC = HOLD_SRC_H - HOLD_CAP_SRC * 2; // 116px

// Authentic maimai DX / web-mai-chart-x proportions relative to judgment ring radius R (= 1.0):
// The circular glass screen extends to 1.125R (R = 0.889 * screenR), so full-size notes on the
// judgment line stay 100% INSIDE the dark glass screen without colliding with the outer white buttons!
const SCREEN_OUTER_R = 1.125;
const BTN_INNER_R = 1.138;
const BTN_OUTER_R = 1.368;
const BEZEL_HOUSING_OUTER = 1.40;
const BTN_HALF_GAP = 0.048;

function traceCurvedButtonPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  a0: number,
  a1: number
): void {
  const insetA = 0.024;
  ctx.beginPath();
  ctx.arc(cx, cy, rOut, a0 + insetA, a1 - insetA);
  ctx.arc(cx, cy, rIn, a1 - insetA * 0.5, a0 + insetA * 0.5, true);
  ctx.closePath();
}

// Exact official SDGB_160 `MouseTouchPanel` base ITO sensor polygons (normalized to R = 480 px = 1.0)
const BASE_POLY_A1: ReadonlyArray<readonly [number, number]> = [
  [0.1710, -1.1053],
  [0.3488, -1.0610],
  [0.5028, -0.9972],
  [0.6598, -0.9028],
  [0.4251, -0.5919],
  [0.3288, -0.5935],
  [0.1863, -0.6525],
  [0.1171, -0.7195],
];

const BASE_POLY_B1: ReadonlyArray<readonly [number, number]> = [
  [0.1272, -0.5794],
  [0.3197, -0.4997],
  [0.3195, -0.3441],
  [0.2672, -0.2914],
  [0.1206, -0.2912],
  [0.0170, -0.3950],
  [0.0173, -0.4693],
];

const BASE_POLY_C: ReadonlyArray<readonly [number, number]> = [
  [-0.0886, -0.2100],
  [0.0886, -0.2100],
  [0.2115, -0.0871],
  [0.2115, 0.0879],
  [0.0886, 0.2108],
  [-0.0886, 0.2108],
  [-0.2115, 0.0879],
  [-0.2115, -0.0871],
];

const BASE_POLY_D1: ReadonlyArray<readonly [number, number]> = [
  [-0.1375, -1.1106],
  [0.0, -1.1189],
  [0.1375, -1.1106],
  [0.0875, -0.7522],
  [0.0, -0.8293],
  [-0.0875, -0.7522],
];

const BASE_POLY_E1: ReadonlyArray<readonly [number, number]> = [
  [0.0, -0.7931],
  [0.1473, -0.6458],
  [0.0, -0.4985],
  [-0.1473, -0.6458],
];

function makeRotatedPolyPath(
  cx: number,
  cy: number,
  R: number,
  verts: ReadonlyArray<readonly [number, number]>,
  rotRad: number
): Path2D {
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  const p = new Path2D();
  for (let i = 0; i < verts.length; i++) {
    const vx = verts[i][0];
    const vy = verts[i][1];
    const rx = vx * cos - vy * sin;
    const ry = vx * sin + vy * cos;
    const x = cx + rx * R;
    const y = cy + ry * R;
    if (i === 0) p.moveTo(x, y);
    else p.lineTo(x, y);
  }
  p.closePath();
  return p;
}

function buildSensorPolygons(cx: number, cy: number, R: number): SensorPoly[] {
  const polys: SensorPoly[] = [];

  // 16: Exact SDGB_160 C (C1 ∪ C2) octagon
  polys.push({ index: 16, path: makeRotatedPolyPath(cx, cy, R, BASE_POLY_C, 0) });

  // 0..7: A1..A8
  for (let i = 0; i < 8; i++) {
    polys.push({
      index: i,
      path: makeRotatedPolyPath(cx, cy, R, BASE_POLY_A1, i * (Math.PI / 4)),
    });
  }

  // 8..15: B1..B8
  for (let i = 0; i < 8; i++) {
    polys.push({
      index: 8 + i,
      path: makeRotatedPolyPath(cx, cy, R, BASE_POLY_B1, i * (Math.PI / 4)),
    });
  }

  // 17..24: D1..D8
  for (let i = 0; i < 8; i++) {
    polys.push({
      index: 17 + i,
      path: makeRotatedPolyPath(cx, cy, R, BASE_POLY_D1, i * (Math.PI / 4)),
    });
  }

  // 25..32: E1..E8
  for (let i = 0; i < 8; i++) {
    polys.push({
      index: 25 + i,
      path: makeRotatedPolyPath(cx, cy, R, BASE_POLY_E1, i * (Math.PI / 4)),
    });
  }

  return polys;
}

function buildChevrons(flatPts: number[], spacingNorm: number): ChevronSample[] {
  const n = Math.floor(flatPts.length / 2);
  if (n < 2) return [];

  const cum: number[] = new Array(n);
  cum[0] = 0;
  let total = 0;
  for (let i = 1; i < n; i++) {
    const dx = flatPts[i * 2] - flatPts[(i - 1) * 2];
    const dy = flatPts[i * 2 + 1] - flatPts[(i - 1) * 2 + 1];
    total += Math.hypot(dx, dy);
    cum[i] = total;
  }
  if (total < 1e-4) return [];

  const count = Math.max(4, Math.min(56, Math.round(total / spacingNorm)));
  const out: ChevronSample[] = [];
  let segIdx = 0;

  for (let k = 0; k < count; k++) {
    const u = 0.07 + (k / Math.max(1, count - 1)) * 0.86;
    const target = u * total;
    while (segIdx < n - 2 && cum[segIdx + 1] < target) {
      segIdx++;
    }
    const l0 = cum[segIdx];
    const l1 = cum[segIdx + 1];
    const t = l1 > l0 ? (target - l0) / (l1 - l0) : 0;
    const x0 = flatPts[segIdx * 2];
    const y0 = flatPts[segIdx * 2 + 1];
    const x1 = flatPts[(segIdx + 1) * 2];
    const y1 = flatPts[(segIdx + 1) * 2 + 1];
    out.push({
      u,
      x: x0 + (x1 - x0) * t,
      y: y0 + (y1 - y0) * t,
      angle: Math.atan2(y1 - y0, x1 - x0),
    });
  }
  return out;
}

/**
 * Locked 60/120Hz Official-Skin Transparent Canvas2D Renderer for MaiTouch DX:
 * - Hardware-composited DOM BGA `<video>` / `<img>` underlay behind a transparent `<canvas>`
 *   (0ms Canvas2D video texture blit, physically impossible for video to flash over notes!)
 * - Authentic `R = 0.889 * screenR` arcade glass margin so notes never collide with outer buttons
 * - Offscreen-baked daylight chassis + 8 chunky raised buttons + subtle screen guidelines
 * - Real 33-zone ITO polygonal touch sensor highlight + cached offscreen Center HUD
 * - Precomputed slide chevrons + zero `shadowBlur` in the per-frame hot loop
 */
export class MaiRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private skin: MaiSkinLoader;
  private sensors: SensorMeta[] = [];
  private sensorPolys: SensorPoly[] = [];
  private slideCache = new Map<number, CachedSlidePath>();
  private onLayoutChange?: (cx: number, cy: number, screenR: number) => void;

  // Offscreen static outer backdrop + white cabinet bezel (transparent circular hole for DOM BGA!)
  private staticCanvas: HTMLCanvasElement;
  private staticCtx: CanvasRenderingContext2D;
  private staticDirty = true;
  private lastKeyHints = false;
  private showOuterFrame = true;
  private showOuterButtons = true;

  // Offscreen cached Center HUD (rebuilt ONLY when text/mode/size changes -> zero per-frame fillText!)
  private hudCanvas: HTMLCanvasElement;
  private hudCtx: CanvasRenderingContext2D;
  private lastHudKey = '';
  private hudCssW = 0;
  private hudCssH = 0;

  // Reusable per-frame buffers (zero GC churn)
  private ledFlashColor: Array<string | null> = Array(8).fill(null);
  private ledFlashAlpha: Float32Array = new Float32Array(8);
  private slidesBuf: RenderNote[] = [];
  private holdsBuf: RenderNote[] = [];
  private touchBuf: RenderNote[] = [];
  private tapsBuf: RenderNote[] = [];
  private eachNotesBuf: RenderNote[] = [];
  private eachBtnMask: Uint8Array = new Uint8Array(8);
  private eachBtnList: Int8Array = new Int8Array(8);
  private doubleStarKeys = new Set<string>();
  private slideHeadCounts = new Map<string, number>();

  public centerX = 0;
  public centerY = 0;
  public ringRadius = 200;
  private dpr = 1;
  private cssW = 300;
  private cssH = 300;

  // Smooth FPS meter
  private fpsSmooth = 60;
  private lastFpsStamp = 0;

  constructor(
    canvas: HTMLCanvasElement,
    onLayoutChange?: (cx: number, cy: number, screenR: number) => void
  ) {
    this.canvas = canvas;
    this.onLayoutChange = onLayoutChange;

    // Transparent, double-buffered compositor canvas over the hardware-decoded DOM BGA layer!
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) throw new Error('Could not initialize Canvas2D context');
    this.ctx = ctx;

    this.staticCanvas = document.createElement('canvas');
    const sctx = this.staticCanvas.getContext('2d', { alpha: true });
    if (!sctx) throw new Error('Could not initialize offscreen Canvas2D context');
    this.staticCtx = sctx;

    this.hudCanvas = document.createElement('canvas');
    const hctx = this.hudCanvas.getContext('2d', { alpha: true });
    if (!hctx) throw new Error('Could not initialize HUD Canvas2D context');
    this.hudCtx = hctx;

    this.skin = new MaiSkinLoader(() => {
      this.staticDirty = true;
    });

    this.resize();
  }

  public setSensors(sensors: SensorMeta[]): void {
    this.sensors = sensors;
  }

  public setSlidePaths(paths: SlidePathExport[]): void {
    this.slideCache.clear();
    for (const p of paths) {
      const n = Math.floor(p.points.length / 2);
      const sx = n > 0 ? p.points[0] : 0;
      const sy = n > 0 ? p.points[1] : -1;
      const cx = n > 0 ? p.points[(n - 1) * 2] : 0;
      const cy = n > 0 ? p.points[(n - 1) * 2 + 1] : 1;

      const ln = Math.floor(p.wifi_left.length / 2);
      const rn = Math.floor(p.wifi_right.length / 2);
      const lx = ln > 0 ? p.wifi_left[(ln - 1) * 2] : cx;
      const ly = ln > 0 ? p.wifi_left[(ln - 1) * 2 + 1] : cy;
      const rx = rn > 0 ? p.wifi_right[(rn - 1) * 2] : cx;
      const ry = rn > 0 ? p.wifi_right[(rn - 1) * 2 + 1] : cy;

      this.slideCache.set(p.id, {
        isWifi: Boolean(p.is_wifi),
        // Official SDGB_160 chevron spacing: DivSize = 47.112 / 480 = 0.09815 R
        main: p.is_wifi ? [] : buildChevrons(p.points, 0.09815),
        wifiBars: p.is_wifi ? buildWifiBars(sx, sy, cx, cy) : [],
        wifiStartX: sx,
        wifiStartY: sy,
        wifiLeftEndX: lx,
        wifiLeftEndY: ly,
        wifiCenterEndX: cx,
        wifiCenterEndY: cy,
        wifiRightEndX: rx,
        wifiRightEndY: ry,
      });
    }
  }

  public setOuterDisplay(showFrame: boolean, showButtons: boolean): void {
    if (this.showOuterFrame === showFrame && this.showOuterButtons === showButtons) return;
    this.showOuterFrame = showFrame;
    this.showOuterButtons = showButtons;
    this.resize();
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const isTouch = navigator.maxTouchPoints > 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, isTouch ? 1.5 : 2);
    const w = Math.max(120, Math.floor(rect.width));
    const h = Math.max(120, Math.floor(rect.height));
    this.cssW = w;
    this.cssH = h;

    const pw = Math.floor(w * this.dpr);
    const ph = Math.floor(h * this.dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (this.staticCanvas.width !== pw || this.staticCanvas.height !== ph) {
      this.staticCanvas.width = pw;
      this.staticCanvas.height = ph;
    }

    this.centerX = w / 2;
    this.centerY = h / 2;
    // Expand circular playfield when outer buttons/frame are hidden!
    const outerExtent = this.showOuterButtons
      ? this.showOuterFrame
        ? BEZEL_HOUSING_OUTER
        : BTN_OUTER_R + 0.02
      : this.showOuterFrame
      ? SCREEN_OUTER_R + 0.045
      : SCREEN_OUTER_R + 0.012;
    this.ringRadius = Math.min(w, h) / (outerExtent * 2.02);

    // Rebuild 33-zone ITO capacitive sensor polygons at current pixel layout
    this.sensorPolys = buildSensorPolygons(this.centerX, this.centerY, this.ringRadius);

    // Resize cached Center HUD canvas
    this.hudCssW = Math.max(140, Math.ceil(this.ringRadius * 1.15));
    this.hudCssH = Math.max(84, Math.ceil(this.ringRadius * 0.62));
    this.hudCanvas.width = Math.ceil(this.hudCssW * this.dpr);
    this.hudCanvas.height = Math.ceil(this.hudCssH * this.dpr);
    this.lastHudKey = '';

    this.staticDirty = true;
    this.onLayoutChange?.(this.centerX, this.centerY, this.ringRadius * SCREEN_OUTER_R);
  }

  /** Converts client (screen) coordinates into normalized ring coordinates (r = 1.0 at judgment ring). */
  public clientToNormalized(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    return {
      x: (px - this.centerX) / this.ringRadius,
      y: (py - this.centerY) / this.ringRadius,
    };
  }

  /**
   * Pre-renders the static daylight backdrop + raised white maimai DX cabinet chassis & 8 buttons,
   * punching a clean transparent circular window in the center so the hardware DOM `<video>` BGA
   * shows through at 0ms per-frame Canvas2D cost!
   */
  private rebuildStaticLayer(showKeyHints: boolean): void {
    const ctx = this.staticCtx;
    const w = this.cssW;
    const h = this.cssH;
    const cx = this.centerX;
    const cy = this.centerY;
    const R = this.ringRadius;
    const screenR = R * SCREEN_OUTER_R;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 1. Bright Daylight Backdrop (MiaM1ku Light)
    ctx.fillStyle = '#f4f6fb';
    ctx.fillRect(0, 0, w, h);

    const aura1 = ctx.createRadialGradient(
      w * 0.2,
      h * 0.16,
      0,
      w * 0.2,
      h * 0.16,
      Math.max(w, h) * 0.58
    );
    aura1.addColorStop(0, 'rgba(56, 189, 248, 0.18)');
    aura1.addColorStop(1, 'rgba(244, 246, 251, 0)');
    ctx.fillStyle = aura1;
    ctx.fillRect(0, 0, w, h);

    const aura2 = ctx.createRadialGradient(
      w * 0.84,
      h * 0.82,
      0,
      w * 0.84,
      h * 0.82,
      Math.max(w, h) * 0.55
    );
    aura2.addColorStop(0, 'rgba(244, 114, 182, 0.14)');
    aura2.addColorStop(1, 'rgba(244, 246, 251, 0)');
    ctx.fillStyle = aura2;
    ctx.fillRect(0, 0, w, h);

    // 2. Authentic maimai DX White Cabinet Outer Housing Frame (controlled by `show_outer_frame`)
    if (this.showOuterFrame) {
      const housingR = this.showOuterButtons ? R * BEZEL_HOUSING_OUTER : screenR + R * 0.035;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, housingR, 0, Math.PI * 2);
      const housingGrad = ctx.createLinearGradient(
        cx - housingR,
        cy - housingR,
        cx + housingR,
        cy + housingR
      );
      housingGrad.addColorStop(0, '#eef2fa');
      housingGrad.addColorStop(0.5, '#dbe3f1');
      housingGrad.addColorStop(1, '#c5d0e4');
      ctx.shadowColor = 'rgba(22, 32, 60, 0.20)';
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 5;
      ctx.fillStyle = housingGrad;
      ctx.fill();
      ctx.restore();

      if (this.showOuterButtons) {
        // Recessed dark bezel trench where the 8 physical buttons sit
        ctx.beginPath();
        ctx.arc(cx, cy, R * (BTN_OUTER_R + 0.015), 0, Math.PI * 2);
        ctx.fillStyle = '#334155';
        ctx.fill();
      }
    }

    // Punch a razor-clean transparent circular window for the hardware-decoded DOM BGA layer!
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(cx, cy, screenR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Crisp rim around circular screen (subtle hairline when outer frame is hidden)
    ctx.beginPath();
    ctx.arc(cx, cy, screenR, 0, Math.PI * 2);
    ctx.lineWidth = this.showOuterFrame ? 2.5 : 1.5;
    ctx.strokeStyle = this.showOuterFrame ? 'rgba(15, 23, 42, 0.72)' : 'rgba(148, 163, 184, 0.35)';
    ctx.stroke();

    // Subtle concentric & radial playfield guide lines baked once inside the transparent screen!
    ctx.strokeStyle = 'rgba(148, 197, 255, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const frac of [0.25, 0.58, 0.85]) {
      ctx.moveTo(cx + R * frac, cy);
      ctx.arc(cx, cy, R * frac, 0, Math.PI * 2);
    }
    for (let i = 0; i < 8; i++) {
      const a = BUTTON_ANGLES[i];
      ctx.moveTo(cx + Math.cos(a) * R * 0.25, cy + Math.sin(a) * R * 0.25);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    }
    ctx.stroke();

    // 3. 8 Chunky Raised White Physical Arcade Buttons (only when outer buttons enabled!)
    if (this.showOuterButtons) {
      for (let i = 0; i < 8; i++) {
        const a0 = -Math.PI / 2 + i * (Math.PI / 4) + BTN_HALF_GAP;
        const a1 = -Math.PI / 2 + (i + 1) * (Math.PI / 4) - BTN_HALF_GAP;
        const midA = (a0 + a1) * 0.5;

        traceCurvedButtonPath(ctx, cx, cy, R * BTN_INNER_R, R * BTN_OUTER_R, a0, a1);
        const capGrad = ctx.createLinearGradient(
          cx + Math.cos(midA) * R * BTN_INNER_R,
          cy + Math.sin(midA) * R * BTN_INNER_R,
          cx + Math.cos(midA) * R * BTN_OUTER_R,
          cy + Math.sin(midA) * R * BTN_OUTER_R
        );
        capGrad.addColorStop(0, '#ffffff');
        capGrad.addColorStop(0.65, '#f8fafc');
        capGrad.addColorStop(1, '#e2e8f0');
        ctx.fillStyle = capGrad;
        ctx.fill();

        ctx.lineWidth = Math.max(1.5, R * 0.012);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
        ctx.stroke();

        traceCurvedButtonPath(
          ctx,
          cx,
          cy,
          R * (BTN_INNER_R + 0.025),
          R * (BTN_OUTER_R - 0.022),
          a0 + 0.012,
          a1 - 0.012
        );
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
        ctx.lineWidth = 1;
        ctx.stroke();

        const labelR = R * ((BTN_INNER_R + BTN_OUTER_R) * 0.5);
        const lx = cx + Math.cos(midA) * labelR;
        const ly = cy + Math.sin(midA) * labelR;
        ctx.fillStyle = '#475569';
        ctx.font = `800 ${Math.max(11, Math.round(R * 0.085))}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(showKeyHints ? `${i + 1} (${BUTTON_KEYS[i]})` : `${i + 1}`, lx, ly);
      }
    }

    ctx.restore();
    this.staticDirty = false;
    this.lastKeyHints = showKeyHints;
  }

  public render(
    snap: FrameSnapshot | null,
    settings: PlayerSettings,
    touches: TouchVisualPoint[],
    showKeyHints: boolean
  ): void {
    const nowMs = performance.now();
    if (this.lastFpsStamp > 0) {
      const frameMs = nowMs - this.lastFpsStamp;
      if (frameMs > 0.5 && frameMs < 250) {
        const inst = 1000 / frameMs;
        this.fpsSmooth = this.fpsSmooth * 0.9 + inst * 0.1;
      }
    }
    this.lastFpsStamp = nowMs;

    if (
      this.showOuterFrame !== settings.show_outer_frame ||
      this.showOuterButtons !== settings.show_outer_buttons
    ) {
      this.setOuterDisplay(settings.show_outer_frame, settings.show_outer_buttons);
    }

    if (this.staticDirty || this.lastKeyHints !== showKeyHints) {
      this.rebuildStaticLayer(showKeyHints);
    }

    const ctx = this.ctx;
    const cx = this.centerX;
    const cy = this.centerY;
    const R = this.ringRadius;
    const noteScale = Math.max(0.7, Math.min(1.45, settings.note_scale || 1.05));

    // 1. Clear transparent canvas & blit pre-rendered static chassis+bezel+guides in ONE GPU copy!
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.staticCanvas, 0, 0);

    // Switch to logical CSS coordinate space
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 2. Dynamic LED button press & judgment flash overlays (ONLY when outer buttons enabled!)
    if (this.showOuterButtons) {
      this.drawDynamicButtonLeds(
        ctx,
        cx,
        cy,
        R,
        snap?.active_button_mask ?? 0,
        snap?.effects ?? [],
        showKeyHints
      );
    }

    // 3. Real 33-zone ITO capacitive sensor highlight (always lights touched sectors; draws all outlines if show_sensors)
    const sensorLo = snap?.active_sensor_mask_lo ?? 0;
    const sensorHi = snap?.active_sensor_mask_hi ?? 0;
    if (settings.show_sensors || sensorLo !== 0 || sensorHi !== 0) {
      this.drawSensorPolygons(ctx, cx, cy, R, sensorLo, sensorHi, settings.show_sensors);
    }

    // 4. Cached Center HUD (Achievement / Theoretical Max / Combo / DX Score — 0 fillText per steady frame!)
    if (snap) {
      this.drawCenterHudCached(ctx, cx, cy, R, snap, settings.center_display);
    }

    // 5. Official Judgment Ring (`outline.png`) cleanly inside the 1.125R glass screen!
    this.drawJudgmentRing(ctx, cx, cy, R, snap?.active_button_mask ?? 0);

    // Precompute zero-GC animation scalars for Break shimmer (533.3ms BreakShine.anim) & EX breath
    const snapTime = snap?.time ?? nowMs * 0.001;
    const breakPhase =
      (((snapTime % BREAK_SHIMMER_PERIOD) + BREAK_SHIMMER_PERIOD) % BREAK_SHIMMER_PERIOD) /
      BREAK_SHIMMER_PERIOD;
    const breakPulse = breakPhase < 0.5 ? Math.sin(breakPhase * Math.PI * 2) : 0;
    const exBreath = 0.88 + 0.12 * Math.sin(snapTime * 9.0);

    // 6. Render notes in canonical arcade layer order:
    //    Slides -> TapLines -> EachLines -> TouchReserve -> Holds -> Touch/TouchHolds -> Taps/Stars
    if (snap && snap.notes.length > 0) {
      this.slidesBuf.length = 0;
      this.holdsBuf.length = 0;
      this.touchBuf.length = 0;
      this.tapsBuf.length = 0;
      this.doubleStarKeys.clear();
      this.slideHeadCounts.clear();

      for (let i = 0; i < snap.notes.length; i++) {
        const n = snap.notes[i];
        if (n.kind === 'Slide') {
          this.slidesBuf.push(n);
          const k = `${n.button}:${Math.round(n.time * 200)}`;
          const c = (this.slideHeadCounts.get(k) ?? 0) + 1;
          this.slideHeadCounts.set(k, c);
          if (c >= 2) this.doubleStarKeys.add(k);
        } else if (n.kind === 'Hold') {
          this.holdsBuf.push(n);
        } else if (n.kind === 'Touch' || n.kind === 'TouchHold') {
          this.touchBuf.push(n);
        } else {
          this.tapsBuf.push(n);
        }
      }

      for (let i = 0; i < this.slidesBuf.length; i++) {
        this.drawSlide(ctx, cx, cy, R, noteScale, this.slidesBuf[i], breakPulse);
      }

      this.drawTapLines(ctx, cx, cy, R, noteScale, this.tapsBuf, this.holdsBuf);
      this.drawEachGuideArcs(ctx, cx, cy, R, this.tapsBuf, this.holdsBuf);

      if (snap.touch_reserves && snap.touch_reserves.length > 0) {
        this.drawTouchReserves(ctx, cx, cy, R, noteScale, snap.touch_reserves);
      }

      for (let i = 0; i < this.holdsBuf.length; i++) {
        this.drawHold(ctx, cx, cy, R, noteScale, this.holdsBuf[i], snapTime, breakPulse, exBreath);
      }
      for (let i = 0; i < this.touchBuf.length; i++) {
        this.drawTouchNote(ctx, cx, cy, R, noteScale, this.touchBuf[i], snapTime);
      }
      for (let i = 0; i < this.tapsBuf.length; i++) {
        this.drawTap(ctx, cx, cy, R, noteScale, this.tapsBuf[i], breakPulse, exBreath);
      }
    } else if (snap && snap.touch_reserves && snap.touch_reserves.length > 0) {
      this.drawTouchReserves(ctx, cx, cy, R, noteScale, snap.touch_reserves);
    }

    // 7. Judgment Popups, Hit Bursts & Fireworks
    if (snap && snap.effects.length > 0) {
      for (let i = 0; i < snap.effects.length; i++) {
        this.drawEffect(ctx, cx, cy, R, noteScale, snap.effects[i], settings.show_fast_late);
      }
    }

    // 8. Live Touch Finger Points
    if (settings.show_touch_points && touches.length > 0) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.88)';
      ctx.lineWidth = 2;
      for (let i = 0; i < touches.length; i++) {
        const pt = touches[i];
        const px = cx + pt.x * R;
        const py = cy + pt.y * R;
        ctx.beginPath();
        ctx.arc(px, py, R * 0.09, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 9. Optional Compact FPS Pill (top-right corner)
    if (settings.show_fps) {
      const fpsVal = Math.round(this.fpsSmooth);
      const pillW = 68;
      const pillH = 22;
      const px = this.cssW - pillW - 10;
      const py = 10;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
      ctx.beginPath();
      ctx.roundRect(px, py, pillW, pillH, 11);
      ctx.fill();
      ctx.fillStyle = fpsVal >= 55 ? '#4ade80' : fpsVal >= 38 ? '#facc15' : '#fb7185';
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${fpsVal} FPS`, px + pillW / 2, py + pillH / 2 + 0.5);
    }
  }

  private drawDynamicButtonLeds(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    activeButtonMask: number,
    effects: JudgeEffect[],
    showKeyHints: boolean
  ): void {
    this.ledFlashColor.fill(null);
    this.ledFlashAlpha.fill(0);

    for (let i = 0; i < effects.length; i++) {
      const eff = effects[i];
      if (eff.button === null || eff.button < 0 || eff.button >= 8 || eff.age > 0.26) continue;
      if (eff.judgment === 'Miss') continue;
      const alpha = Math.max(0, 1 - eff.age / 0.26);
      if (alpha > this.ledFlashAlpha[eff.button]) {
        this.ledFlashAlpha[eff.button] = alpha;
        this.ledFlashColor[eff.button] =
          eff.judgment === 'CriticalPerfect'
            ? '#fde047'
            : eff.judgment === 'PerfectHigh' || eff.judgment === 'PerfectLow'
            ? '#fb923c'
            : eff.judgment === 'Good'
            ? '#4ade80'
            : '#f472b6';
      }
    }

    for (let i = 0; i < 8; i++) {
      const active = (activeButtonMask & (1 << i)) !== 0;
      const flashCol = this.ledFlashColor[i];
      if (!active && !flashCol) continue;

      const a0 = -Math.PI / 2 + i * (Math.PI / 4) + BTN_HALF_GAP;
      const a1 = -Math.PI / 2 + (i + 1) * (Math.PI / 4) - BTN_HALF_GAP;
      const midA = (a0 + a1) * 0.5;

      traceCurvedButtonPath(ctx, cx, cy, R * BTN_INNER_R, R * BTN_OUTER_R, a0, a1);
      if (flashCol) {
        ctx.globalAlpha = 0.38 + this.ledFlashAlpha[i] * 0.55;
        ctx.fillStyle = flashCol;
      } else {
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = '#38bdf8';
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      const labelR = R * ((BTN_INNER_R + BTN_OUTER_R) * 0.5);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.max(11, Math.round(R * 0.085))}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        showKeyHints ? `${i + 1} (${BUTTON_KEYS[i]})` : `${i + 1}`,
        cx + Math.cos(midA) * labelR,
        cy + Math.sin(midA) * labelR
      );
    }
  }

  private drawSensorPolygons(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    lo: number,
    hi: number,
    showAllOutlines: boolean
  ): void {
    for (let i = 0; i < this.sensorPolys.length; i++) {
      const sp = this.sensorPolys[i];
      const active =
        sp.index < 32 ? ((lo >>> sp.index) & 1) !== 0 : ((hi >>> (sp.index - 32)) & 1) !== 0;

      if (active) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.fill(sp.path);
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.65)';
        ctx.lineWidth = 1.6;
        ctx.stroke(sp.path);
      } else if (showAllOutlines) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.20)';
        ctx.lineWidth = 1;
        ctx.stroke(sp.path);
      }
    }

    if (showAllOutlines && this.sensors.length > 0) {
      ctx.font = `700 ${Math.max(9, Math.round(R * 0.042))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < this.sensors.length; i++) {
        const s = this.sensors[i];
        const active =
          s.index < 32 ? ((lo >>> s.index) & 1) !== 0 : ((hi >>> (s.index - 32)) & 1) !== 0;
        ctx.fillStyle = active ? '#e0f2fe' : 'rgba(148, 163, 184, 0.45)';
        ctx.fillText(s.name, cx + s.x * R, cy + s.y * R);
      }
    }
  }

  private drawCenterHudCached(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    snap: FrameSnapshot,
    mode: CenterDisplayMode
  ): void {
    const sc = snap.score;
    let topLabel = 'ACHIEVEMENT';
    let mainText = `${sc.achievement.toFixed(4)}%`;
    let mainColor = '#f8fafc';
    let subText = sc.combo > 0 ? `${sc.combo} COMBO` : sc.rank;

    if (mode === 'ach_sub_101') {
      topLabel = 'THEORETICAL MAX';
      mainText = `${sc.achievement_sub_101.toFixed(4)}%`;
      mainColor = sc.achievement_sub_101 >= 100.5 ? '#fde047' : '#f8fafc';
      subText = sc.combo > 0 ? `${sc.combo} COMBO` : sc.clear_lamp;
    } else if (mode === 'combo') {
      topLabel = sc.clear_lamp === 'AP+' || sc.clear_lamp === 'AP' ? 'ALL PERFECT' : 'COMBO';
      mainText = `${sc.combo}`;
      mainColor = sc.clear_lamp.startsWith('AP') ? '#fde047' : '#38bdf8';
      subText = `${sc.achievement.toFixed(2)}%`;
    } else if (mode === 'dx_score') {
      topLabel = `DX SCORE ${'✦'.repeat(sc.dx_stars)}`;
      mainText = `${sc.dx_score} / ${sc.max_dx_score}`;
      mainColor = '#4ade80';
      subText = `${sc.achievement.toFixed(2)}%`;
    }

    const key = `${mode}|${mainText}|${subText}|${mainColor}`;
    if (key !== this.lastHudKey) {
      this.lastHudKey = key;
      const hctx = this.hudCtx;
      const hw = this.hudCssW;
      const hh = this.hudCssH;
      hctx.save();
      hctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      hctx.clearRect(0, 0, hw, hh);
      hctx.textAlign = 'center';
      hctx.textBaseline = 'middle';

      const topFont = Math.max(9, Math.min(14, Math.round(R * 0.056)));
      const mainFont = Math.max(15, Math.min(34, Math.round(R * 0.125)));
      const subFont = Math.max(10, Math.min(18, Math.round(R * 0.068)));
      const lineGap = Math.max(R * 0.155, mainFont * 0.94);

      hctx.fillStyle = 'rgba(203, 213, 225, 0.75)';
      hctx.font = `700 ${topFont}px system-ui, sans-serif`;
      hctx.fillText(topLabel, hw * 0.5, hh * 0.5 - lineGap);

      hctx.fillStyle = mainColor;
      hctx.font = `800 ${mainFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      hctx.fillText(mainText, hw * 0.5, hh * 0.5);

      hctx.fillStyle = 'rgba(226, 232, 240, 0.86)';
      hctx.font = `700 ${subFont}px system-ui, sans-serif`;
      hctx.fillText(subText, hw * 0.5, hh * 0.5 + lineGap);
      hctx.restore();
    }

    ctx.drawImage(
      this.hudCanvas,
      cx - this.hudCssW * 0.5,
      cy - this.hudCssH * 0.5,
      this.hudCssW,
      this.hudCssH
    );
  }

  private drawJudgmentRing(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    activeButtonMask: number
  ): void {
    const outlineImg = this.skin.get('outline');
    if (outlineImg) {
      const drawSize = R * OUTLINE_DRAW_DIAMETER_RATIO;
      ctx.drawImage(outlineImg, cx - drawSize * 0.5, cy - drawSize * 0.5, drawSize, drawSize);
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(3, R * 0.022);
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.88)';
      ctx.stroke();
    }

    if (activeButtonMask !== 0) {
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        if ((activeButtonMask & (1 << i)) === 0) continue;
        const a = BUTTON_ANGLES[i];
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, R * 0.045, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  private drawTapLines(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    taps: RenderNote[],
    holds: RenderNote[]
  ): void {
    const arcHalfSpan = 0.279; // ±16 deg
    const arcLw = Math.max(1.8, R * 0.011 * noteScale);
    const tickLw = Math.max(1.4, R * 0.008);

    ctx.save();
    ctx.lineCap = 'round';

    const drawOne = (n: RenderNote, isHold: boolean) => {
      if (n.progress <= RING_LINE_MIN_PROGRESS || n.progress > 1.02) return;
      if (isHold && n.hold_ratio > 0) return;

      const r = ringProgressToRadiusFrac(n.progress) * R;
      const fade = Math.min(1, (n.progress - RING_LINE_MIN_PROGRESS) / 0.14);
      const a = BUTTON_ANGLES[n.button % 8];

      const strokeColor = n.is_break
        ? `rgba(255, 85, 51, ${(0.38 * fade).toFixed(3)})`
        : n.is_each
        ? `rgba(250, 204, 21, ${(0.34 * fade).toFixed(3)})`
        : n.is_star
        ? `rgba(56, 189, 248, ${(0.28 * fade).toFixed(3)})`
        : `rgba(255, 112, 184, ${(0.26 * fade).toFixed(3)})`;

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = arcLw;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a - arcHalfSpan, a + arcHalfSpan);
      ctx.stroke();

      // Subtle radial pointer tick inward from the approach arc
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      ctx.lineWidth = tickLw;
      ctx.beginPath();
      ctx.moveTo(cx + cosA * r * 0.91, cy + sinA * r * 0.91);
      ctx.lineTo(cx + cosA * r, cy + sinA * r);
      ctx.stroke();
    };

    for (let i = 0; i < taps.length; i++) drawOne(taps[i], false);
    for (let i = 0; i < holds.length; i++) drawOne(holds[i], true);

    ctx.restore();
  }

  private drawEachGuideArcs(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    taps: RenderNote[],
    holds: RenderNote[]
  ): void {
    const buf = this.eachNotesBuf;
    buf.length = 0;

    for (let i = 0; i < taps.length; i++) {
      const n = taps[i];
      if (n.is_each && n.progress > RING_LINE_MIN_PROGRESS && n.progress <= 1.02) {
        buf.push(n);
      }
    }
    for (let i = 0; i < holds.length; i++) {
      const n = holds[i];
      if (
        n.is_each &&
        n.hold_ratio <= 0 &&
        n.progress > RING_LINE_MIN_PROGRESS &&
        n.progress <= 1.02
      ) {
        buf.push(n);
      }
    }
    if (buf.length < 2) return;

    buf.sort((a, b) => a.time - b.time);

    const outerLw = Math.max(3.6, R * 0.022);
    const innerLw = Math.max(1.6, R * 0.01);

    ctx.save();
    ctx.lineCap = 'round';

    let idx = 0;
    while (idx < buf.length) {
      const first = buf[idx];
      let end = idx + 1;
      while (end < buf.length && Math.abs(buf[end].time - first.time) <= 0.0025) {
        end++;
      }

      if (end - idx >= 2) {
        this.eachBtnMask.fill(0);
        for (let k = idx; k < end; k++) {
          this.eachBtnMask[buf[k].button % 8] = 1;
        }
        let btnCount = 0;
        for (let b = 0; b < 8; b++) {
          if (this.eachBtnMask[b]) {
            this.eachBtnList[btnCount++] = b;
          }
        }

        if (btnCount >= 2) {
          const arcR = ringProgressToRadiusFrac(first.progress) * R;
          const alpha = Math.min(1, (first.progress - RING_LINE_MIN_PROGRESS) / 0.14);

          let aStart = 0;
          let aEnd = Math.PI * 2;
          if (btnCount < 8) {
            let maxGap = 0;
            let startBtn = this.eachBtnList[0];
            for (let j = 0; j < btnCount; j++) {
              const curr = this.eachBtnList[j];
              const next = j + 1 < btnCount ? this.eachBtnList[j + 1] : this.eachBtnList[0];
              const gap = j + 1 < btnCount ? next - curr : next + 8 - curr;
              if (gap > maxGap) {
                maxGap = gap;
                startBtn = next;
              }
            }
            aStart = BUTTON_ANGLES[startBtn];
            aEnd = aStart + (8 - maxGap) * (Math.PI / 4);
          }

          // Pass 1: warm gold outer arc
          ctx.globalCompositeOperation = 'source-over';
          ctx.lineWidth = outerLw;
          ctx.strokeStyle = `rgba(255, 210, 48, ${(0.58 * alpha).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cx, cy, arcR, aStart, aEnd);
          ctx.stroke();

          // Pass 2: crisp additive bright-gold inner core (zero shadowBlur)
          ctx.globalCompositeOperation = 'lighter';
          ctx.lineWidth = innerLw;
          ctx.strokeStyle = `rgba(255, 250, 180, ${(0.85 * alpha).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cx, cy, arcR, aStart, aEnd);
          ctx.stroke();
        }
      }

      idx = end;
    }

    ctx.restore();
  }

  private drawTouchReserves(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    reserves: TouchReserveHint[]
  ): void {
    const borderSize = R * 0.475 * noteScale;
    const r1 = borderSize * 0.56;
    const arm1 = borderSize * 0.15;
    const r2 = borderSize * 0.69;
    const arm2 = borderSize * 0.13;
    const lw1 = Math.max(2.2, R * 0.013);
    const lw2 = Math.max(1.8, R * 0.01);

    const strokeDiamondBrackets = (
      r: number,
      arm: number,
      lw: number,
      isHold: boolean,
      baseColor: string
    ) => {
      ctx.lineWidth = lw;
      for (let k = 0; k < 4; k++) {
        ctx.save();
        ctx.rotate((k * Math.PI) / 2 + Math.PI / 4);
        ctx.strokeStyle = isHold ? TOUCHHOLD_CORNER_COLORS[k] : baseColor;
        ctx.beginPath();
        ctx.moveTo(-arm, -r + arm);
        ctx.lineTo(0, -r);
        ctx.lineTo(arm, -r + arm);
        ctx.stroke();
        ctx.restore();
      }
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 0; i < reserves.length; i++) {
      const hint = reserves[i];
      if (hint.count < 1) continue;

      const px = cx + hint.x * R;
      const py = cy + hint.y * R;
      const baseColor = hint.is_each ? '#facc15' : '#38bdf8';

      ctx.save();
      ctx.translate(px, py);

      // Layer 1 (count >= 1, official touch_border_2)
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.8;
      strokeDiamondBrackets(r1, arm1, lw1, hint.is_hold, baseColor);

      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.26;
      strokeDiamondBrackets(r1, arm1, lw1 * 1.45, hint.is_hold, baseColor);

      // Layer 2 (count >= 2, official touch_border_3)
      if (hint.count >= 2) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.52;
        strokeDiamondBrackets(r2, arm2, lw2, hint.is_hold, baseColor);
      }

      // Compact extra indicator for 3+ queued touches on the same sensor
      if (hint.count >= 3) {
        const badgeY = r2 + R * 0.048;
        const badgeW = Math.max(22, R * 0.11);
        const badgeH = Math.max(13, R * 0.056);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.beginPath();
        ctx.roundRect(-badgeW * 0.5, badgeY - badgeH * 0.5, badgeW, badgeH, badgeH * 0.5);
        ctx.fill();
        ctx.fillStyle = hint.is_hold ? '#fde047' : baseColor;
        ctx.font = `800 ${Math.max(9, Math.round(R * 0.038))}px ui-monospace, SFMono-Regular, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`+${hint.count}`, 0, badgeY + 0.5);
      }

      ctx.restore();
    }

    ctx.restore();
  }

  private drawHoldSparks(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    snapTime: number,
    isBreak: boolean
  ): void {
    const pulse = 0.78 + 0.22 * Math.sin(snapTime * 28.0);

    ctx.save();
    ctx.translate(x, y);
    ctx.globalCompositeOperation = 'lighter';

    // Pulsing golden hold ring
    ctx.beginPath();
    ctx.arc(0, 0, radius * (0.94 + 0.08 * pulse), 0, Math.PI * 2);
    ctx.strokeStyle = isBreak
      ? `rgba(255, 248, 210, ${(0.55 * pulse).toFixed(3)})`
      : `rgba(255, 227, 0, ${(0.48 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(2.5, radius * 0.22);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.86, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 252, 225, ${(0.68 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.4, radius * 0.09);
    ctx.stroke();

    // 6 rotating outward spark ticks (HoldEffectDisplayer)
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1.8, radius * 0.11);
    const baseAngle = snapTime * 5.2;
    for (let k = 0; k < 6; k++) {
      const a = baseAngle + (k * Math.PI) / 3;
      const twinkle = 0.45 + 0.55 * Math.sin(snapTime * 19.0 + k * 1.9);
      const rIn = radius * (0.92 + 0.12 * twinkle);
      const rOut = radius * (1.28 + 0.24 * twinkle);
      ctx.strokeStyle =
        isBreak && k % 2 === 0
          ? `rgba(255, 250, 220, ${(0.72 * twinkle).toFixed(3)})`
          : `rgba(255, 227, 0, ${(0.66 * twinkle).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
      ctx.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawTap(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    note: RenderNote,
    breakPulse: number,
    exBreath: number
  ): void {
    const destScale = ringProgressToScale(note.progress);
    if (destScale <= 0.01) return;

    const px = cx + note.x * R;
    const py = cy + note.y * R;
    const spawnScale = destScale;
    const alpha = Math.max(0, Math.min(1, destScale * 2.5));

    if (note.is_star) {
      // Fade out an unjudged Tap Star cleanly past the judgment line so it never double-draws
      // over the growing Slide guide star at r = 1.0.
      const starAlpha =
        note.progress > 1.02
          ? alpha * Math.max(0, 1 - (note.progress - 1.02) / 0.12)
          : alpha;
      if (starAlpha <= 0.01) return;
      const size = R * 0.2625 * noteScale * spawnScale;
      const isDouble = this.doubleStarKeys.has(
        `${note.button}:${Math.round(note.time * 200)}`
      );
      const starKey: SkinKey = note.is_break
        ? isDouble
          ? 'star_break_double'
          : 'star_break'
        : note.is_each
        ? isDouble
          ? 'star_each_double'
          : 'star_each'
        : isDouble
        ? 'star_double'
        : 'star';
      const img = this.skin.get(starKey);
      const exImg = note.is_ex ? this.skin.get('star_ex') : null;

      ctx.save();
      ctx.globalAlpha = starAlpha;
      ctx.translate(px, py);
      ctx.rotate(note.star_angle);

      // Official EX Star luminous halo (zero shadowBlur)
      if (note.is_ex) {
        const exRgb = note.is_each || note.is_break ? '255, 254, 119' : '255, 255, 255';
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        traceFivePointStar(ctx, size * 0.56);
        ctx.strokeStyle = `rgba(${exRgb}, ${(0.28 * exBreath).toFixed(3)})`;
        ctx.lineWidth = Math.max(3, size * 0.16);
        ctx.stroke();
        traceFivePointStar(ctx, size * 0.51);
        ctx.strokeStyle = `rgba(${exRgb}, ${(0.65 * exBreath).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.5, size * 0.065);
        ctx.stroke();
        ctx.restore();
      }

      if (exImg) {
        const es = size * 1.14;
        ctx.drawImage(exImg, -es * 0.5, -es * 0.5, es, es);
      }
      if (img) {
        ctx.drawImage(img, -size * 0.5, -size * 0.5, size, size);
      } else {
        this.drawFallbackStar(
          ctx,
          size * 0.5,
          note.is_break ? '#ff5500' : note.is_each ? '#facc15' : '#38bdf8'
        );
      }

      // Official Break Star additive 533ms shimmer (BreakShine.anim)
      if (note.is_break) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        traceFivePointStar(ctx, size * 0.52);
        ctx.strokeStyle = `rgba(255, 190, 60, ${(0.22 + 0.35 * breakPulse).toFixed(3)})`;
        ctx.lineWidth = Math.max(2.5, size * 0.13);
        ctx.stroke();
        traceFivePointStar(ctx, size * 0.45);
        ctx.strokeStyle = `rgba(255, 240, 190, ${(0.18 + 0.38 * breakPulse).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.4, size * 0.055);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
      return;
    }

    const size = R * 0.258 * noteScale * spawnScale;
    const tapKey: SkinKey = note.is_break
      ? 'tap_break'
      : note.is_each
      ? 'tap_each'
      : 'tap';
    const img = this.skin.get(tapKey);
    const exImg = note.is_ex ? this.skin.get('tap_ex') : null;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Official EX Tap luminous halo (zero shadowBlur)
    if (note.is_ex) {
      const exRgb = note.is_each || note.is_break ? '255, 254, 119' : '255, 172, 225';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.arc(px, py, size * 0.54, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${exRgb}, ${(0.28 * exBreath).toFixed(3)})`;
      ctx.lineWidth = Math.max(3, size * 0.16);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, size * 0.49, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${exRgb}, ${(0.65 * exBreath).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, size * 0.065);
      ctx.stroke();
      ctx.restore();
    }

    if (exImg) {
      const es = size * 1.14;
      ctx.drawImage(exImg, px - es * 0.5, py - es * 0.5, es, es);
    }
    if (img) {
      ctx.drawImage(img, px - size * 0.5, py - size * 0.5, size, size);
    } else {
      const nr = size * 0.48;
      ctx.beginPath();
      ctx.arc(px, py, nr, 0, Math.PI * 2);
      ctx.fillStyle = note.is_break ? '#ff5500' : note.is_each ? '#facc15' : '#ff5ca8';
      ctx.fill();
      ctx.lineWidth = Math.max(2, nr * 0.2);
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, nr * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
    }

    // Official Break Tap additive 533ms shimmer (BreakShine.anim)
    if (note.is_break) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.arc(px, py, size * 0.51, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 190, 60, ${(0.22 + 0.35 * breakPulse).toFixed(3)})`;
      ctx.lineWidth = Math.max(2.5, size * 0.13);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, size * 0.44, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 240, 190, ${(0.18 + 0.38 * breakPulse).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.4, size * 0.055);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawHold(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    note: RenderNote,
    snapTime: number,
    breakPulse: number,
    exBreath: number
  ): void {
    const destScale = note.hold_ratio > 0 ? 1.0 : ringProgressToScale(note.progress);
    if (destScale <= 0.01) return;

    const a = BUTTON_ANGLES[note.button % 8];
    const headR = ringProgressToRadiusFrac(note.progress) * R;
    const tailR = ringProgressToRadiusFrac(note.tail_progress) * R;
    const spawnScale = Math.max(0.15, destScale);

    const w = R * 0.258 * noteScale * spawnScale;
    const len = Math.max(w * 0.65, headR - tailR + w * 0.5);
    const midR = (headR + tailR) * 0.5;

    const isDropped = note.hold_ratio > 0.015 && !note.is_holding;
    const holdKey: SkinKey = isDropped
      ? 'hold_off'
      : note.is_break
      ? note.is_holding
        ? 'hold_break_on'
        : 'hold_break'
      : note.is_each
      ? note.is_holding
        ? 'hold_each_on'
        : 'hold_each'
      : note.is_holding
      ? 'hold_on'
      : 'hold';

    const img = this.skin.get(holdKey);
    const exImg = note.is_ex ? this.skin.get('hold_ex') : null;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a + Math.PI / 2);

    const yTop = -midR - len * 0.5;

    // Official EX Hold luminous capsule halo (zero shadowBlur)
    if (note.is_ex && !isDropped) {
      const exRgb = note.is_each || note.is_break ? '255, 254, 119' : '255, 172, 225';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.roundRect(-w * 0.52, yTop - w * 0.02, w * 1.04, len + w * 0.04, w * 0.5);
      ctx.strokeStyle = `rgba(${exRgb}, ${(0.28 * exBreath).toFixed(3)})`;
      ctx.lineWidth = Math.max(3, w * 0.16);
      ctx.stroke();
      ctx.strokeStyle = `rgba(${exRgb}, ${(0.65 * exBreath).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, w * 0.065);
      ctx.stroke();
      ctx.restore();
    }

    if (img) {
      if (exImg) {
        this.drawHold3Slice(ctx, exImg, -w * 0.54, yTop - w * 0.04, w * 1.08, len + w * 0.08);
      }
      this.drawHold3Slice(ctx, img, -w * 0.5, yTop, w, len);
    } else {
      ctx.fillStyle = isDropped ? 'rgba(148,163,184,0.4)' : 'rgba(255,92,168,0.45)';
      ctx.strokeStyle = isDropped ? '#94a3b8' : note.is_each ? '#facc15' : '#ff5ca8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-w * 0.45, yTop, w * 0.9, len, w * 0.35);
      ctx.fill();
      ctx.stroke();
    }

    // Official Break Hold additive 533ms capsule shimmer (BreakShine.anim)
    if (note.is_break && !isDropped) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.roundRect(-w * 0.47, yTop + w * 0.02, w * 0.94, len - w * 0.04, w * 0.45);
      ctx.strokeStyle = `rgba(255, 190, 60, ${(0.22 + 0.34 * breakPulse).toFixed(3)})`;
      ctx.lineWidth = Math.max(2.5, w * 0.12);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 240, 190, ${(0.18 + 0.35 * breakPulse).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.4, w * 0.05);
      ctx.stroke();
      ctx.restore();
    }

    // Official active Hold golden pulse ring + rotating sparks
    if (note.is_holding) {
      this.drawHoldSparks(ctx, 0, -headR, w * 0.52, snapTime, note.is_break);
    }

    ctx.restore();
  }

  private drawHold3Slice(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): void {
    const capH = Math.min(dh * 0.48, dw * (HOLD_CAP_SRC / HOLD_SRC_W));
    const midH = Math.max(0, dh - capH * 2);

    ctx.drawImage(img, 0, 0, HOLD_SRC_W, HOLD_CAP_SRC, dx, dy, dw, capH);
    if (midH > 0.5) {
      ctx.drawImage(img, 0, HOLD_CAP_SRC, HOLD_SRC_W, HOLD_MID_SRC, dx, dy + capH, dw, midH);
    }
    ctx.drawImage(
      img,
      0,
      HOLD_SRC_H - HOLD_CAP_SRC,
      HOLD_SRC_W,
      HOLD_CAP_SRC,
      dx,
      dy + dh - capH,
      dw,
      capH
    );
  }

  private drawSlide(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    note: RenderNote,
    breakPulse: number
  ): void {
    const cached = this.slideCache.get(note.id);
    if (!cached) return;

    const baseAlpha = Math.max(0, Math.min(1, note.slide_alpha));
    // Official SlideBase.SlideBarFadeIn rule: Break Slide shimmer activates ONLY once fully faded in (>= 0.99)!
    const shimmerActive = note.is_break && baseAlpha >= 0.99;

    if (cached.isWifi) {
      // Official 11-bar expanding maimai DX WiFi fan (`wifi_0..10.png`, `wifi_each_*`, `wifi_break_*`)!
      const variant = note.is_break ? 'break' : note.is_each ? 'each' : 'normal';
      const fallbackColor = note.is_break ? '#ff6b1a' : note.is_each ? '#fde047' : '#38bdf8';
      if (baseAlpha > 0.005) {
        ctx.save();
        ctx.globalAlpha = baseAlpha;
        for (let i = 0; i < cached.wifiBars.length; i++) {
          const bar = cached.wifiBars[i];
          if (bar.u < note.slide_cleared_u) continue;
          const img = this.skin.getWifi(variant, bar.index);
          const bx = cx + bar.x * R;
          const by = cy + bar.y * R;
          const dw = bar.dwNorm * R;
          const dh = bar.dhNorm * R;
          ctx.save();
          ctx.translate(bx, by);
          ctx.rotate(bar.rad);
          if (img) {
            ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
            if (shimmerActive && breakPulse > 0.02) {
              ctx.globalCompositeOperation = 'lighter';
              ctx.globalAlpha = 0.2 + 0.34 * breakPulse;
              ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
            }
          } else {
            ctx.strokeStyle = fallbackColor;
            ctx.lineWidth = Math.max(3, R * 0.025);
            ctx.beginPath();
            ctx.moveTo(-dw * 0.45, dh * 0.3);
            ctx.lineTo(0, dh * 0.3);
            ctx.lineTo(dw * 0.45, -dh * 0.35);
            ctx.stroke();
            if (shimmerActive && breakPulse > 0.02) {
              ctx.globalCompositeOperation = 'lighter';
              ctx.strokeStyle = `rgba(255, 225, 130, ${(0.22 + 0.35 * breakPulse).toFixed(3)})`;
              ctx.stroke();
            }
          }
          ctx.restore();
        }
        ctx.restore();
      }

      // Official 3 synchronized sweeping WiFi stars (grow 0.5 -> 1.38 during wait, oriented along each lane)!
      if (note.slide_star_u >= 0) {
        const u = Math.max(0, Math.min(1, note.slide_star_u));
        const grow = u > 0 ? 1 : Math.max(0, Math.min(1, note.hold_ratio));
        const starAlpha = u > 0 ? 1 : grow;
        if (starAlpha > 0.01) {
          const starScale = u > 0 ? 1.38 : 0.5 + grow * 0.88;
          const starSize = R * 0.23 * noteScale * starScale;
          const starKey: SkinKey = note.is_break
            ? 'star_break'
            : note.is_each
            ? 'star_each'
            : 'star';
          const starImg = this.skin.get(starKey);
          const targets: ReadonlyArray<[number, number]> = [
            [cached.wifiLeftEndX, cached.wifiLeftEndY],
            [cached.wifiCenterEndX, cached.wifiCenterEndY],
            [cached.wifiRightEndX, cached.wifiRightEndY],
          ];
          for (let k = 0; k < 3; k++) {
            const [ex, ey] = targets[k];
            const dx = ex - cached.wifiStartX;
            const dy = ey - cached.wifiStartY;
            const sx = cx + (cached.wifiStartX + dx * u) * R;
            const sy = cy + (cached.wifiStartY + dy * u) * R;
            const laneAngle = Math.atan2(dy, dx) + Math.PI / 2;
            ctx.save();
            ctx.globalAlpha = starAlpha;
            ctx.translate(sx, sy);
            ctx.rotate(laneAngle);
            if (starImg) {
              ctx.drawImage(starImg, -starSize * 0.5, -starSize * 0.5, starSize, starSize);
            } else {
              this.drawFallbackStar(ctx, starSize * 0.5, fallbackColor);
            }
            if (note.is_break) {
              ctx.globalCompositeOperation = 'lighter';
              traceFivePointStar(ctx, starSize * 0.5);
              ctx.strokeStyle = `rgba(255, 200, 75, ${(0.22 + 0.35 * breakPulse).toFixed(3)})`;
              ctx.lineWidth = Math.max(2, starSize * 0.11);
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }
      return;
    }

    const slideKey: SkinKey = note.is_break
      ? 'slide_break'
      : note.is_each
      ? 'slide_each'
      : 'slide';
    const chevImg = this.skin.get(slideKey);

    const chevH = R * 0.195 * noteScale;
    const chevW = chevH * (70 / 94);

    if (baseAlpha > 0.005) {
      this.drawChevronList(
        ctx,
        cx,
        cy,
        R,
        cached.main,
        note.slide_cleared_u,
        chevImg,
        chevW,
        chevH,
        baseAlpha,
        note.is_break ? '#ff6b1a' : note.is_each ? '#fde047' : '#38bdf8',
        shimmerActive ? breakPulse : -1
      );
    }

    // Official `SlideRoot` guide star: fades & scales 0.5 -> 1.45 during `[note.time, slide_start]`,
    // then glides at full `1.45x` size aligned along the slide track tangent (`note.star_angle`).
    if (note.slide_star_u >= 0) {
      const moving = note.slide_star_u > 0;
      const grow = moving ? 1 : Math.max(0, Math.min(1, note.hold_ratio));
      const starAlpha = moving ? 1 : grow;
      if (starAlpha > 0.01) {
        const sx = cx + note.x * R;
        const sy = cy + note.y * R;
        const starScale = moving ? 1.45 : 0.5 + grow * 0.95;
        const starSize = R * 0.2625 * noteScale * starScale;
        const starKey: SkinKey = note.is_break
          ? 'star_break'
          : note.is_each
          ? 'star_each'
          : 'star';
        const starImg = this.skin.get(starKey);

        ctx.save();
        ctx.globalAlpha = starAlpha;
        ctx.translate(sx, sy);
        ctx.rotate(note.star_angle);
        if (starImg) {
          ctx.drawImage(starImg, -starSize * 0.5, -starSize * 0.5, starSize, starSize);
        } else {
          this.drawFallbackStar(
            ctx,
            starSize * 0.5,
            note.is_break ? '#ff6b1a' : note.is_each ? '#fde047' : '#38bdf8'
          );
        }
        if (note.is_break) {
          ctx.globalCompositeOperation = 'lighter';
          traceFivePointStar(ctx, starSize * 0.51);
          ctx.strokeStyle = `rgba(255, 195, 65, ${(0.22 + 0.35 * breakPulse).toFixed(3)})`;
          ctx.lineWidth = Math.max(2.4, starSize * 0.12);
          ctx.stroke();
          traceFivePointStar(ctx, starSize * 0.44);
          ctx.strokeStyle = `rgba(255, 240, 190, ${(0.18 + 0.36 * breakPulse).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.4, starSize * 0.055);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  private drawChevronList(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    list: ChevronSample[],
    clearedU: number,
    img: HTMLImageElement | null,
    w: number,
    h: number,
    alpha: number,
    fallbackColor: string,
    breakShimmerPulse: number
  ): void {
    const doShimmer = breakShimmerPulse >= 0;
    const shimmerAlpha = doShimmer ? 0.18 + 0.32 * breakShimmerPulse : 0;

    ctx.save();
    ctx.globalAlpha = alpha;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.u < clearedU) continue;
      const px = cx + c.x * R;
      const py = cy + c.y * R;
      ctx.save();
      ctx.translate(px, py);
      if (img) {
        ctx.rotate(c.angle + Math.PI);
        ctx.drawImage(img, -w * 0.5, -h * 0.5, w, h);
        if (doShimmer && shimmerAlpha > 0.02) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = shimmerAlpha;
          ctx.drawImage(img, -w * 0.5, -h * 0.5, w, h);
        }
      } else {
        ctx.rotate(c.angle);
        ctx.strokeStyle = fallbackColor;
        ctx.lineWidth = Math.max(2.5, R * 0.022);
        ctx.beginPath();
        ctx.moveTo(-w * 0.45, -h * 0.4);
        ctx.lineTo(w * 0.35, 0);
        ctx.lineTo(-w * 0.45, h * 0.4);
        ctx.stroke();
        if (doShimmer && shimmerAlpha > 0.02) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `rgba(255, 225, 130, ${shimmerAlpha.toFixed(3)})`;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawTouchNote(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    note: RenderNote,
    snapTime: number
  ): void {
    const px = cx + note.x * R;
    const py = cy + note.y * R;
    const rawP = Math.max(0, note.progress);
    const p = Math.min(1, rawP);
    const isHold = note.kind === 'TouchHold';
    const isDropped = isHold && note.hold_ratio > 0.015 && !note.is_holding;
    const arrived = rawP >= 0.995 || (isHold && note.hold_ratio > 0);

    // Exact official SDGB_160 sprite proportions (`R = 480 px`):
    // - `touch.png` / `touchhold_0..3.png`: 112x82 -> 0.2333 R x 0.1708 R
    // - `touch_border.png` (`UI_NOTES_Touch_Just`): 228x228 -> 0.4750 R
    // - `touchhold_border.png`: 211x210 -> 0.4396 R
    // - `touch_point.png`: 32x32 -> 0.0667 R
    const borderSize = R * (isHold ? 0.4396 : 0.475) * noteScale;
    const petalW = R * 0.2333 * noteScale;
    const petalH = R * 0.1708 * noteScale;

    // Official SDGB_160 / MajdataPlay closing curve:
    // - First 20% (`p ∈ [0, 0.20]`): petals fade in at outer spread (`alpha: 0 -> 1`).
    // - Remaining 80% (`p ∈ [0.20, 1.0]`): exponential snap-close onto exact prefab center offsets
    //   (`34/480 = 0.0708 R` for TouchNote_B, `hypot(30,30)/480 = 0.0884 R` for TouchHold_C)
    //   with ZERO artificial center gap!
    const petalAlpha = isDropped ? 0.48 : p < 0.2 ? Math.max(0, p / 0.2) : 1;
    const closedOffset = (isHold ? 0.0884 : 0.0708) * R * noteScale;
    const maxExtraSpread = 0.145 * R * noteScale;
    let extraSpread = maxExtraSpread;
    if (p >= 1) {
      extraSpread = 0;
    } else if (p > 0.2) {
      const u = (p - 0.2) / 0.8; // 0..1
      const rawDist = -Math.exp(-3.44 * (1 - u) - 0.85) + 0.42;
      const spreadFrac = Math.max(0, Math.min(1, rawDist / 0.4));
      extraSpread = spreadFrac * maxExtraSpread;
    }
    const spread = closedOffset + extraSpread;

    ctx.save();
    ctx.translate(px, py);

    // 1. Official `Just` / `TouchHold` border: ONLY illuminates on arrival (`arrived == true`)!
    if (arrived) {
      if (isHold) {
        const borderImg = this.skin.get(isDropped ? 'touchhold_off' : 'touchhold_border');
        const remainFrac = Math.max(0, Math.min(1, 1 - note.hold_ratio));
        if (borderImg) {
          // Dim full track underlay
          ctx.globalAlpha = isDropped ? 0.25 : 0.22;
          ctx.drawImage(
            borderImg,
            -borderSize * 0.5,
            -borderSize * 0.5,
            borderSize,
            borderSize
          );
          // Official clockwise radial progress mask (mirrors TouchHoldC `_Amount`)
          if (remainFrac > 0.005) {
            ctx.save();
            ctx.globalAlpha = isDropped ? 0.55 : 0.96;
            const startA = -Math.PI / 2 + Math.PI * 2 * (1 - remainFrac);
            const endA = -Math.PI / 2 + Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, borderSize * 0.75, startA, endA);
            ctx.closePath();
            ctx.clip();
            ctx.drawImage(
              borderImg,
              -borderSize * 0.5,
              -borderSize * 0.5,
              borderSize,
              borderSize
            );
            ctx.restore();
          }
        }
      } else {
        const justImg = this.skin.get(note.is_each ? 'touch_border_each' : 'touch_border');
        if (justImg) {
          ctx.globalAlpha = 0.95;
          ctx.drawImage(
            justImg,
            -borderSize * 0.5,
            -borderSize * 0.5,
            borderSize,
            borderSize
          );
        }
      }
    }

    // 2. Four converging petals (`TouchNote_B`: Up/Right/Down/Left; `TouchHold_C`: 45° R/Y/G/B)
    ctx.globalAlpha = petalAlpha;
    const singlePetalImg = isHold
      ? null
      : this.skin.get(note.is_each ? 'touch_each' : 'touch');

    for (let k = 0; k < 4; k++) {
      const petalImg = isHold
        ? this.skin.get(`touchhold_${k}` as SkinKey)
        : singlePetalImg;
      ctx.save();
      ctx.rotate(isHold ? (-3 * Math.PI) / 4 + (k * Math.PI) / 2 : (k * Math.PI) / 2);
      if (petalImg) {
        ctx.drawImage(petalImg, -petalW * 0.5, spread - petalH * 0.5, petalW, petalH);
      } else {
        ctx.fillStyle = note.is_each ? '#facc15' : '#22d3ee';
        ctx.beginPath();
        ctx.moveTo(0, spread - petalH * 0.45);
        ctx.lineTo(-petalW * 0.45, spread + petalH * 0.45);
        ctx.lineTo(petalW * 0.45, spread + petalH * 0.45);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // 3. Center target point (`UI_NOTES_Touch_Point`)
    ctx.globalAlpha = Math.min(1, petalAlpha + 0.15);
    const ptImg = this.skin.get(note.is_each ? 'touch_point_each' : 'touch_point');
    const ptSize = R * 0.0667 * noteScale;
    if (ptImg) {
      ctx.drawImage(ptImg, -ptSize * 0.5, -ptSize * 0.5, ptSize, ptSize);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, ptSize * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    if (note.has_fireworks) {
      ctx.globalAlpha = Math.min(0.85, petalAlpha);
      ctx.beginPath();
      ctx.arc(0, 0, borderSize * 0.52, 0, Math.PI * 2);
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Active TouchHold rotating golden sparks (`HoldEffectDisplayer`)
    if (isHold && note.is_holding) {
      this.drawHoldSparks(ctx, 0, 0, borderSize * 0.36, snapTime, false);
    }

    ctx.restore();
  }

  private drawFallbackStar(ctx: CanvasRenderingContext2D, radius: number, fill: string): void {
    traceFivePointStar(ctx, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  private drawHanabi(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    px: number,
    py: number,
    age: number
  ): void {
    if (age < 0 || age > 0.85) return;

    ctx.save();
    // Clip strictly inside circular glass screen so edge Hanabi blooms never bleed onto white bezel!
    ctx.beginPath();
    ctx.arc(cx, cy, R * SCREEN_OUTER_R, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(px, py);
    ctx.globalCompositeOperation = 'lighter';

    // Layer 1 (`ColorBall` inner flash): 0..0.19s rapid bright warm-white/pink bloom
    if (age < 0.19) {
      const t1 = age / 0.19;
      const r1 = R * (0.06 + t1 * 0.2);
      const a1 = (1 - t1) * (1 - t1) * 0.9;
      ctx.fillStyle = `rgba(255, 224, 244, ${(a1 * 0.52).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, r1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 250, 252, ${a1.toFixed(3)})`;
      ctx.lineWidth = Math.max(2, R * 0.024 * (1 - t1));
      ctx.stroke();
    }

    // Layer 2 (`ColorBallBig` pastel outer halo): 0..0.48s soft rose-pink & cyan wash
    if (age < 0.48) {
      const t2 = age / 0.48;
      const ease2 = 1 - (1 - t2) * (1 - t2);
      const r2 = R * (0.2 + ease2 * 0.34);
      const a2 = (1 - t2) * 0.48;
      ctx.strokeStyle = `rgba(244, 114, 182, ${a2.toFixed(3)})`;
      ctx.lineWidth = Math.max(4, R * 0.075 * (1 - t2 * 0.7));
      ctx.beginPath();
      ctx.arc(0, 0, r2, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(103, 232, 249, ${(a2 * 0.75).toFixed(3)})`;
      ctx.lineWidth = Math.max(2.5, R * 0.04 * (1 - t2 * 0.65));
      ctx.beginPath();
      ctx.arc(0, 0, r2 * 0.78, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Layer 3 (`Firework` rotating multi-ring starburst): 0.03..0.55s (smoothly finishes before 0.55s prune)
    if (age >= 0.025 && age < 0.56) {
      const t3 = Math.min(1, (age - 0.025) / 0.525);
      const ease3 = 1 - (1 - t3) * (1 - t3) * (1 - t3);
      const outerR = R * (0.08 + ease3 * 0.76);
      const rot = -1.13 * ease3; // smooth -65 deg rotation
      const fade3 = t3 < 0.15 ? t3 / 0.15 : Math.max(0, 1 - (t3 - 0.15) / 0.85);

      ctx.save();
      ctx.rotate(rot);

      // 4 staggered glowing pastel rings (Lavender, Gold, Cyan, Pink)
      const ringLw = Math.max(1.8, R * 0.018 * (1 - t3 * 0.6));
      ctx.lineWidth = ringLw;

      ctx.strokeStyle = `rgba(192, 132, 252, ${(fade3 * 0.55).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, outerR * 0.52, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(253, 224, 71, ${(fade3 * 0.65).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, outerR * 0.7, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(103, 232, 249, ${(fade3 * 0.72).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, outerR * 0.85, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 133, 192, ${(fade3 * 0.78).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, outerR, 0, Math.PI * 2);
      ctx.stroke();

      // 12 staggered starburst petals (alternating 0.76r and 0.98r)
      const petalLen = Math.max(5, R * 0.055 * (1 - t3 * 0.35));
      const petalHalfW = petalLen * 0.34;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const dist = outerR * (k % 2 === 0 ? 0.98 : 0.76);
        const col =
          k % 3 === 0
            ? `rgba(255, 133, 192, ${(fade3 * 0.88).toFixed(3)})`
            : k % 3 === 1
            ? `rgba(103, 232, 249, ${(fade3 * 0.88).toFixed(3)})`
            : `rgba(253, 224, 71, ${(fade3 * 0.88).toFixed(3)})`;
        ctx.save();
        ctx.rotate(a);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(dist - petalLen * 0.55, 0);
        ctx.lineTo(dist, -petalHalfW);
        ctx.lineTo(dist + petalLen * 0.65, 0);
        ctx.lineTo(dist, petalHalfW);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // 16 radial sparkle streaks shooting outward with twinkling opacity
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.5, R * 0.011 * (1 - t3 * 0.5));
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2 + 0.196;
        const twinkle = 0.45 + 0.55 * Math.sin(t3 * 22 + k * 2.1);
        const rStart = outerR * (0.68 + 0.14 * (k % 2));
        const rEnd = outerR * (1.06 + 0.12 * twinkle);
        ctx.strokeStyle =
          k % 2 === 0
            ? `rgba(255, 250, 210, ${(fade3 * twinkle * 0.85).toFixed(3)})`
            : `rgba(255, 180, 225, ${(fade3 * twinkle * 0.82).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * rStart, Math.sin(a) * rStart);
        ctx.lineTo(Math.cos(a) * rEnd, Math.sin(a) * rEnd);
        ctx.stroke();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  private drawSlideOkBanner(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    eff: JudgeEffect,
    showFastLate: boolean
  ): void {
    const age = eff.age;
    if (age < 0 || age > 0.5) return;

    // Official StarOver.anim envelope: 0..33ms fade-in, 33..283ms hold, 283..500ms fade-out
    const alpha =
      age < 0.033
        ? age / 0.033
        : age < 0.283
        ? 1.0
        : Math.max(0, 1 - (age - 0.283) / 0.217);
    if (alpha <= 0.01) return;

    const popScale =
      age < 0.06
        ? 0.85 + (age / 0.06) * 0.19
        : age < 0.14
        ? 1.04 - ((age - 0.06) / 0.08) * 0.04
        : 1.0;

    let label = 'CRITICAL';
    let mainColor = '#ffd700';
    let edgeColor = '#fffbeb';
    if (eff.judgment === 'CriticalPerfect') {
      label = 'CRITICAL';
      mainColor = '#ffd700';
      edgeColor = '#fffbeb';
    } else if (eff.judgment === 'PerfectHigh' || eff.judgment === 'PerfectLow') {
      mainColor = '#ffe066';
      if (showFastLate && eff.fast_late === 'Fast') {
        label = 'FAST PERFECT';
        edgeColor = '#38bdf8';
      } else if (showFastLate && eff.fast_late === 'Late') {
        label = 'LATE PERFECT';
        edgeColor = '#fb7185';
      } else {
        label = 'PERFECT';
        edgeColor = '#fb923c';
      }
    } else if (
      eff.judgment === 'GreatHigh' ||
      eff.judgment === 'GreatMid' ||
      eff.judgment === 'GreatLow'
    ) {
      if (eff.fast_late === 'Fast') {
        label = 'FAST GREAT';
        mainColor = '#38bdf8';
        edgeColor = '#bae6fd';
      } else if (eff.fast_late === 'Late') {
        label = 'LATE GREAT';
        mainColor = '#ff6b9d';
        edgeColor = '#fbcfe8';
      } else {
        label = 'GREAT';
        mainColor = '#f472b6';
        edgeColor = '#fbcfe8';
      }
    } else if (eff.judgment === 'Good') {
      mainColor = '#4ade80';
      if (eff.fast_late === 'Fast') {
        label = 'FAST GOOD';
        edgeColor = '#38bdf8';
      } else if (eff.fast_late === 'Late') {
        label = 'LATE GOOD';
        edgeColor = '#fb7185';
      } else {
        label = 'GOOD';
        edgeColor = '#86efac';
      }
    } else {
      label = eff.fast_late === 'Late' ? 'TOO LATE' : 'MISS';
      mainColor = '#94a3b8';
      edgeColor = '#cbd5e1';
    }

    // Subtle endpoint completion spark at exact slide finish point
    if (eff.judgment !== 'Miss' && age < 0.28) {
      const bt = age / 0.28;
      const ex = cx + eff.x * R;
      const ey = cy + eff.y * R;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (1 - bt) * 0.85;
      ctx.strokeStyle = mainColor;
      ctx.lineWidth = Math.max(2, (1 - bt) * (eff.is_break ? 7 : 4.5));
      ctx.beginPath();
      ctx.arc(ex, ey, R * (0.07 + bt * (eff.is_break ? 0.24 : 0.16)) * noteScale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Align cleanly with slide_angle while ALWAYS flipping upright (angle in [-PI/2, PI/2])!
    let angle = eff.slide_angle ?? 0;
    angle = Math.atan2(Math.sin(angle), Math.cos(angle));
    if (angle > Math.PI / 2) angle -= Math.PI;
    else if (angle < -Math.PI / 2) angle += Math.PI;

    const fontPx = Math.max(11, Math.round(R * (eff.is_break ? 0.068 : 0.06) * noteScale));
    const pillH = fontPx * 1.75;
    const pillW = Math.max(fontPx * (label.length * 0.72 + 1.5), R * 0.34 * noteScale);
    const halfW = pillW * 0.5;
    const halfH = pillH * 0.5;

    const breakImg = eff.is_break && eff.break_score > 0 ? this.skin.getBreakScore(eff.break_score) : null;
    const breakW = breakImg ? R * 0.28 * noteScale : 0;
    const breakH = breakImg
      ? breakW * (breakImg.naturalHeight / Math.max(1, breakImg.naturalWidth))
      : 0;
    const extW = Math.max(halfW, breakW * 0.5);
    const extH = halfH + (breakH > 0 ? breakH + 3 : 0);

    // Pull banner inward toward playfield center using exact rotated-box projection onto the
    // circular glass screen (`SCREEN_OUTER_R`) so it NEVER overflows onto the outer buttons!
    const dist = Math.hypot(eff.x, eff.y);
    let bx = cx + eff.x * R;
    let by = cy + eff.y * R;
    if (dist > 0.01) {
      const radialAngle = Math.atan2(eff.y, eff.x);
      const relA = radialAngle - angle;
      const absCos = Math.abs(Math.cos(relA));
      const absSin = Math.abs(Math.sin(relA));
      const maxPop = 1.05;
      const radExt = (extW * absCos + extH * absSin) * maxPop;
      const tanExt = (extW * absSin + extH * absCos) * maxPop;
      const safeScreenR = (SCREEN_OUTER_R - 0.03) * R;
      const maxCenterR =
        Math.sqrt(Math.max(0, safeScreenR * safeScreenR - tanExt * tanExt)) - radExt;
      const clampedDist = Math.min(dist * 0.82, Math.max(0.18, maxCenterR / R));
      const pullScale = clampedDist / dist;
      bx = cx + eff.x * pullScale * R;
      by = cy + eff.y * pullScale * R;
    }

    // BreakStarOver.anim 15Hz strobe (period = 66.7ms) for Break CP
    const isBreakCpStrobe =
      eff.is_break &&
      eff.judgment === 'CriticalPerfect' &&
      Math.sin((age / 0.0667) * Math.PI * 2) > 0;

    ctx.save();
    // Belt-and-suspenders clip to circular glass screen
    ctx.beginPath();
    ctx.arc(cx, cy, R * SCREEN_OUTER_R, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(bx, by);
    ctx.rotate(angle);
    ctx.scale(popScale, popScale);
    ctx.globalAlpha = alpha;

    // Angled arcade ribbon backdrop
    ctx.fillStyle = 'rgba(15, 23, 42, 0.76)';
    ctx.beginPath();
    ctx.roundRect(-halfW, -halfH, pillW, pillH, halfH * 0.55);
    ctx.fill();

    // Colored border + twin edge end-cap accents
    ctx.strokeStyle = mainColor;
    ctx.lineWidth = Math.max(1.8, R * 0.011);
    ctx.stroke();

    ctx.fillStyle = edgeColor;
    const capW = Math.max(3.5, pillH * 0.16);
    ctx.beginPath();
    ctx.roundRect(-halfW + 3, -halfH * 0.58, capW, halfH * 1.16, capW * 0.5);
    ctx.roundRect(halfW - 3 - capW, -halfH * 0.58, capW, halfH * 1.16, capW * 0.5);
    ctx.fill();

    // Break additive glint / 15Hz strobe
    if (eff.is_break) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = isBreakCpStrobe
        ? 'rgba(255, 250, 210, 0.85)'
        : 'rgba(255, 200, 60, 0.42)';
      ctx.lineWidth = Math.max(3, R * 0.018);
      ctx.beginPath();
      ctx.roundRect(-halfW, -halfH, pillW, pillH, halfH * 0.55);
      ctx.stroke();
      ctx.restore();
    }

    // Crisp bold upright uppercase label
    ctx.font = `900 ${fontPx}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2.6, fontPx * 0.22);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.strokeText(label, 0, 0.5);
    ctx.fillStyle = isBreakCpStrobe ? '#fffbeb' : mainColor;
    ctx.fillText(label, 0, 0.5);

    // Optional Break Slide score below banner (still upright)
    if (breakImg) {
      ctx.drawImage(breakImg, -breakW * 0.5, halfH + 3, breakW, breakH);
    }

    ctx.restore();
  }

  private drawEffect(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    eff: JudgeEffect,
    showFastLate: boolean
  ): void {
    // Dedicated official oriented SlideOK endpoint banner for Slide judgments!
    if (eff.is_slide) {
      this.drawSlideOkBanner(ctx, cx, cy, R, noteScale, eff, showFastLate);
      return;
    }

    const t = Math.min(1, eff.age / 0.52);
    const alpha = 1 - t * t;
    const popScale = t < 0.14 ? 0.72 + (t / 0.14) * 0.36 : 1.08 - (t - 0.14) * 0.12;
    const px = cx + eff.x * R;
    const py = cy + eff.y * R;

    let burstColor = '#fde047';
    let burstRgb = '255, 215, 0';
    let judgeKey: SkinKey = eff.is_break ? 'judge_cp_break' : 'judge_cp';
    if (eff.judgment === 'PerfectHigh' || eff.judgment === 'PerfectLow') {
      burstColor = '#fb923c';
      burstRgb = '255, 190, 70';
      judgeKey = eff.is_break ? 'judge_p_break' : 'judge_p';
    } else if (
      eff.judgment === 'GreatHigh' ||
      eff.judgment === 'GreatMid' ||
      eff.judgment === 'GreatLow'
    ) {
      burstColor = '#f472b6';
      burstRgb = '255, 107, 157';
      judgeKey = 'judge_great';
    } else if (eff.judgment === 'Good') {
      burstColor = '#4ade80';
      burstRgb = '74, 222, 128';
      judgeKey = 'judge_good';
    } else if (eff.judgment === 'Miss') {
      burstColor = '#94a3b8';
      burstRgb = '148, 163, 184';
      judgeKey = 'judge_miss';
    }

    // 1. Multi-Ring Hanabi Fireworks (3-layer additive bloom, strictly clipped inside ring!)
    if (eff.has_fireworks) {
      this.drawHanabi(ctx, cx, cy, R, px, py, eff.age);
    }

    // 2. Upgraded Additive Hit Bursts (Break / Touch / Tap — zero shadowBlur)
    if (eff.judgment !== 'Miss') {
      if (eff.is_break && eff.age < 0.4) {
        const bt = eff.age / 0.4;
        const ease = 1 - (1 - bt) * (1 - bt);
        const fade = 1 - bt;
        ctx.save();
        ctx.translate(px, py);
        ctx.globalCompositeOperation = 'lighter';

        // Warm-white center flash (first 140ms)
        if (bt < 0.35) {
          const ft = 1 - bt / 0.35;
          ctx.fillStyle = `rgba(255, 250, 220, ${(ft * 0.72).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(0, 0, R * (0.05 + (1 - ft) * 0.14) * noteScale, 0, Math.PI * 2);
          ctx.fill();
        }

        // Dual concentric golden-orange shockwaves
        const rOuter = R * (0.08 + ease * 0.26) * noteScale;
        const rInner = R * (0.05 + ease * 0.19) * noteScale;
        ctx.strokeStyle = `rgba(255, 175, 45, ${(fade * 0.92).toFixed(3)})`;
        ctx.lineWidth = Math.max(2, fade * 8.5);
        ctx.beginPath();
        ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 248, 200, ${(fade * 0.85).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.5, fade * 4.5);
        ctx.beginPath();
        ctx.arc(0, 0, rInner, 0, Math.PI * 2);
        ctx.stroke();

        // 12 sharp starburst rays
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(1.5, fade * 3.4);
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2 + bt * 0.28;
          const r0 = rInner * (k % 2 === 0 ? 0.65 : 0.82);
          const r1 = rOuter * (k % 2 === 0 ? 1.28 : 1.05);
          ctx.strokeStyle =
            k % 2 === 0
              ? `rgba(255, 245, 190, ${(fade * 0.9).toFixed(3)})`
              : `rgba(255, 145, 40, ${(fade * 0.82).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
          ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
          ctx.stroke();
        }

        ctx.restore();
      } else if (eff.is_touch && eff.age < 0.34) {
        // 20-frame (0.33s) diamond-rotated bloom + 4 diagonal sparkle chevrons along ±45°, ±135°
        const tt = eff.age / 0.34;
        const ease = 1 - (1 - tt) * (1 - tt);
        const fade = 1 - tt;
        const halfDiag = R * (0.09 + ease * 0.19) * noteScale;

        ctx.save();
        ctx.translate(px, py);
        ctx.globalCompositeOperation = 'lighter';

        // Diamond bloom ring
        ctx.save();
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = `rgba(${burstRgb}, ${(fade * 0.88).toFixed(3)})`;
        ctx.lineWidth = Math.max(2, fade * 5.2);
        ctx.strokeRect(-halfDiag * 0.72, -halfDiag * 0.72, halfDiag * 1.44, halfDiag * 1.44);
        ctx.restore();

        // 4 diagonal sparkle chevrons matching Touch petal axes
        const chevArm = Math.max(5, R * 0.045 * noteScale * (1 - tt * 0.3));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(1.8, fade * 3.4);
        ctx.strokeStyle = `rgba(255, 250, 225, ${(fade * 0.9).toFixed(3)})`;
        for (let k = 0; k < 4; k++) {
          ctx.save();
          ctx.rotate((k * Math.PI) / 2 + Math.PI / 4);
          ctx.beginPath();
          ctx.moveTo(-chevArm, -halfDiag + chevArm);
          ctx.lineTo(0, -halfDiag);
          ctx.lineTo(chevArm, -halfDiag + chevArm);
          ctx.stroke();
          ctx.restore();
        }

        ctx.restore();
      } else if (eff.age < 0.25) {
        // Normal Tap / Star / Hold hit: crisp shockwave + 8 radial spark streaks
        const nt = eff.age / 0.25;
        const ease = 1 - (1 - nt) * (1 - nt);
        const fade = 1 - nt;
        const burstR = R * (0.06 + ease * 0.18) * noteScale;

        ctx.save();
        ctx.translate(px, py);
        ctx.globalCompositeOperation = 'lighter';

        ctx.strokeStyle = `rgba(${burstRgb}, ${(fade * 0.92).toFixed(3)})`;
        ctx.lineWidth = Math.max(2, fade * 5.2);
        ctx.beginPath();
        ctx.arc(0, 0, burstR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(1.5, fade * 2.8);
        ctx.strokeStyle = `rgba(255, 250, 225, ${(fade * 0.85).toFixed(3)})`;
        const r0 = burstR * 0.72;
        const r1 = burstR * 1.24;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + 0.2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
          ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
          ctx.stroke();
        }

        ctx.restore();
      }
    }

    // 3. Judgment Sprite, Break Score Sprite & Fast/Late Indicator
    ctx.save();
    ctx.globalAlpha = alpha;

    const pull = Math.hypot(eff.x, eff.y) > 0.7 ? 0.78 : 1.0;
    const tx = cx + eff.x * R * pull;
    const ty = cy + eff.y * R * pull - t * R * 0.04;

    const jImg = this.skin.get(judgeKey);
    const jW = R * (eff.is_break ? 0.4 : 0.35) * noteScale * popScale;
    const jH = jW * (82 / 223);
    if (jImg) {
      ctx.drawImage(jImg, tx - jW * 0.5, ty - jH * 0.5, jW, jH);
    } else {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.max(11, Math.round(R * 0.06))}px system-ui, sans-serif`;
      ctx.fillStyle = burstColor;
      ctx.fillText(eff.judgment === 'CriticalPerfect' ? 'CRITICAL' : eff.label, tx, ty);
    }

    if (eff.is_break && eff.break_score > 0) {
      const bImg = this.skin.getBreakScore(eff.break_score);
      if (bImg) {
        const bw = R * 0.34 * noteScale * popScale;
        const bh = bw * (bImg.naturalHeight / Math.max(1, bImg.naturalWidth));
        ctx.drawImage(bImg, tx - bw * 0.5, ty + jH * 0.45, bw, bh);
      }
    }

    if (
      showFastLate &&
      eff.fast_late !== 'Exact' &&
      eff.judgment !== 'CriticalPerfect' &&
      eff.judgment !== 'Miss'
    ) {
      const flImg = this.skin.get(eff.fast_late === 'Fast' ? 'fast' : 'late');
      const fw = R * 0.25 * noteScale;
      const fh = fw * (82 / 223);
      if (flImg) {
        ctx.drawImage(flImg, tx - fw * 0.5, ty - jH * 0.5 - fh * 0.85, fw, fh);
      }
    }

    ctx.restore();
  }
}
