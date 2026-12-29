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

interface CachedSlidePath {
  main: ChevronSample[];
  wifiLeft: ChevronSample[];
  wifiRight: ChevronSample[];
}

const BUTTON_ANGLES = Array.from(
  { length: 8 },
  (_, i) => -Math.PI / 2 + (i + 0.5) * (Math.PI / 4)
);

const BUTTON_KEYS = ['E', 'D', 'C', 'X', 'Z', 'A', 'Q', 'W'];

// Exact measured pixel ratio of the judgment ring inside `public/skin/outline.png` (980x980):
// ring radius = 480.5px, half-width = 490px -> 480.5 / 490 = 0.980612
const OUTLINE_DRAW_DIAMETER_RATIO = 2 / 0.980612;

// Exact 3-slice vertical boundaries for `HoldSkins/hold*.png` (122x200)
const HOLD_SRC_W = 122;
const HOLD_SRC_H = 200;
const HOLD_CAP_SRC = 42;
const HOLD_MID_SRC = HOLD_SRC_H - HOLD_CAP_SRC * 2; // 116px

// Authentic maimai DX cabinet outer button geometry (relative to judgment ring radius R)
const BEZEL_HOUSING_OUTER = 1.315;
const BTN_INNER_R = 1.032;
const BTN_OUTER_R = 1.288;
const BTN_HALF_GAP = 0.052; // ~6 deg tactile seam between adjacent physical buttons

function traceCurvedButtonPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  a0: number,
  a1: number
): void {
  const insetA = 0.025;
  ctx.beginPath();
  ctx.arc(cx, cy, rOut, a0 + insetA, a1 - insetA);
  ctx.arc(cx, cy, rIn, a1 - insetA * 0.5, a0 + insetA * 0.5, true);
  ctx.closePath();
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

  const count = Math.max(4, Math.min(28, Math.round(total / spacingNorm)));
  const out: ChevronSample[] = [];
  let segIdx = 0;

  for (let k = 0; k < count; k++) {
    // Keep chevrons cleanly inset from the start/end button dots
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
 * High-FPS (60/120Hz) Official-Skin Canvas2D Renderer for MaiTouch DX:
 * - Zero `shadowBlur` in the per-frame hot loop (mobile GPU friendly)
 * - Offscreen-baked static backdrop + authentic white maimai DX cabinet chassis & raised buttons
 * - Precomputed slide chevron caches (zero per-frame polyline JSON or trig allocations)
 * - Official arcade PNG sprites (`public/skin/*.png`) scaled to exact `outline.png` proportions
 */
export class MaiRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private skin: MaiSkinLoader;
  private sensors: SensorMeta[] = [];
  private bgImage: HTMLImageElement | null = null;
  private bgaVideo: HTMLVideoElement | null = null;
  private slideCache = new Map<number, CachedSlidePath>();

  // Offscreen static backdrop + cabinet bezel layer (rebuilt only on resize or key-hint toggle)
  private staticCanvas: HTMLCanvasElement;
  private staticCtx: CanvasRenderingContext2D;
  private staticDirty = true;
  private lastKeyHints = false;

  // Reusable per-frame arrays (avoid GC churn)
  private ledFlashColor: Array<string | null> = Array(8).fill(null);
  private ledFlashAlpha: Float32Array = new Float32Array(8);
  private slidesBuf: RenderNote[] = [];
  private holdsBuf: RenderNote[] = [];
  private touchBuf: RenderNote[] = [];
  private tapsBuf: RenderNote[] = [];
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

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // IMPORTANT: Keep double-buffered compositor sync (`desynchronized: false`) so hardware
    // `<video>` BGA frames never tear/flash above notes on 90-120Hz mobile displays!
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not initialize Canvas2D context');
    this.ctx = ctx;

    this.staticCanvas = document.createElement('canvas');
    const sctx = this.staticCanvas.getContext('2d', { alpha: false });
    if (!sctx) throw new Error('Could not initialize offscreen Canvas2D context');
    this.staticCtx = sctx;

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
      this.slideCache.set(p.id, {
        main: buildChevrons(p.points, 0.145),
        wifiLeft: p.wifi_left.length >= 4 ? buildChevrons(p.wifi_left, 0.17) : [],
        wifiRight: p.wifi_right.length >= 4 ? buildChevrons(p.wifi_right, 0.17) : [],
      });
    }
  }

  public setBackgroundUrl(url: string | null): void {
    if (!url) {
      this.bgImage = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.bgImage = img;
    };
    img.onerror = () => {
      this.bgImage = null;
    };
    img.src = url;
  }

  public setBgaVideo(video: HTMLVideoElement | null): void {
    this.bgaVideo = video;
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const isTouch = navigator.maxTouchPoints > 0;
    // Cap DPR to 1.5 on mobile/tablet touchscreens (4x less GPU fillrate vs 3x while staying razor sharp!)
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
    // Fit the full 1.315R raised arcade button bezel cleanly edge-to-edge (~98% of min viewport axis)
    this.ringRadius = Math.min(w, h) / 2.68;
    this.staticDirty = true;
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

  /** Pre-renders the static daylight backdrop + raised white maimai DX cabinet chassis & 8 buttons. */
  private rebuildStaticLayer(showKeyHints: boolean): void {
    const ctx = this.staticCtx;
    const w = this.cssW;
    const h = this.cssH;
    const cx = this.centerX;
    const cy = this.centerY;
    const R = this.ringRadius;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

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

    // 2. Authentic maimai DX White Cabinet Outer Housing Ring (baked ONCE with soft shadow!)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R * BEZEL_HOUSING_OUTER, 0, Math.PI * 2);
    const housingGrad = ctx.createLinearGradient(
      cx - R * 1.3,
      cy - R * 1.3,
      cx + R * 1.3,
      cy + R * 1.3
    );
    housingGrad.addColorStop(0, '#eef2fa');
    housingGrad.addColorStop(0.5, '#dbe3f1');
    housingGrad.addColorStop(1, '#c5d0e4');
    ctx.shadowColor = 'rgba(22, 32, 60, 0.20)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = housingGrad;
    ctx.fill();
    ctx.restore();

    // Recessed dark bezel trench where the 8 physical buttons sit (real arcade cabinet detail!)
    ctx.beginPath();
    ctx.arc(cx, cy, R * (BTN_OUTER_R + 0.015), 0, Math.PI * 2);
    ctx.fillStyle = '#334155';
    ctx.fill();

    // Inner dark glass frame around screen
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.028, 0, Math.PI * 2);
    ctx.fillStyle = '#0b1020';
    ctx.fill();

    // 3. 8 Chunky Raised White Physical Arcade Buttons (maimai DX handcam proportions!)
    for (let i = 0; i < 8; i++) {
      const a0 = -Math.PI / 2 + i * (Math.PI / 4) + BTN_HALF_GAP;
      const a1 = -Math.PI / 2 + (i + 1) * (Math.PI / 4) - BTN_HALF_GAP;
      const midA = (a0 + a1) * 0.5;

      // Button base lip (3D plastic thickness)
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

      // Tactile raised outer rim + subtle inner highlight
      ctx.lineWidth = Math.max(1.5, R * 0.012);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.stroke();

      // Inner tactile ridge (subtle concave arcade keycap contour)
      traceCurvedButtonPath(
        ctx,
        cx,
        cy,
        R * (BTN_INNER_R + 0.028),
        R * (BTN_OUTER_R - 0.025),
        a0 + 0.012,
        a1 - 0.012
      );
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Clean button index (1..8) + optional keyboard hint
      const labelR = R * ((BTN_INNER_R + BTN_OUTER_R) * 0.5);
      const lx = cx + Math.cos(midA) * labelR;
      const ly = cy + Math.sin(midA) * labelR;
      ctx.fillStyle = '#475569';
      ctx.font = `800 ${Math.max(11, Math.round(R * 0.082))}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(showKeyHints ? `${i + 1} (${BUTTON_KEYS[i]})` : `${i + 1}`, lx, ly);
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

    if (this.staticDirty || this.lastKeyHints !== showKeyHints) {
      this.rebuildStaticLayer(showKeyHints);
    }

    const ctx = this.ctx;
    const cx = this.centerX;
    const cy = this.centerY;
    const R = this.ringRadius;
    const noteScale = Math.max(0.7, Math.min(1.45, settings.note_scale || 1.05));

    // 1. Blit pre-rendered static backdrop + cabinet bezel in ONE fast GPU copy!
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.staticCanvas, 0, 0);

    // Switch to logical CSS coordinate space
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 2. Dynamic LED button press & judgment flash overlays (ONLY on active/flashing buttons, zero shadowBlur!)
    this.drawDynamicButtonLeds(
      ctx,
      cx,
      cy,
      R,
      snap?.active_button_mask ?? 0,
      snap?.effects ?? [],
      showKeyHints
    );

    // 3. Circular screen clip ONLY for BGA video / jacket background & guide lines
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2);
    ctx.clip();

    const hasBgaFrame =
      settings.show_bga &&
      this.bgaVideo &&
      this.bgaVideo.readyState >= 2 &&
      this.bgaVideo.videoWidth > 0;

    if (hasBgaFrame && this.bgaVideo) {
      const side = R * 2.06;
      const aspect = this.bgaVideo.videoWidth / Math.max(1, this.bgaVideo.videoHeight);
      const dw = aspect >= 1 ? side * aspect : side;
      const dh = aspect >= 1 ? side : side / aspect;
      ctx.drawImage(this.bgaVideo, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.fillStyle = `rgba(6, 10, 18, ${settings.bg_dim})`;
      ctx.fillRect(cx - R * 1.04, cy - R * 1.04, R * 2.08, R * 2.08);
    } else if (this.bgImage) {
      const side = R * 2.08;
      const aspect = this.bgImage.width / Math.max(1, this.bgImage.height);
      const dw = aspect >= 1 ? side * aspect : side;
      const dh = aspect >= 1 ? side : side / aspect;
      ctx.drawImage(this.bgImage, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.fillStyle = `rgba(6, 10, 18, ${settings.bg_dim})`;
      ctx.fillRect(cx - R * 1.04, cy - R * 1.04, R * 2.08, R * 2.08);
    } else {
      ctx.fillStyle = '#0d101b';
      ctx.fillRect(cx - R * 1.04, cy - R * 1.04, R * 2.08, R * 2.08);
    }

    // Subtle concentric & radial playfield guide lines
    ctx.strokeStyle = 'rgba(148, 197, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const frac of [0.22, 0.56, 0.84]) {
      ctx.moveTo(cx + R * frac, cy);
      ctx.arc(cx, cy, R * frac, 0, Math.PI * 2);
    }
    for (let i = 0; i < 8; i++) {
      const a = BUTTON_ANGLES[i];
      ctx.moveTo(cx + Math.cos(a) * R * 0.22, cy + Math.sin(a) * R * 0.22);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    }
    ctx.stroke();

    // Optional 33-zone touch sensor overlay
    if (settings.show_sensors && this.sensors.length > 0) {
      this.drawSensorOverlay(
        ctx,
        cx,
        cy,
        R,
        snap?.active_sensor_mask_lo ?? 0,
        snap?.active_sensor_mask_hi ?? 0
      );
    }

    // Center live HUD (Achievement / Subtractive 101% / Combo / DX Score)
    if (snap) {
      this.drawCenterHud(ctx, cx, cy, R, snap, settings.center_display);
    }

    ctx.restore(); // end BGA screen clip so notes & outline.png render crisp and unclipped!

    // 4. Official Judgment Ring (`outline.png`) aligned to R
    this.drawJudgmentRing(ctx, cx, cy, R, snap?.active_button_mask ?? 0);

    // 5. Render notes in canonical arcade layer order (unclipped so full-size notes never get sliced at R!):
    //    Slides -> EACH Guide Arcs -> Holds -> Touch/TouchHolds -> Taps/Stars
    if (snap && snap.notes.length > 0) {
      this.slidesBuf.length = 0;
      this.holdsBuf.length = 0;
      this.touchBuf.length = 0;
      this.tapsBuf.length = 0;
      this.doubleStarKeys.clear();
      this.slideHeadCounts.clear();

      // Track multi-slide stars sharing the same `(time, button)` to show official double-star sprite!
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
        this.drawSlide(ctx, cx, cy, R, noteScale, this.slidesBuf[i]);
      }

      this.drawEachGuideArcs(ctx, cx, cy, R, this.tapsBuf, this.holdsBuf);

      for (let i = 0; i < this.holdsBuf.length; i++) {
        this.drawHold(ctx, cx, cy, R, noteScale, this.holdsBuf[i]);
      }
      for (let i = 0; i < this.touchBuf.length; i++) {
        this.drawTouchNote(ctx, cx, cy, R, noteScale, this.touchBuf[i]);
      }
      for (let i = 0; i < this.tapsBuf.length; i++) {
        this.drawTap(ctx, cx, cy, R, noteScale, this.tapsBuf[i]);
      }
    }

    // 6. Judgment Popups, Hit Bursts & Fireworks (drawn over ring so popups never clip)
    if (snap && snap.effects.length > 0) {
      for (let i = 0; i < snap.effects.length; i++) {
        this.drawEffect(ctx, cx, cy, R, noteScale, snap.effects[i], settings.show_fast_late);
      }
    }

    // 7. Live Touch Finger Points (visual feedback for multi-touch practice)
    if (settings.show_touch_points && touches.length > 0) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.88)';
      ctx.lineWidth = 2;
      for (let i = 0; i < touches.length; i++) {
        const pt = touches[i];
        const px = cx + pt.x * R;
        const py = cy + pt.y * R;
        ctx.beginPath();
        ctx.arc(px, py, R * 0.095, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 8. Optional Compact FPS Pill (top-right corner of play canvas)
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

      // Translucent full-pad LED illumination (zero shadowBlur!)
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

      // Re-draw crisp white button number on illuminated pad
      const labelR = R * ((BTN_INNER_R + BTN_OUTER_R) * 0.5);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.max(11, Math.round(R * 0.082))}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        showKeyHints ? `${i + 1} (${BUTTON_KEYS[i]})` : `${i + 1}`,
        cx + Math.cos(midA) * labelR,
        cy + Math.sin(midA) * labelR
      );
    }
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

    // Highlight active target sensor beads on the ring when pressed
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

  private drawEachGuideArcs(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    taps: RenderNote[],
    holds: RenderNote[]
  ): void {
    // Collect visible EACH ring notes by rounded timestamp (2ms bucket)
    const buckets = new Map<number, RenderNote[]>();
    const addNote = (n: RenderNote) => {
      if (!n.is_each || n.progress < 0 || n.progress > 1.05) return;
      const key = Math.round(n.time * 400);
      let arr = buckets.get(key);
      if (!arr) {
        arr = [];
        buckets.set(key, arr);
      }
      arr.push(n);
    };
    for (let i = 0; i < taps.length; i++) addNote(taps[i]);
    for (let i = 0; i < holds.length; i++) addNote(holds[i]);

    if (buckets.size === 0) return;

    ctx.lineWidth = Math.max(2.2, R * 0.016);
    for (const g of buckets.values()) {
      if (g.length < 2) continue;
      const progress = g[0].progress;
      const arcR = (0.2 + Math.max(0, Math.min(1, progress)) * 0.8) * R;
      const alpha = Math.min(0.88, Math.max(0, progress * 1.5));
      ctx.strokeStyle = `rgba(253, 224, 71, ${alpha.toFixed(2)})`;

      const buttons = [...new Set(g.map((n) => n.button % 8))].sort((a, b) => a - b);
      for (let i = 0; i < buttons.length - 1; i++) {
        const a0 = BUTTON_ANGLES[buttons[i]];
        const a1 = BUTTON_ANGLES[buttons[i + 1]];
        const ccw = a1 - a0 > Math.PI;
        ctx.beginPath();
        ctx.arc(cx, cy, arcR, a0, a1, ccw);
        ctx.stroke();
      }
    }
  }

  private drawSensorOverlay(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    lo: number,
    hi: number
  ): void {
    ctx.font = `600 ${Math.max(9, Math.round(R * 0.042))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < this.sensors.length; i++) {
      const s = this.sensors[i];
      const active =
        s.index < 32 ? ((lo >>> s.index) & 1) !== 0 : ((hi >>> (s.index - 32)) & 1) !== 0;
      const sx = cx + s.x * R;
      const sy = cy + s.y * R;
      const rad = s.index === 16 ? R * 0.14 : R * 0.075;

      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fillStyle = active ? 'rgba(56, 189, 248, 0.28)' : 'rgba(148, 163, 184, 0.05)';
      ctx.fill();
      ctx.lineWidth = active ? 1.8 : 1;
      ctx.strokeStyle = active ? 'rgba(56, 189, 248, 0.78)' : 'rgba(148, 163, 184, 0.14)';
      ctx.stroke();

      ctx.fillStyle = active ? '#e0f2fe' : 'rgba(148, 163, 184, 0.35)';
      ctx.fillText(s.name, sx, sy);
    }
  }

  private drawCenterHud(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    snap: FrameSnapshot,
    mode: CenterDisplayMode
  ): void {
    const sc = snap.score;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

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

    const topFont = Math.max(9, Math.min(14, Math.round(R * 0.056)));
    const mainFont = Math.max(15, Math.min(34, Math.round(R * 0.125)));
    const subFont = Math.max(10, Math.min(18, Math.round(R * 0.068)));
    const lineGap = Math.max(R * 0.155, mainFont * 0.94);

    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    ctx.font = `700 ${topFont}px system-ui, sans-serif`;
    ctx.fillText(topLabel, cx, cy - lineGap);

    ctx.fillStyle = mainColor;
    ctx.font = `800 ${mainFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(mainText, cx, cy);

    ctx.fillStyle = 'rgba(226, 232, 240, 0.82)';
    ctx.font = `700 ${subFont}px system-ui, sans-serif`;
    ctx.fillText(subText, cx, cy + lineGap);
  }

  private drawTap(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    note: RenderNote
  ): void {
    const px = cx + note.x * R;
    const py = cy + note.y * R;
    // Authentic maimai DX spawn growth: scales up smoothly from 0.35 -> 1.0 by progress 0.45, then holds full arcade size!
    const spawnScale = Math.max(0.32, Math.min(1.0, 0.32 + Math.max(0, note.progress) * 1.45));
    const alpha = Math.max(0, Math.min(1, (note.progress + 0.15) * 4.2));

    if (note.is_star) {
      const size = R * 0.285 * noteScale * spawnScale;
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
      ctx.globalAlpha = alpha;
      ctx.translate(px, py);
      ctx.rotate(note.star_angle);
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
      ctx.restore();
      return;
    }

    // Standard / EACH / Break Tap using official 122x122 PNG sprites!
    const size = R * 0.258 * noteScale * spawnScale;
    const tapKey: SkinKey = note.is_break
      ? 'tap_break'
      : note.is_each
      ? 'tap_each'
      : 'tap';
    const img = this.skin.get(tapKey);
    const exImg = note.is_ex ? this.skin.get('tap_ex') : null;

    ctx.globalAlpha = alpha;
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
    ctx.globalAlpha = 1;
  }

  private drawHold(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    note: RenderNote
  ): void {
    const a = BUTTON_ANGLES[note.button % 8];
    const headR = (0.2 + Math.max(0, note.progress) * 0.8) * R;
    const tailR = (0.2 + Math.max(0, note.tail_progress) * 0.8) * R;
    const spawnScale = Math.max(0.38, Math.min(1.0, 0.38 + Math.max(0, note.progress) * 1.35));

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
    // `hold.png` is vertical (top-to-bottom); rotating by `a + PI/2` aligns its axis along the button ray!
    ctx.rotate(a + Math.PI / 2);

    const yTop = -midR - len * 0.5;
    if (img) {
      if (exImg) {
        this.drawHold3Slice(ctx, exImg, -w * 0.54, yTop - w * 0.04, w * 1.08, len + w * 0.08);
      }
      this.drawHold3Slice(ctx, img, -w * 0.5, yTop, w, len);
    } else {
      // Crisp vector fallback
      ctx.fillStyle = isDropped ? 'rgba(148,163,184,0.4)' : 'rgba(255,92,168,0.45)';
      ctx.strokeStyle = isDropped ? '#94a3b8' : note.is_each ? '#facc15' : '#ff5ca8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-w * 0.45, yTop, w * 0.9, len, w * 0.35);
      ctx.fill();
      ctx.stroke();
    }

    // Active glowing spark ring at head while holding
    if (note.is_holding) {
      ctx.beginPath();
      ctx.arc(0, -headR, w * 0.52, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.9)';
      ctx.lineWidth = 3;
      ctx.stroke();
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

    // Top cap
    ctx.drawImage(img, 0, 0, HOLD_SRC_W, HOLD_CAP_SRC, dx, dy, dw, capH);
    // Stretchable center shaft
    if (midH > 0.5) {
      ctx.drawImage(img, 0, HOLD_CAP_SRC, HOLD_SRC_W, HOLD_MID_SRC, dx, dy + capH, dw, midH);
    }
    // Bottom cap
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
    note: RenderNote
  ): void {
    const cached = this.slideCache.get(note.id);
    if (!cached) return;

    const slideKey: SkinKey = note.is_break
      ? 'slide_break'
      : note.is_each
      ? 'slide_each'
      : 'slide';
    const chevImg = this.skin.get(slideKey);

    const chevH = R * 0.195 * noteScale;
    const chevW = chevH * (70 / 94);
    const baseAlpha = Math.max(0.18, note.slide_alpha);

    // Draw WiFi side lanes + main slide track chevrons
    if (cached.wifiLeft.length > 0) {
      this.drawChevronList(
        ctx,
        cx,
        cy,
        R,
        cached.wifiLeft,
        note.slide_cleared_u,
        chevImg,
        chevW * 0.78,
        chevH * 0.78,
        baseAlpha * 0.85,
        note.is_break ? '#ff6b1a' : note.is_each ? '#fde047' : '#38bdf8'
      );
      this.drawChevronList(
        ctx,
        cx,
        cy,
        R,
        cached.wifiRight,
        note.slide_cleared_u,
        chevImg,
        chevW * 0.78,
        chevH * 0.78,
        baseAlpha * 0.85,
        note.is_break ? '#ff6b1a' : note.is_each ? '#fde047' : '#38bdf8'
      );
    }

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
      note.is_break ? '#ff6b1a' : note.is_each ? '#fde047' : '#38bdf8'
    );

    // Sweeping guide star once star tap arrives (slide_star_u >= 0)
    if (note.slide_star_u >= 0) {
      const sx = cx + note.x * R;
      const sy = cy + note.y * R;
      const starSize = R * 0.285 * noteScale * (note.slide_star_u > 0 ? 1.05 : 0.92);
      const starKey: SkinKey = note.is_break
        ? 'star_break'
        : note.is_each
        ? 'star_each'
        : 'star';
      const starImg = this.skin.get(starKey);

      ctx.save();
      ctx.globalAlpha = Math.min(1, baseAlpha + 0.15);
      ctx.translate(sx, sy);
      ctx.rotate(note.star_angle + note.slide_star_u * 8);
      if (starImg) {
        ctx.drawImage(starImg, -starSize * 0.5, -starSize * 0.5, starSize, starSize);
      } else {
        this.drawFallbackStar(
          ctx,
          starSize * 0.5,
          note.is_break ? '#ff6b1a' : note.is_each ? '#fde047' : '#38bdf8'
        );
      }
      ctx.restore();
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
    fallbackColor: string
  ): void {
    ctx.globalAlpha = alpha;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.u < clearedU) continue;
      const px = cx + c.x * R;
      const py = cy + c.y * R;
      ctx.save();
      ctx.translate(px, py);
      if (img) {
        // `slide.png` chevron points LEFT (-X), so rotate by `angle + PI` to point forward!
        ctx.rotate(c.angle + Math.PI);
        ctx.drawImage(img, -w * 0.5, -h * 0.5, w, h);
      } else {
        ctx.rotate(c.angle);
        ctx.strokeStyle = fallbackColor;
        ctx.lineWidth = Math.max(2.5, R * 0.022);
        ctx.beginPath();
        ctx.moveTo(-w * 0.45, -h * 0.4);
        ctx.lineTo(w * 0.35, 0);
        ctx.lineTo(-w * 0.45, h * 0.4);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private drawTouchNote(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    noteScale: number,
    note: RenderNote
  ): void {
    const px = cx + note.x * R;
    const py = cy + note.y * R;
    const p = Math.max(0, Math.min(1, note.progress));
    const isHold = note.kind === 'TouchHold';
    const isDropped = isHold && note.hold_ratio > 0.015 && !note.is_holding;

    const borderSize = R * 0.40 * noteScale;
    const petalW = R * 0.175 * noteScale;
    const petalH = petalW * (82 / 112);
    const spread = (1.0 - p) * R * 0.165 * noteScale + petalH * 0.58;

    ctx.save();
    ctx.translate(px, py);

    // 1. Outer arcade border frame
    const borderImg = isHold
      ? this.skin.get(isDropped ? 'touchhold_off' : 'touchhold_border')
      : this.skin.get(note.is_each ? 'touch_border_each' : 'touch_border');
    if (borderImg) {
      ctx.globalAlpha = isDropped ? 0.55 : 0.42 + p * 0.55;
      ctx.drawImage(
        borderImg,
        -borderSize * 0.5,
        -borderSize * 0.5,
        borderSize,
        borderSize
      );
    }

    // 2. 4 converging official Touch petals (`touch.png` / `touchhold_0..3.png` point UP)
    ctx.globalAlpha = isDropped ? 0.45 : Math.min(1, p * 2.4);
    const singlePetalImg = isHold
      ? null
      : this.skin.get(note.is_each ? 'touch_each' : 'touch');

    for (let k = 0; k < 4; k++) {
      const petalImg = isHold
        ? this.skin.get(`touchhold_${k}` as SkinKey)
        : singlePetalImg;
      ctx.save();
      // Place petal on all 4 sides pointing inward toward center (0,0):
      // For TouchHold, match exact quadrant colors of touchhold_border.png (TR=Red, BR=Yellow, BL=Green, TL=Blue)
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

    // 3. Center target point
    ctx.globalAlpha = 1;
    const ptImg = this.skin.get(note.is_each ? 'touch_point_each' : 'touch_point');
    const ptSize = R * 0.068 * noteScale;
    if (ptImg) {
      ctx.drawImage(ptImg, -ptSize * 0.5, -ptSize * 0.5, ptSize, ptSize);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, ptSize * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    // 4. TouchHold radial progress gauge
    if (isHold && (note.hold_ratio > 0 || note.is_holding)) {
      ctx.beginPath();
      ctx.arc(
        0,
        0,
        borderSize * 0.54,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * Math.max(0.05, note.hold_ratio)
      );
      ctx.strokeStyle = note.is_holding ? '#4ade80' : '#f97316';
      ctx.lineWidth = Math.max(4, R * 0.028);
      ctx.stroke();
    }

    // 5. Fireworks dashed halo
    if (note.has_fireworks) {
      ctx.beginPath();
      ctx.arc(0, 0, borderSize * 0.58, 0, Math.PI * 2);
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  private drawFallbackStar(ctx: CanvasRenderingContext2D, radius: number, fill: string): void {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? radius : radius * 0.46;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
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
    const t = Math.min(1, eff.age / 0.52);
    const alpha = 1 - t * t;
    const popScale = t < 0.14 ? 0.72 + (t / 0.14) * 0.36 : 1.08 - (t - 0.14) * 0.12;
    const px = cx + eff.x * R;
    const py = cy + eff.y * R;

    let burstColor = '#fde047';
    let judgeKey: SkinKey = eff.is_break ? 'judge_cp_break' : 'judge_cp';
    if (eff.judgment === 'PerfectHigh' || eff.judgment === 'PerfectLow') {
      burstColor = '#fb923c';
      judgeKey = eff.is_break ? 'judge_p_break' : 'judge_p';
    } else if (
      eff.judgment === 'GreatHigh' ||
      eff.judgment === 'GreatMid' ||
      eff.judgment === 'GreatLow'
    ) {
      burstColor = '#f472b6';
      judgeKey = 'judge_great';
    } else if (eff.judgment === 'Good') {
      burstColor = '#4ade80';
      judgeKey = 'judge_good';
    } else if (eff.judgment === 'Miss') {
      burstColor = '#94a3b8';
      judgeKey = 'judge_miss';
    }

    ctx.globalAlpha = alpha;

    // Radial hit burst ring (except Miss)
    if (eff.judgment !== 'Miss') {
      const burstR = R * (0.09 + t * (eff.is_break ? 0.3 : 0.21)) * noteScale;
      ctx.beginPath();
      ctx.arc(px, py, burstR, 0, Math.PI * 2);
      ctx.strokeStyle = burstColor;
      ctx.lineWidth = Math.max(2, (1 - t) * (eff.is_break ? 8 : 5));
      ctx.stroke();
    }

    // Fireworks particle burst
    if (eff.has_fireworks) {
      const fwR = R * (0.12 + t * 0.44);
      const pr = Math.max(2, R * 0.02 * (1 - t));
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + t * 0.4;
        ctx.fillStyle = k % 2 === 0 ? '#f472b6' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * fwR, py + Math.sin(a) * fwR, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Pull judgment text slightly inward from outer ring so it stays crisp and centered
    const pull = Math.hypot(eff.x, eff.y) > 0.7 ? 0.78 : 1.0;
    const tx = cx + eff.x * R * pull;
    const ty = cy + eff.y * R * pull - t * R * 0.04;

    // Official Judgment PNG sprite (`223x82`) or fallback text
    const jImg = this.skin.get(judgeKey);
    const jW = R * (eff.is_break ? 0.40 : 0.35) * noteScale * popScale;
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

    // Official Break Score PNG (`2600`..`1000`)
    if (eff.is_break && eff.break_score > 0) {
      const bImg = this.skin.getBreakScore(eff.break_score);
      if (bImg) {
        const bw = R * 0.34 * noteScale * popScale;
        const bh = bw * (bImg.naturalHeight / Math.max(1, bImg.naturalWidth));
        ctx.drawImage(bImg, tx - bw * 0.5, ty + jH * 0.45, bw, bh);
      }
    }

    // Official FAST / LATE PNG sprite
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

    ctx.globalAlpha = 1;
  }
}
