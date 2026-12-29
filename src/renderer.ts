import type {
  CenterDisplayMode,
  FrameSnapshot,
  JudgeEffect,
  PlayerSettings,
  RenderNote,
  SensorMeta,
} from './types';

export interface TouchVisualPoint {
  id: number;
  x: number;
  y: number;
}

const BUTTON_ANGLES = Array.from(
  { length: 8 },
  (_, i) => -Math.PI / 2 + (i + 0.5) * (Math.PI / 4)
);

const BUTTON_KEYS = ['E', 'D', 'C', 'X', 'Z', 'A', 'Q', 'W'];

/**
 * High-DPI 60/120fps Canvas2D renderer matching the iconic maimai DX circular screen:
 * - Outer cabinet bezel + 8 glowing physical button arcs (interactive on touch screens!)
 * - Optional 33-zone ITO capacitive sensor overlay for touch practice
 * - Crisp vector rendering for Tap, EACH (gold), Break (orange-red shimmer), EX (halo),
 *   Hold bars, Slide tracks (chevrons + sweeping star + WiFi 3-lane fan), Touch petals,
 *   Touch Hold pie gauges, Fireworks bursts, and FAST/LATE judgment feedback!
 */
export class MaiRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sensors: SensorMeta[] = [];
  private bgImage: HTMLImageElement | null = null;
  private bgaVideo: HTMLVideoElement | null = null;

  public centerX = 0;
  public centerY = 0;
  public ringRadius = 200;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not initialize Canvas2D context');
    this.ctx = ctx;
    this.resize();
  }

  public setSensors(sensors: SensorMeta[]): void {
    this.sensors = sensors;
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
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(100, Math.floor(rect.height));
    if (this.canvas.width !== Math.floor(w * this.dpr) || this.canvas.height !== Math.floor(h * this.dpr)) {
      this.canvas.width = Math.floor(w * this.dpr);
      this.canvas.height = Math.floor(h * this.dpr);
    }
    this.centerX = w / 2;
    this.centerY = h / 2;
    // Leave clean room for the 1.24R white bezel; fill full width cleanly on portrait phones!
    this.ringRadius = Math.min(w, h) * (w < h ? 0.398 : 0.39);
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

  public render(
    snap: FrameSnapshot | null,
    settings: PlayerSettings,
    touches: TouchVisualPoint[],
    showKeyHints: boolean
  ): void {
    const ctx = this.ctx;
    const w = this.canvas.width / this.dpr;
    const h = this.canvas.height / this.dpr;
    const cx = this.centerX;
    const cy = this.centerY;
    const R = this.ringRadius;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Bright Daylight Backdrop (MiaM1ku Light + Real White maimai DX Cabinet)
    ctx.fillStyle = '#f4f6fb';
    ctx.fillRect(0, 0, w, h);

    const aura1 = ctx.createRadialGradient(w * 0.2, h * 0.16, 0, w * 0.2, h * 0.16, Math.max(w, h) * 0.58);
    aura1.addColorStop(0, 'rgba(56, 189, 248, 0.18)');
    aura1.addColorStop(1, 'rgba(244, 246, 251, 0)');
    ctx.fillStyle = aura1;
    ctx.fillRect(0, 0, w, h);

    const aura2 = ctx.createRadialGradient(w * 0.84, h * 0.82, 0, w * 0.84, h * 0.82, Math.max(w, h) * 0.55);
    aura2.addColorStop(0, 'rgba(244, 114, 182, 0.14)');
    aura2.addColorStop(1, 'rgba(244, 246, 251, 0)');
    ctx.fillStyle = aura2;
    ctx.fillRect(0, 0, w, h);

    // 2. Outer cabinet bezel & 8 physical button arcs (with arcade LED hit flash!)
    this.drawCabinetBezel(
      ctx,
      cx,
      cy,
      R,
      snap?.active_button_mask ?? 0,
      snap?.effects ?? [],
      showKeyHints
    );

    // 3. Circular screen clip + BGA video / jacket background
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
      const side = R * 2.08;
      const aspect = this.bgaVideo.videoWidth / Math.max(1, this.bgaVideo.videoHeight);
      const dw = aspect >= 1 ? side * aspect : side;
      const dh = aspect >= 1 ? side : side / aspect;
      ctx.drawImage(this.bgaVideo, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.fillStyle = `rgba(6, 10, 18, ${settings.bg_dim})`;
      ctx.fillRect(cx - R * 1.05, cy - R * 1.05, R * 2.1, R * 2.1);
    } else if (this.bgImage) {
      const side = R * 2.1;
      const aspect = this.bgImage.width / Math.max(1, this.bgImage.height);
      const dw = aspect >= 1 ? side * aspect : side;
      const dh = aspect >= 1 ? side : side / aspect;
      ctx.drawImage(this.bgImage, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.fillStyle = `rgba(6, 10, 18, ${settings.bg_dim})`;
      ctx.fillRect(cx - R * 1.05, cy - R * 1.05, R * 2.1, R * 2.1);
    } else {
      const screenGrad = ctx.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 1.05);
      screenGrad.addColorStop(0, '#161626');
      screenGrad.addColorStop(0.65, '#0e0e18');
      screenGrad.addColorStop(1, '#08080c');
      ctx.fillStyle = screenGrad;
      ctx.fillRect(cx - R * 1.05, cy - R * 1.05, R * 2.1, R * 2.1);
    }

    // Subtle concentric rings & radial guidelines
    ctx.strokeStyle = 'rgba(130, 180, 255, 0.08)';
    ctx.lineWidth = 1;
    for (const frac of [0.22, 0.45, 0.68, 0.85]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 8; i++) {
      const a = BUTTON_ANGLES[i];
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * R * 0.22, cy + Math.sin(a) * R * 0.22);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
    }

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

    // 4. Render notes in canonical layer order:
    //    Slides -> Holds -> Touch/TouchHolds -> Taps/Stars
    if (snap) {
      const slides: RenderNote[] = [];
      const holds: RenderNote[] = [];
      const touchesNotes: RenderNote[] = [];
      const taps: RenderNote[] = [];

      for (const n of snap.notes) {
        if (n.kind === 'Slide') slides.push(n);
        else if (n.kind === 'Hold') holds.push(n);
        else if (n.kind === 'Touch' || n.kind === 'TouchHold') touchesNotes.push(n);
        else taps.push(n);
      }

      for (const s of slides) this.drawSlide(ctx, cx, cy, R, s);
      // Draw official maimai DX golden EACH connecting arcs between simultaneous ring notes!
      this.drawEachGuideArcs(ctx, cx, cy, R, [...taps, ...holds]);
      for (const hNote of holds) this.drawHold(ctx, cx, cy, R, hNote);
      for (const tNote of touchesNotes) this.drawTouchNote(ctx, cx, cy, R, tNote);
      for (const tap of taps) this.drawTap(ctx, cx, cy, R, tap);
    }

    ctx.restore(); // end screen clip

    // 5. Judgment Ring & 8 Sensor Beads
    this.drawJudgmentRing(ctx, cx, cy, R, snap?.active_button_mask ?? 0);

    // 6. Judgment Popups, Hit Bursts & Fireworks
    if (snap) {
      for (const eff of snap.effects) {
        this.drawEffect(ctx, cx, cy, R, eff, settings.show_fast_late);
      }
    }

    // 7. Live Touch Finger Points (visual feedback for multi-touch practice)
    if (settings.show_touch_points && touches.length > 0) {
      for (const pt of touches) {
        const px = cx + pt.x * R;
        const py = cy + pt.y * R;
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, R * 0.085, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private drawCabinetBezel(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    activeButtonMask: number,
    effects: JudgeEffect[],
    showKeyHints: boolean
  ): void {
    // Compute per-button arcade LED judgment flash from recent effects
    const ledFlash: Array<{ color: string; alpha: number } | null> = Array(8).fill(null);
    for (const eff of effects) {
      if (eff.button === null || eff.button < 0 || eff.button >= 8 || eff.age > 0.28) continue;
      if (eff.judgment === 'Miss') continue;
      const alpha = Math.max(0, 1 - eff.age / 0.28);
      const color =
        eff.judgment === 'CriticalPerfect'
          ? '#fde047'
          : eff.judgment === 'PerfectHigh' || eff.judgment === 'PerfectLow'
          ? '#fb923c'
          : eff.judgment === 'Good'
          ? '#4ade80'
          : '#f472b6';
      const prev = ledFlash[eff.button];
      if (!prev || alpha > prev.alpha) {
        ledFlash[eff.button] = { color, alpha };
      }
    }

    // Outer Glossy Pearl-White Arcade Chassis Ring (just like the real white maimai DX cabinet!)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.24, 0, Math.PI * 2);
    const bezelGrad = ctx.createLinearGradient(cx - R * 1.2, cy - R * 1.2, cx + R * 1.2, cy + R * 1.2);
    bezelGrad.addColorStop(0, '#ffffff');
    bezelGrad.addColorStop(0.55, '#eef2f9');
    bezelGrad.addColorStop(1, '#dce4f2');
    ctx.shadowColor = 'rgba(30, 41, 75, 0.16)';
    ctx.shadowBlur = 28;
    ctx.fillStyle = bezelGrad;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.stroke();

    // 8 Physical Arcade Button Arcs around the white bezel
    const innerR = R * 1.045;
    const outerR = R * 1.21;
    const gap = 0.048;

    for (let i = 0; i < 8; i++) {
      const a0 = -Math.PI / 2 + i * (Math.PI / 4) + gap;
      const a1 = -Math.PI / 2 + (i + 1) * (Math.PI / 4) - gap;
      const active = (activeButtonMask & (1 << i)) !== 0;
      const flash = ledFlash[i];

      ctx.beginPath();
      ctx.arc(cx, cy, outerR, a0, a1);
      ctx.arc(cx, cy, innerR, a1, a0, true);
      ctx.closePath();

      if (flash) {
        ctx.fillStyle = flash.color;
        ctx.globalAlpha = 0.45 + flash.alpha * 0.55;
        ctx.shadowColor = flash.color;
        ctx.shadowBlur = 18;
      } else if (active) {
        ctx.fillStyle = '#38bdf8';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 14;
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.shadowBlur = 0;
      }
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = active || flash ? '#ffffff' : 'rgba(22, 22, 42, 0.12)';
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Button number (1..8) + optional keyboard hint
      const midA = (a0 + a1) / 2;
      const labelR = (innerR + outerR) / 2;
      const lx = cx + Math.cos(midA) * labelR;
      const ly = cy + Math.sin(midA) * labelR;
      ctx.fillStyle = active || flash ? '#ffffff' : '#475569';
      ctx.font = `700 ${Math.max(11, R * 0.065)}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = showKeyHints ? `${i + 1} (${BUTTON_KEYS[i]})` : `${i + 1}`;
      ctx.fillText(label, lx, ly);
    }
    ctx.restore();
  }

  private drawEachGuideArcs(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    ringNotes: RenderNote[]
  ): void {
    // Group EACH ring notes that share the same timestamp (within 2ms)
    const groups: RenderNote[][] = [];
    for (const n of ringNotes) {
      if (!n.is_each || n.progress < 0 || n.progress > 1.05) continue;
      const g = groups.find((arr) => Math.abs(arr[0].time - n.time) < 0.0025);
      if (g) g.push(n);
      else groups.push([n]);
    }

    ctx.save();
    for (const g of groups) {
      if (g.length < 2) continue;
      // Sort buttons around circle and draw shortest connecting golden arc
      const progress = g[0].progress;
      const arcR = (0.20 + Math.max(0, Math.min(1, progress)) * 0.80) * R;
      const alpha = Math.min(0.82, Math.max(0, progress * 1.4));
      const buttons = [...new Set(g.map((n) => n.button % 8))].sort((a, b) => a - b);
      if (buttons.length < 2) continue;

      // Pick shortest arc between first pair (or full ring span for 2+ notes)
      for (let i = 0; i < buttons.length - 1; i++) {
        const a0 = BUTTON_ANGLES[buttons[i]];
        const a1 = BUTTON_ANGLES[buttons[i + 1]];
        const diff = a1 - a0;
        const ccw = diff > Math.PI;
        ctx.beginPath();
        ctx.arc(cx, cy, arcR, a0, a1, ccw);
        ctx.strokeStyle = `rgba(250, 204, 21, ${alpha})`;
        ctx.lineWidth = Math.max(2, R * 0.014);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawJudgmentRing(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    activeButtonMask: number
  ): void {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(3, R * 0.022);
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.85)';
    ctx.shadowColor = 'rgba(125, 211, 252, 0.5)';
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 8 target marker dots on the judgment ring
    for (let i = 0; i < 8; i++) {
      const a = BUTTON_ANGLES[i];
      const bx = cx + Math.cos(a) * R;
      const by = cy + Math.sin(a) * R;
      const active = (activeButtonMask & (1 << i)) !== 0;
      ctx.beginPath();
      ctx.arc(bx, by, R * (active ? 0.044 : 0.032), 0, Math.PI * 2);
      ctx.fillStyle = active ? '#38bdf8' : '#f8fafc';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = active ? '#ffffff' : '#334155';
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSensorOverlay(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    lo: number,
    hi: number
  ): void {
    ctx.save();
    ctx.font = `600 ${Math.max(9, R * 0.042)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const s of this.sensors) {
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
    ctx.restore();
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
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let topLabel = 'ACHIEVEMENT';
    let mainText = `${sc.achievement.toFixed(4)}%`;
    let mainColor = '#f8fafc';
    let subText = sc.combo > 0 ? `${sc.combo} COMBO` : `${sc.rank}`;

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

    const topFont = Math.max(9, Math.min(14, R * 0.055));
    const mainFont = Math.max(14, Math.min(34, R * 0.125));
    const subFont = Math.max(10, Math.min(18, R * 0.068));
    const lineGap = Math.max(R * 0.155, mainFont * 0.92);

    ctx.fillStyle = 'rgba(203, 213, 225, 0.78)';
    ctx.font = `700 ${topFont}px system-ui, sans-serif`;
    ctx.fillText(topLabel, cx, cy - lineGap);

    ctx.fillStyle = mainColor;
    ctx.font = `800 ${mainFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(mainText, cx, cy);

    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.font = `700 ${subFont}px system-ui, sans-serif`;
    ctx.fillText(subText, cx, cy + lineGap);
    ctx.restore();
  }

  private drawTap(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    note: RenderNote
  ): void {
    const px = cx + note.x * R;
    const py = cy + note.y * R;
    const scale = Math.max(0.25, Math.min(1.05, 0.35 + note.progress * 0.65));
    const nr = R * 0.095 * scale;
    const alpha = Math.max(0, Math.min(1, (note.progress + 0.15) * 4));

    ctx.save();
    ctx.globalAlpha = alpha;

    // Determine authentic maimai DX color palette
    let primary = '#ff5ca8'; // Standard Tap Pink
    let stroke = '#ffd6eb';
    if (note.is_break) {
      primary = '#ff5500'; // Break Orange-Red
      stroke = '#fef08a';
    } else if (note.is_each) {
      primary = '#facc15'; // EACH Gold
      stroke = '#fef9c3';
    } else if (note.is_star) {
      primary = '#38bdf8'; // Single Star Cyan-Blue
      stroke = '#e0f2fe';
    }

    // EX glowing outer aura
    if (note.is_ex) {
      ctx.beginPath();
      ctx.arc(px, py, nr * 1.38, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = Math.max(2, R * 0.015);
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    if (note.is_star) {
      this.drawStarShape(ctx, px, py, nr * 1.15, note.star_angle, primary, stroke);
    } else {
      // Classic maimai DX donut ring + inner white core dot
      ctx.beginPath();
      ctx.arc(px, py, nr, 0, Math.PI * 2);
      ctx.fillStyle = primary;
      ctx.shadowColor = primary;
      ctx.shadowBlur = note.is_break ? 14 : 6;
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.lineWidth = Math.max(2, nr * 0.22);
      ctx.strokeStyle = stroke;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px, py, nr * 0.56, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px, py, nr * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    ctx.restore();
  }

  private drawHold(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    note: RenderNote
  ): void {
    const a = BUTTON_ANGLES[note.button % 8];
    const headR = (0.20 + Math.max(0, note.progress) * 0.80) * R;
    const tailR = (0.20 + Math.max(0, note.tail_progress) * 0.80) * R;
    const width = R * 0.075;

    const isDropped = note.hold_ratio > 0.01 && !note.is_holding;
    const primary = isDropped
      ? '#94a3b8'
      : note.is_break
      ? '#ff5500'
      : note.is_each
      ? '#facc15'
      : '#ff5ca8';
    const fill = note.is_holding
      ? 'rgba(255, 255, 255, 0.88)'
      : isDropped
      ? 'rgba(100, 116, 139, 0.22)'
      : note.is_break
      ? 'rgba(255, 90, 20, 0.42)'
      : note.is_each
      ? 'rgba(250, 204, 21, 0.38)'
      : 'rgba(255, 92, 168, 0.36)';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);

    const x0 = Math.min(tailR, headR);
    const x1 = Math.max(tailR, headR);
    const tip = width * 0.55;

    // Hexagonal maimai Hold bar
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.lineTo(x0 + tip, -width);
    ctx.lineTo(Math.max(x0 + tip, x1 - tip), -width);
    ctx.lineTo(x1, 0);
    ctx.lineTo(Math.max(x0 + tip, x1 - tip), width);
    ctx.lineTo(x0 + tip, width);
    ctx.closePath();

    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = note.is_ex ? 4 : 3;
    ctx.strokeStyle = note.is_ex ? '#ffffff' : primary;
    ctx.shadowColor = primary;
    ctx.shadowBlur = note.is_holding ? 18 : 8;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Head dot (+ active glowing ring spark while holding)
    ctx.beginPath();
    ctx.arc(x1, 0, width * (note.is_holding ? 0.62 : 0.42), 0, Math.PI * 2);
    ctx.fillStyle = note.is_holding ? '#fef08a' : '#ffffff';
    ctx.fill();
    if (note.is_holding) {
      ctx.beginPath();
      ctx.arc(x1, 0, width * 1.15, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawSlide(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    note: RenderNote
  ): void {
    const pts = note.slide_points;
    if (pts.length < 4) return;

    ctx.save();
    ctx.globalAlpha = Math.max(0.15, note.slide_alpha);

    const color = note.is_break
      ? '#ff6b1a'
      : note.is_each
      ? '#fde047'
      : '#38bdf8';

    // Draw WiFi side lanes if present
    if (note.wifi_left.length >= 4 && note.wifi_right.length >= 4) {
      this.drawSlideRibbon(ctx, cx, cy, R, note.wifi_left, note.slide_cleared_u, color, true);
      this.drawSlideRibbon(ctx, cx, cy, R, note.wifi_right, note.slide_cleared_u, color, true);
    }

    // Draw main slide track chevrons
    this.drawSlideRibbon(ctx, cx, cy, R, pts, note.slide_cleared_u, color, false);

    // Draw sweeping guide star once star tap arrives (slide_star_u >= 0)
    if (note.slide_star_u >= 0) {
      const sx = cx + note.x * R;
      const sy = cy + note.y * R;
      const size = R * 0.115 * (note.slide_star_u > 0 ? 1.05 : 0.92);
      const stroke = note.is_break ? '#fef08a' : '#ffffff';
      this.drawStarShape(ctx, sx, sy, size, note.star_angle + note.slide_star_u * 8, color, stroke);
    }

    ctx.restore();
  }

  private drawSlideRibbon(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    pts: number[],
    clearedU: number,
    color: string,
    isSideLane: boolean
  ): void {
    const count = pts.length / 2;
    const startIdx = Math.min(count - 2, Math.floor(clearedU * (count - 1)));

    // Translucent track base line
    ctx.beginPath();
    for (let i = startIdx; i < count; i++) {
      const px = cx + pts[i * 2] * R;
      const py = cy + pts[i * 2 + 1] * R;
      if (i === startIdx) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = color;
    ctx.globalAlpha *= isSideLane ? 0.55 : 0.32;
    ctx.lineWidth = R * (isSideLane ? 0.04 : 0.075);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Crisp directional chevrons (>>>) along the remaining track!
    ctx.globalAlpha = isSideLane ? 0.72 : 0.92;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2.2, R * 0.018);

    const step = Math.max(1, Math.floor(count / 11));
    const chevSize = R * 0.048;

    for (let i = startIdx + 1; i < count; i += step) {
      const x0 = cx + pts[(i - 1) * 2] * R;
      const y0 = cy + pts[(i - 1) * 2 + 1] * R;
      const x1 = cx + pts[i * 2] * R;
      const y1 = cy + pts[i * 2 + 1] * R;
      const ang = Math.atan2(y1 - y0, x1 - x0);

      ctx.save();
      ctx.translate(x1, y1);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(-chevSize, -chevSize * 0.85);
      ctx.lineTo(chevSize * 0.45, 0);
      ctx.lineTo(-chevSize, chevSize * 0.85);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawTouchNote(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    note: RenderNote
  ): void {
    const px = cx + note.x * R;
    const py = cy + note.y * R;
    const p = Math.max(0, Math.min(1, note.progress));
    const baseSize = R * 0.115;

    const color = note.kind === 'TouchHold'
      ? '#fb923c'
      : note.is_each
      ? '#facc15'
      : '#22d3ee';

    ctx.save();
    ctx.translate(px, py);

    // Outer target frame
    ctx.beginPath();
    ctx.arc(0, 0, baseSize * 0.92, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.45 + p * 0.45;
    ctx.stroke();

    // 4 converging maimai Touch petals closing inward as progress -> 1.0!
    // Official maimai DX / AstroDX: TouchHold uses 4-color petals (Red/Yellow/Green/Blue)
    const spread = (1.0 - p) * baseSize * 1.45;
    const petalLen = baseSize * 0.56;
    const touchHoldColors = ['#ef4444', '#facc15', '#22c55e', '#38bdf8'];
    const isDroppedTouch = note.kind === 'TouchHold' && note.hold_ratio > 0.01 && !note.is_holding;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = isDroppedTouch ? 0.45 : Math.min(1, p * 2.5);

    for (let k = 0; k < 4; k++) {
      ctx.fillStyle = note.kind === 'TouchHold' ? touchHoldColors[k] : color;
      ctx.save();
      ctx.rotate((k * Math.PI) / 2);
      ctx.translate(0, -(spread + baseSize * 0.22));
      ctx.beginPath();
      ctx.moveTo(0, petalLen * 0.35);
      ctx.lineTo(-petalLen * 0.55, -petalLen * 0.55);
      ctx.lineTo(petalLen * 0.55, -petalLen * 0.55);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Center dot
    ctx.beginPath();
    ctx.arc(0, 0, baseSize * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // TouchHold radial progress gauge!
    if (note.kind === 'TouchHold' && (note.hold_ratio > 0 || note.is_holding)) {
      ctx.beginPath();
      ctx.arc(
        0,
        0,
        baseSize * 1.12,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * Math.max(0.05, note.hold_ratio)
      );
      ctx.strokeStyle = note.is_holding ? '#4ade80' : '#f97316';
      ctx.lineWidth = Math.max(4, R * 0.025);
      ctx.stroke();
    }

    // Fireworks badge ring
    if (note.has_fireworks) {
      ctx.beginPath();
      ctx.arc(0, 0, baseSize * 1.25, 0, Math.PI * 2);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  private drawStarShape(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    angle: number,
    fill: string,
    stroke: string
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? radius : radius * 0.46;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.shadowColor = fill;
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.restore();
  }

  private drawEffect(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    R: number,
    eff: JudgeEffect,
    showFastLate: boolean
  ): void {
    const t = Math.min(1, eff.age / 0.55);
    const alpha = 1 - t * t;
    const px = cx + eff.x * R;
    const py = cy + eff.y * R;

    let color = '#fde047'; // CP Gold
    if (eff.judgment === 'PerfectHigh' || eff.judgment === 'PerfectLow') {
      color = '#fb923c'; // Perfect Orange
    } else if (
      eff.judgment === 'GreatHigh' ||
      eff.judgment === 'GreatMid' ||
      eff.judgment === 'GreatLow'
    ) {
      color = '#f472b6'; // Great Pink
    } else if (eff.judgment === 'Good') {
      color = '#4ade80'; // Good Green
    } else if (eff.judgment === 'Miss') {
      color = '#94a3b8'; // Miss Grey
    }

    ctx.save();
    ctx.globalAlpha = alpha;

    // Radial hit burst ring (except Miss)
    if (eff.judgment !== 'Miss') {
      const burstR = R * (0.08 + t * (eff.is_break ? 0.28 : 0.19));
      ctx.beginPath();
      ctx.arc(px, py, burstR, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, (1 - t) * (eff.is_break ? 8 : 5));
      ctx.stroke();
    }

    // Fireworks particle burst!
    if (eff.has_fireworks) {
      const fwR = R * (0.12 + t * 0.42);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + t * 0.4;
        const fx = px + Math.cos(a) * fwR;
        const fy = py + Math.sin(a) * fwR;
        ctx.beginPath();
        ctx.arc(fx, fy, Math.max(1.5, R * 0.018 * (1 - t)), 0, Math.PI * 2);
        ctx.fillStyle = k % 2 === 0 ? '#f472b6' : '#38bdf8';
        ctx.fill();
      }
    }

    // Judgment text pulled slightly inward from edge so it stays readable
    const pull = Math.hypot(eff.x, eff.y) > 0.7 ? 0.82 : 1.0;
    const tx = cx + eff.x * R * pull;
    const ty = cy + eff.y * R * pull - t * R * 0.05;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.max(11, R * (eff.is_break ? 0.068 : 0.058))}px system-ui, sans-serif`;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.88)';
    const text = eff.judgment === 'CriticalPerfect' ? 'CRITICAL' : eff.label;
    ctx.strokeText(text, tx, ty);
    ctx.fillStyle = color;
    ctx.fillText(text, tx, ty);

    // Arcade Break score popup (2600 / 2550 / 2500 / 2000 / 1500 / 1250 / 1000)
    if (eff.is_break && eff.break_score > 0) {
      ctx.font = `900 ${Math.max(10, R * 0.055)}px ui-monospace, monospace`;
      ctx.strokeText(`${eff.break_score}`, tx, ty + R * 0.068);
      ctx.fillStyle = eff.break_score === 2600 ? '#fef08a' : color;
      ctx.fillText(`${eff.break_score}`, tx, ty + R * 0.068);
    }

    // FAST / LATE tag
    if (
      showFastLate &&
      eff.fast_late !== 'Exact' &&
      eff.judgment !== 'CriticalPerfect' &&
      eff.judgment !== 'Miss'
    ) {
      ctx.font = `800 ${Math.max(9, R * 0.044)}px system-ui, sans-serif`;
      const flColor = eff.fast_late === 'Fast' ? '#38bdf8' : '#fb7185';
      const flText = eff.fast_late === 'Fast' ? 'FAST' : 'LATE';
      ctx.strokeText(flText, tx, ty - R * 0.065);
      ctx.fillStyle = flColor;
      ctx.fillText(flText, tx, ty - R * 0.065);
    }

    ctx.restore();
  }
}
